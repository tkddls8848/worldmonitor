#!/usr/bin/env node

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadEnvFile, runSeed } from './_seed-utils.mjs';

loadEnvFile(import.meta.url);

// Submarine cables from OpenStreetMap (ODbL, © OpenStreetMap contributors),
// fetched with ONE bulk Overpass query per run (the collector runs it weekly).
// OSM carries only part of the world's cables (mostly Europe and the Atlantic);
// owners, ready-for-service year and landing countries are filled only when the
// data supports them and are otherwise left empty.
export const OVERPASS_URL = 'https://overpass-api.de/api/interpreter';
export const OVERPASS_USER_AGENT = 'worldmonitor-personal/1.0 (single-user dashboard; one bulk query per week)';
export const OVERPASS_QUERY = '[out:json][timeout:240];('
  + 'way["communication"="line"]["location"="underwater"];'
  + 'way["telecom"="line"]["location"="underwater"];'
  + 'way["communication"="line"]["submarine"="yes"];'
  + 'way["telecom"="line"]["submarine"="yes"];'
  + ');out tags geom;';
export const OSM_ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';

export const CANONICAL_KEY = 'infrastructure:submarine-cables:v1';
export const CACHE_TTL = 21 * 24 * 3600; // 21 days — keeps last-good data through the stale window
export const MIN_CABLES = 40;

function r2(n) { return Math.round(n * 100) / 100; }

// OSM maps one cable as several ways ("DANICE Seg.1", "SHEFA-2 Seg 7-1"); fold the
// segment suffix away so the segments form a single cable with several paths.
export function baseCableName(raw) {
  const name = String(raw || '').trim();
  return name
    .replace(/\s*[-–]?\s*\bseg(?:ment)?\.?\s*[\w.\-]*\s*$/i, '')
    .replace(/\s*\(?\bseg\.?\s*[\w.\-]+\)?\s*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function cableId(name) {
  return name.toLowerCase().normalize('NFKD').replace(/[^\p{L}\p{N}]+/gu, '_').replace(/^_+|_+$/g, '');
}

function decimate(coords, maxPoints = 40) {
  const out = [];
  const step = Math.max(1, Math.ceil((coords.length - 1) / (maxPoints - 1)));
  for (let i = 0; i < coords.length; i += step) out.push(coords[i]);
  const last = coords[coords.length - 1];
  const tail = out[out.length - 1];
  if (tail[0] !== last[0] || tail[1] !== last[1]) out.push(last);
  return out;
}

function pathLengthDeg(path) {
  let sum = 0;
  for (let i = 1; i < path.length; i++) sum += Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]);
  return sum;
}

function pointInRing(lon, lat, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Build a lookup (lon, lat) -> { code, name } | null from a country FeatureCollection. */
export function createCountryLocator(featureCollection, maxCoastGapDeg = 0.6) {
  const countries = featureCollection.features.filter((f) => f.geometry && f.properties).map((f) => {
    const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
    let minLon = 180, maxLon = -180, minLat = 90, maxLat = -90;
    for (const poly of polys) for (const [lon, lat] of poly[0]) {
      if (lon < minLon) minLon = lon; if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat; if (lat > maxLat) maxLat = lat;
    }
    return { code: f.properties['ISO3166-1-Alpha-2'], name: f.properties.name, polys, bbox: [minLon, minLat, maxLon, maxLat] };
  }).filter((c) => /^[A-Z]{2}$/.test(c.code || ''));

  return (lon, lat) => {
    for (const c of countries) {
      const [a, b, x, y] = c.bbox;
      if (lon < a || lon > x || lat < b || lat > y) continue;
      if (c.polys.some((poly) => pointInRing(lon, lat, poly[0]) && !poly.slice(1).some((h) => pointInRing(lon, lat, h)))) {
        return { code: c.code, name: c.name };
      }
    }
    // Cable ends sit at the shoreline, so coarse coastlines can leave them just offshore:
    // take the nearest border vertex within a small gap, otherwise leave the country unknown.
    let best = null;
    let bestD = maxCoastGapDeg;
    for (const c of countries) {
      const [a, b, x, y] = c.bbox;
      if (lon < a - maxCoastGapDeg || lon > x + maxCoastGapDeg || lat < b - maxCoastGapDeg || lat > y + maxCoastGapDeg) continue;
      for (const poly of c.polys) for (const [vx, vy] of poly[0]) {
        const d = Math.hypot(vx - lon, vy - lat);
        if (d < bestD) { bestD = d; best = c; }
      }
    }
    return best ? { code: best.code, name: best.name } : null;
  };
}

function yearOf(value) {
  const m = /^(\d{4})/.exec(String(value || ''));
  const y = m ? Number(m[1]) : NaN;
  return y >= 1850 && y <= 2100 ? y : null;
}

/**
 * Pure transform: Overpass `out tags geom` elements -> cable records.
 * Unnamed ways are skipped (nothing to show or match them by).
 */
export function buildCablesFromOverpass(overpass, locateCountry) {
  const groups = new Map();
  for (const el of overpass?.elements || []) {
    if (el.type !== 'way' || !Array.isArray(el.geometry) || el.geometry.length < 2) continue;
    const tags = el.tags || {};
    if (tags.disused === 'yes' || tags['seamark:cable_submarine:status'] === 'disused') continue;
    const raw = tags.name || tags['seamark:cable_submarine:name'] || '';
    const name = baseCableName(raw);
    if (!name || /^(seg(ment)?\.?\s*)?\d+$/i.test(name) || /^segment\s*\d+$/i.test(name)) continue;
    const id = cableId(name);
    if (!id) continue;
    const coords = el.geometry.filter((p) => p && Number.isFinite(p.lon) && Number.isFinite(p.lat)).map((p) => [p.lon, p.lat]);
    if (coords.length < 2) continue;
    let g = groups.get(id);
    if (!g) { g = { id, name, ways: [], owners: new Set(), years: [] }; groups.set(id, g); }
    g.ways.push(coords);
    for (const o of String(tags.operator || '').split(/[;,]/)) { const v = o.trim(); if (v) g.owners.add(v); }
    const y = yearOf(tags.start_date);
    if (y) g.years.push(y);
  }

  const cables = [];
  for (const g of groups.values()) {
    const paths = g.ways.map((w) => decimate(w).map(([lon, lat]) => [r2(lon), r2(lat)]));
    paths.sort((a, b) => pathLengthDeg(b) - pathLengthDeg(a));

    // Landing candidates: way ends not shared with another way of the same cable.
    const endCounts = new Map();
    const key = (p) => `${Math.round(p[0] * 20)},${Math.round(p[1] * 20)}`;
    for (const w of g.ways) for (const p of [w[0], w[w.length - 1]]) endCounts.set(key(p), (endCounts.get(key(p)) || 0) + 1);
    const landingPoints = [];
    const seen = new Set();
    for (const w of g.ways) for (const p of [w[0], w[w.length - 1]]) {
      if (endCounts.get(key(p)) !== 1) continue;
      const hit = locateCountry(p[0], p[1]);
      if (!hit) continue;
      const lp = { country: hit.code, countryName: hit.name, lat: r2(p[1]), lon: r2(p[0]) };
      const dedupe = `${lp.country}:${lp.lat}:${lp.lon}`;
      if (seen.has(dedupe)) continue;
      seen.add(dedupe);
      landingPoints.push(lp);
    }
    const countries = [...new Set(landingPoints.map((lp) => lp.country))];
    // Capacity is not published by OSM: shares are an even split across landing countries (an estimate).
    const share = countries.length > 0 ? Math.min(Math.round(100 / countries.length) / 100, 0.30) : 0;

    const cable = {
      id: g.id,
      name: g.name,
      points: paths[0],
      paths,
      owners: [...g.owners],
      landingPoints,
      countriesServed: countries.map((cc) => ({ country: cc, capacityShare: share, isRedundant: true })),
    };
    if (g.years.length) cable.rfsYear = Math.min(...g.years);
    cables.push(cable);
  }
  cables.sort((a, b) => a.name.localeCompare(b.name));
  return cables;
}

let _locator = null;
function defaultLocator() {
  if (!_locator) {
    const file = fileURLToPath(new URL('../public/data/countries.geojson', import.meta.url));
    _locator = createCountryLocator(JSON.parse(readFileSync(file, 'utf8')));
  }
  return _locator;
}

export async function fetchOverpassCables() {
  console.log('  Fetching submarine cables from OpenStreetMap (Overpass, one bulk query)...');
  const resp = await fetch(OVERPASS_URL, {
    method: 'POST',
    headers: { 'User-Agent': OVERPASS_USER_AGENT, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: `data=${encodeURIComponent(OVERPASS_QUERY)}`,
    signal: AbortSignal.timeout(280_000),
  });
  if (!resp.ok) throw new Error(`Overpass: HTTP ${resp.status}`);
  const text = await resp.text();
  let json;
  try { json = JSON.parse(text); } catch { throw new Error(`Overpass: invalid JSON (${text.slice(0, 80).replace(/\s+/g, ' ')})`); }
  if (json.remark && /error|timed out|out of memory/i.test(json.remark)) throw new Error(`Overpass remark: ${json.remark}`);
  return json;
}

export function assembleCables(data) {
  const cables = buildCablesFromOverpass(data, defaultLocator());
  console.log(`  ${cables.length} cables, ${cables.reduce((s, c) => s + c.paths.length, 0)} paths`);
  if (cables.length < MIN_CABLES) throw new Error(`Only ${cables.length} cables from OpenStreetMap, below minimum ${MIN_CABLES}`);
  return { cables, fetchedAt: Date.now(), source: 'OpenStreetMap contributors (ODbL)' };
}

// runSeed passes its own arguments to the fetch function, so this takes none.
export async function fetchSubmarineCables() {
  return assembleCables(await fetchOverpassCables());
}

export function validate(data) {
  return data?.cables?.length >= MIN_CABLES;
}

export function declareRecords(data) {
  return data?.cables?.length ?? 0;
}

export const SUBMARINE_CABLES_SEED_OPTIONS = {
  validateFn: validate,
  ttlSeconds: CACHE_TTL,
  sourceVersion: 'osm-overpass-v1',
  declareRecords,
  schemaVersion: 2,
  maxStaleMin: 25200,
};

if (process.argv[1]?.endsWith('seed-submarine-cables.mjs')) {
  runSeed('infrastructure', 'submarine-cables', CANONICAL_KEY, fetchSubmarineCables, SUBMARINE_CABLES_SEED_OPTIONS).catch((err) => {
    const _cause = err.cause ? ` (cause: ${err.cause.message || err.cause.code || err.cause})` : ''; console.error('FATAL:', (err.message || err) + _cause);
    process.exit(1);
  });
}
