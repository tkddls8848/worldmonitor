import { WorldOverviewServiceClient } from '@/services/generated-rpc-clients';
import { getRpcBaseUrl } from '@/services/rpc-client';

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
