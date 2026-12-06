import type {
  ServerContext,
  GetCableHealthRequest,
  GetCableHealthResponse,
  CableHealthRecord,
  CableHealthEvidence,
  CableHealthStatus,
} from '../../../../src/generated/server/worldmonitor/infrastructure/v1/service_server';

import { cachedFetchJson, getCachedJson, runRedisPipeline, setCachedJson, setCachedJsonIfAbsent } from '../../../_shared/redis';
import { CABLE_HEALTH_REPAIR_SCRIPT } from '../../../../shared/cable-health-repair-script.mjs';
import { fetchNgaBroadcastWarnings, type NgaBroadcastWarning } from '../../../_shared/nga-broadcast-warnings';
import { UPSTREAM_TIMEOUT_MS } from './_shared';
import { CHROME_UA } from '../../../_shared/constants';
import osmCableCatalog from '../../../../shared/osm-submarine-cables.json';
import { extractCableShipName, isCableRelatedNotice, isFreshNotice } from '../../../../shared/nga-cable-notices';

// ========================================================================
// Constants
// ========================================================================

const CACHE_KEY = 'cable-health-v1';
const META_KEY = 'seed-meta:cable-health';
const REFRESH_INTERVAL_MS = 30 * 60 * 1000;
const MAX_RETAINED_AGE_MS = 90 * 60 * 1000; // Same bound as the cable health seed budget.
const NGA_CACHE_KEY = 'cable-health-nga-warnings-v2';
const NGA_CACHE_TTL = 86400; // 24h — raw NGA warnings are stable; long TTL survives relay downtime without hammering upstream

// In-memory fallback: serves stale data when both Redis and NGA are down
let fallbackCache: GetCableHealthResponse | null = null;
let inflight: Promise<GetCableHealthResponse> | null = null;

// ========================================================================
// NGA warning types
// ========================================================================

type NgaWarning = Partial<Pick<NgaBroadcastWarning, 'text' | 'issueDate'>>;

// ========================================================================
// Cable keywords and patterns
// ========================================================================

// Cable keyword / ship-name / staleness rules live in shared/nga-cable-notices.ts.
const FAULT_KEYWORDS = /FAULT|BREAK|CUT|DAMAGE|SEVERED|RUPTURE|OUTAGE|FAILURE/i;
const ON_STATION_RE = /ON STATION|OPERATIONS IN PROGRESS|LAYING|REPAIRING|WORKING|COMMENCED/i;

// Cable names and geometry come from the OpenStreetMap-derived catalog
// (shared/osm-submarine-cables.json, © OpenStreetMap contributors, ODbL, built by
// scripts/build-cable-baseline.mjs). IDs are name slugs. OSM covers only part of the
// world's cables, so a notice naming a cable the catalog lacks matches nothing.
interface CatalogCable { id: string; name: string; paths?: [number, number][][]; points?: [number, number][] }
const CATALOG = (osmCableCatalog as unknown as { cables: CatalogCable[] }).cables;

// Common notice spellings -> catalog cable name (only applied when that cable exists).
const CABLE_ALIASES: Record<string, string> = {
  'HAVFRUE': 'Havfrue/AEC-2',
  'AEC-2': 'Havfrue/AEC-2',
  'ELLA LINK': 'EllaLink',
  'SMW3': 'SEA-ME-WE 3',
  'SEA-ME-WE3': 'SEA-ME-WE 3',
  'SAS-1': 'Saudi Arabia-Sudan-1 (SAS-1)',
  'DARE1': 'Djibouti Africa Region Express 1',
  'SJC': 'Southeast Asia-Japan Cable',
  'AC-1': 'Atlantic Crossing 1 (AC1)',
  'TAT-8': 'TAT 8',
  'TAT-11': 'TAT 11',
  'TAT-12': 'TAT 12',
  'C-LION1': 'C-Lion 1',
};

const CABLE_NAME_MAP: Record<string, string> = (() => {
  const map: Record<string, string> = {};
  for (const cable of CATALOG) if (cable.name.length >= 4) map[cable.name.toUpperCase()] = cable.id;
  const byName = new Map(CATALOG.map((cable) => [cable.name, cable.id]));
  for (const [alias, name] of Object.entries(CABLE_ALIASES)) {
    const id = byName.get(name);
    if (id) map[alias] = id;
  }
  return map;
})();

// Cable ends for proximity matching (coords: [lat, lon]).
const CABLE_LANDINGS: Record<string, [number, number][]> = Object.fromEntries(
  CATALOG.map((cable) => {
    const ends: [number, number][] = [];
    for (const path of cable.paths ?? (cable.points ? [cable.points] : [])) {
      const first = path[0];
      const last = path[path.length - 1];
      if (first) ends.push([first[1], first[0]]);
      if (last) ends.push([last[1], last[0]]);
    }
    return [cable.id, ends];
  }),
);

// ========================================================================
// Signal types
// ========================================================================

interface Signal {
  cableId: string;
  ts: number; // epoch ms
  severity: number;
  confidence: number;
  ttlSeconds: number;
  kind: string;
  evidence: Array<{ source: string; summary: string; ts: number }>;
}

// ========================================================================
// NGA fetch
// ========================================================================

async function fetchNgaWarnings(): Promise<NgaWarning[] | null> {
  // Null on failure: don't poison the NGA cache with empty data.
  return fetchNgaBroadcastWarnings({ userAgent: CHROME_UA, timeoutMs: UPSTREAM_TIMEOUT_MS });
}

// ========================================================================
// Text analysis helpers
// ========================================================================

export function isCableRelated(text: string): boolean {
  return isCableRelatedNotice(text);
}

export function parseCoordinates(text: string): [number, number][] {
  const coords: [number, number][] = [];
  const dms = /(\d{1,3})-(\d{1,2}(?:\.\d+)?)\s*([NS])\s+(\d{1,3})-(\d{1,2}(?:\.\d+)?)\s*([EW])/gi;
  let m: RegExpExecArray | null;
  while ((m = dms.exec(text)) !== null) {
    let lat = parseInt(m[1]!, 10) + parseFloat(m[2]!) / 60;
    let lon = parseInt(m[4]!, 10) + parseFloat(m[5]!) / 60;
    if (m[3]!.toUpperCase() === 'S') lat = -lat;
    if (m[6]!.toUpperCase() === 'W') lon = -lon;
    if (lat >= -90 && lat <= 90 && lon >= -180 && lon <= 180) coords.push([lat, lon]);
  }
  return coords;
}

// Longest names first so 'TAT 8 North' wins over 'TAT 8'; lookarounds (not \b) because names end in ')'.
const _cableNamePatterns = new Map(
  Object.entries(CABLE_NAME_MAP)
    .sort((a, b) => b[0].length - a[0].length)
    .map(([name, id]) => [
      new RegExp(`(?<![A-Za-z0-9])${name.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&')}(?![A-Za-z0-9])`, 'i'),
      id,
    ]),
);

export function matchCableByName(text: string): string | null {
  for (const [pattern, id] of _cableNamePatterns) {
    if (pattern.test(text)) return id;
  }
  return null;
}

export function findNearestCable(lat: number, lon: number): { cableId: string; distanceKm: number } | null {
  let bestId: string | null = null;
  let bestDist = Infinity;
  const MAX_DIST_KM = 555; // ~5 degrees at equator

  const cosLat = Math.cos(lat * Math.PI / 180);

  for (const [cableId, landings] of Object.entries(CABLE_LANDINGS)) {
    for (const [lLat, lLon] of landings) {
      const dLat = (lat - lLat) * 111;
      const dLon = (lon - lLon) * 111 * cosLat;
      const distKm = Math.sqrt(dLat ** 2 + dLon ** 2);
      if (distKm < bestDist && distKm < MAX_DIST_KM) {
        bestDist = distKm;
        bestId = cableId;
      }
    }
  }

  return bestId ? { cableId: bestId, distanceKm: bestDist } : null;
}

const MONTH_MAP: Record<string, number> = {
  JAN: 0, FEB: 1, MAR: 2, APR: 3, MAY: 4, JUN: 5,
  JUL: 6, AUG: 7, SEP: 8, OCT: 9, NOV: 10, DEC: 11,
};

export function parseIssueDate(dateStr: string | undefined): number {
  const m = dateStr?.match(/(\d{2})(\d{4})Z\s+([A-Z]{3})\s+(\d{4})/i);
  if (!m) return 0;
  const d = new Date(Date.UTC(
    parseInt(m[4]!, 10),
    MONTH_MAP[m[3]!.toUpperCase()] ?? 0,
    parseInt(m[1]!, 10),
    parseInt(m[2]!.slice(0, 2), 10),
    parseInt(m[2]!.slice(2, 4), 10),
  ));
  return Number.isNaN(d.getTime()) ? 0 : d.getTime();
}

function hasShipName(text: string): boolean {
  return extractCableShipName(text) !== null;
}

// ========================================================================
// Signal processing
// ========================================================================

export function processNgaSignals(warnings: NgaWarning[], nowMs: number = Date.now()): Signal[] {
  const signals: Signal[] = [];
  const cableWarnings = warnings.filter((w) => isCableRelated(w.text || ''));

  for (const warning of cableWarnings) {
    const text = warning.text || '';
    const ts = parseIssueDate(warning.issueDate);
    // NGA keeps "until further notice" warnings active for years; old or undated
    // notices are standing advisories, not current cable activity.
    if (!isFreshNotice(ts, nowMs)) continue;
    const coords = parseCoordinates(text);

    let cableId = matchCableByName(text);
    let joinMethod = 'name';
    let distanceKm = 0;

    if (!cableId && coords.length > 0) {
      const centLat = coords.reduce((s, c) => s + c[0], 0) / coords.length;
      const centLon = coords.reduce((s, c) => s + c[1], 0) / coords.length;
      const nearest = findNearestCable(centLat, centLon);
      if (nearest) {
        cableId = nearest.cableId;
        joinMethod = 'geometry';
        distanceKm = Math.round(nearest.distanceKm);
      }
    }

    if (!cableId) continue;

    const isFault = FAULT_KEYWORDS.test(text);
    const isRepairShip = hasShipName(text);
    const isOnStation = ON_STATION_RE.test(text);

    const summaryText = text.slice(0, 150) + (text.length > 150 ? '...' : '');

    if (isFault) {
      signals.push({
        cableId,
        ts,
        severity: 1.0,
        confidence: joinMethod === 'name' ? 0.9 : Math.max(0.4, 0.8 - distanceKm / 500),
        ttlSeconds: 5 * 86400,
        kind: 'operator_fault',
        evidence: [{ source: 'NGA', summary: `Fault/damage reported: ${summaryText}`, ts }],
      });
    } else {
      signals.push({
        cableId,
        ts,
        severity: 0.6,
        confidence: joinMethod === 'name' ? 0.8 : Math.max(0.3, 0.7 - distanceKm / 500),
        ttlSeconds: 3 * 86400,
        kind: 'cable_advisory',
        evidence: [{ source: 'NGA', summary: `Cable advisory: ${summaryText}`, ts }],
      });
    }

    if (isRepairShip) {
      signals.push({
        cableId,
        ts,
        severity: isOnStation ? 0.8 : 0.5,
        confidence: isOnStation ? 0.85 : 0.6,
        ttlSeconds: isOnStation ? 24 * 3600 : 12 * 3600,
        kind: 'repair_activity',
        evidence: [{
          source: 'NGA',
          summary: isOnStation
            ? `Cable repair vessel on station: ${summaryText}`
            : `Cable ship in area: ${summaryText}`,
          ts,
        }],
      });
    }
  }

  return signals;
}

// ========================================================================
// Health computation
// ========================================================================

export function computeHealthMap(signals: Signal[]): Record<string, CableHealthRecord> {
  const now = Date.now();
  const byCable: Record<string, Signal[]> = {};

  for (const sig of signals) {
    if (!byCable[sig.cableId]) byCable[sig.cableId] = [];
    byCable[sig.cableId]!.push(sig);
  }

  const healthMap: Record<string, CableHealthRecord> = {};

  for (const [cableId, cableSignals] of Object.entries(byCable)) {
    const effectiveSignals: Array<Signal & { effective: number; recencyWeight: number }> = [];

    for (const sig of cableSignals) {
      const ageMs = now - sig.ts;
      const ageSec = Math.max(0, ageMs / 1000);
      const recencyWeight = Math.max(0, Math.min(1, 1 - ageSec / sig.ttlSeconds));

      if (recencyWeight <= 0) continue;

      const effective = sig.severity * sig.confidence * recencyWeight;
      effectiveSignals.push({ ...sig, effective, recencyWeight });
    }

    if (effectiveSignals.length === 0) continue;

    effectiveSignals.sort((a, b) => b.effective - a.effective);

    const topScore = effectiveSignals[0]!.effective;
    const topConfidence = effectiveSignals[0]!.confidence * effectiveSignals[0]!.recencyWeight;

    const hasOperatorFault = effectiveSignals.some(
      (s) => s.kind === 'operator_fault' && s.effective >= 0.50,
    );
    const hasRepairActivity = effectiveSignals.some(
      (s) => s.kind === 'repair_activity' && s.effective >= 0.40,
    );

    let status: CableHealthStatus;
    if (topScore >= 0.80 && hasOperatorFault) {
      status = 'CABLE_HEALTH_STATUS_FAULT';
    } else if (topScore >= 0.80 && hasRepairActivity) {
      status = 'CABLE_HEALTH_STATUS_DEGRADED';
    } else if (topScore >= 0.50) {
      status = 'CABLE_HEALTH_STATUS_DEGRADED';
    } else {
      status = 'CABLE_HEALTH_STATUS_OK';
    }

    const evidence: CableHealthEvidence[] = effectiveSignals
      .slice(0, 3)
      .flatMap((s) => s.evidence)
      .slice(0, 3);

    const lastUpdated = effectiveSignals
      .map((s) => s.ts)
      .sort((a, b) => b - a)[0]!;

    healthMap[cableId] = {
      status,
      score: Math.round(topScore * 100) / 100,
      confidence: Math.round(topConfidence * 100) / 100,
      lastUpdated,
      evidence,
    };
  }

  return healthMap;
}

// ========================================================================
// RPC implementation
// ========================================================================

function isUsableSnapshot(value: unknown): value is GetCableHealthResponse {
  if (!value || typeof value !== 'object'
    || !('generatedAt' in value) || typeof value.generatedAt !== 'number' || !Number.isFinite(value.generatedAt)
    || !('cables' in value) || !value.cables || typeof value.cables !== 'object' || Array.isArray(value.cables)) return false;
  const age = Date.now() - value.generatedAt;
  return age >= 0 && age < MAX_RETAINED_AGE_MS;
}

async function repairSnapshot(snapshot: GetCableHealthResponse): Promise<void> {
  const deadline = snapshot.generatedAt + MAX_RETAINED_AGE_MS;
  const encoded = JSON.stringify(snapshot);
  const metadata = { fetchedAt: snapshot.generatedAt, recordCount: Object.keys(snapshot.cables).length };
  if (process.env.LOCAL_API_MODE === 'tauri-sidecar') {
    const { sidecarCacheGet, sidecarCacheSet } = await import('../../../_shared/sidecar-cache');
    // No await between compare and writes in the single-process sidecar cache.
    const remainingSeconds = Math.floor((deadline - Date.now()) / 1000);
    if (remainingSeconds > 0 && JSON.stringify(sidecarCacheGet(CACHE_KEY)) === encoded) {
      sidecarCacheSet(CACHE_KEY, snapshot, remainingSeconds);
      sidecarCacheSet(META_KEY, metadata, 604800);
    }
    return;
  }
  const results = await runRedisPipeline([[
    'EVAL', CABLE_HEALTH_REPAIR_SCRIPT, '2', CACHE_KEY, META_KEY,
    encoded, String(deadline), JSON.stringify(metadata),
  ]]);
  const result = results?.[0];
  if (!result || result.error) console.warn('[cable-health] cache repair unconfirmed');
}

async function publishSnapshot(snapshot: GetCableHealthResponse): Promise<void> {
  const remainingSeconds = Math.floor((snapshot.generatedAt + MAX_RETAINED_AGE_MS - Date.now()) / 1000);
  if (remainingSeconds <= 0) return;
  // Metadata describes a confirmed payload, never a cache read or failed refresh.
  if (await setCachedJson(CACHE_KEY, snapshot, remainingSeconds)) {
    await repairSnapshot(snapshot);
  }
}

async function loadCableHealth(): Promise<GetCableHealthResponse> {
  const cached = await getCachedJson(CACHE_KEY);
  const retained = isUsableSnapshot(cached) ? cached : isUsableSnapshot(fallbackCache) ? fallbackCache : null;
  if (isUsableSnapshot(cached) && Date.now() - cached.generatedAt < REFRESH_INTERVAL_MS) {
    // Migrate legacy short TTLs and repair missing metadata without renewing success.
    await repairSnapshot(cached);
    fallbackCache = cached;
    return cached;
  }
  try {
    // Refresh by age while the previous canonical payload remains available to
    // health/bootstrap readers. The entire load is coalesced, including NGA cache hits.
    const ngaData = await cachedFetchJson<NgaWarning[]>(NGA_CACHE_KEY, NGA_CACHE_TTL, fetchNgaWarnings);
    if (ngaData !== null) {
      const signals = processNgaSignals(ngaData);
      const cables = computeHealthMap(signals);
      const result = { generatedAt: Date.now(), cables };
      await publishSnapshot(result);
      fallbackCache = result;
      return result;
    }
  } catch {
    // The retained snapshot below has the same deadline on every failed refresh.
  }
  if (isUsableSnapshot(retained)) {
    const remainingSeconds = Math.floor((retained.generatedAt + MAX_RETAINED_AGE_MS - Date.now()) / 1000);
    if (!isUsableSnapshot(cached) && remainingSeconds > 0) {
      // Repair an evicted key without overwriting a concurrent refresh or
      // changing the original success clock and retention deadline.
      await setCachedJsonIfAbsent(CACHE_KEY, retained, remainingSeconds);
    }
    await repairSnapshot(retained);
    return retained;
  }
  return { generatedAt: 0, cables: {} };
}

export async function getCableHealth(
  _ctx: ServerContext,
  _req: GetCableHealthRequest,
): Promise<GetCableHealthResponse> {
  if (inflight) return inflight;
  inflight = loadCableHealth();
  try {
    return await inflight;
  } finally {
    inflight = null;
  }
}
