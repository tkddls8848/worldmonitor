import { WorldOverviewServiceClient } from '@/services/generated-rpc-clients';
import { getRpcBaseUrl } from '@/services/rpc-client';
import type { GetWorldLensesResponse, LensCountryValue } from '@/generated/client/worldmonitor/world_overview/v1/service_client';

export type {
  CountryLensSeries, GetCountryLensProfileResponse, GetEventExposureResponse, GetWorldLensesResponse,
  LensCountryValue, LensDefinition, WorldLensMover,
} from '@/generated/client/worldmonitor/world_overview/v1/service_client';

const client = new WorldOverviewServiceClient(getRpcBaseUrl(), { fetch: (...args) => globalThis.fetch(...args) });

export type EventExposureSelector =
  | { templateId: string }
  | { linkId: string }
  | { kind: string; actor: string };

export function loadWorldLenses(lens = '', date = '') {
  return client.getWorldLenses({ lens, date });
}

export function loadCountryLensProfile(countries: readonly string[], date = '') {
  return client.getCountryLensProfile({ countries: countries.join(','), date });
}

export function loadEventExposure(selector: EventExposureSelector) {
  return client.getEventExposure({ templateId: '', linkId: '', kind: '', actor: '', ...selector });
}

export type LensHorizon = 7 | 30 | 90;
export type LensChangeHorizon = Exclude<LensHorizon, 90>;
export type LensMode = 'level' | 'change';

export function lensBaseline(date: string, horizon: LensHorizon): string {
  return date ? new Date(Date.parse(date) - horizon * 86_400_000).toISOString().slice(0, 10) : '';
}

export function lensChanges(snapshot: GetWorldLensesResponse, horizon: LensHorizon, baseline?: GetWorldLensesResponse) {
  const previous = new Map(baseline?.countries.map(row => [row.country, row.value]));
  const changes = new Map<string, number>();
  for (const row of snapshot.countries) {
    const prior = previous.get(row.country);
    const delta = horizon === 7 ? row.change7d : horizon === 30 ? row.change30d
      : row.value === undefined || prior === undefined ? undefined : row.value - prior;
    if (delta !== undefined) changes.set(row.country, delta);
  }
  return changes;
}

export function lensMovers(rows: readonly LensCountryValue[], changes: ReadonlyMap<string, number>) {
  return rows.filter(row => changes.get(row.country))
    .sort((a, b) => Math.abs(changes.get(b.country)!) - Math.abs(changes.get(a.country)!) || a.country.localeCompare(b.country));
}

export function resolveLensMode(snapshot: GetWorldLensesResponse, mode: LensMode, horizon: LensChangeHorizon) {
  const changes = lensChanges(snapshot, horizon);
  if (mode === 'level' || changes.size) return { mode, horizon, changes, fallback: false };
  const other: LensChangeHorizon = horizon === 30 ? 7 : 30;
  const alternative = lensChanges(snapshot, other);
  if (alternative.size) return { mode, horizon: other, changes: alternative, fallback: true };
  return { mode: 'level' as const, horizon, changes, fallback: true };
}
