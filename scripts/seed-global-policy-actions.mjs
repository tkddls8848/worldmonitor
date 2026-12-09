#!/usr/bin/env node
// Non-US sanctions designations and trade measures: EU, UK and UN lists, Japanese,
// Chinese and Russian lists, EU trade defence and Council acts, UK Trade Remedies
// Authority and Japan MOF duty decisions. See _global-policy.mjs and
// _actor-actions.mjs for sources and how targets are derived.
import { pathToFileURL } from 'node:url';
import { loadEnvFile, readCanonicalValue, runSeed } from './_seed-utils.mjs';
import { markActivated } from './_world-overview-io.mjs';
import { GLOBAL_POLICY_KEY, LISTS, buildGlobalPolicy, fetchList, fetchTradeDefence } from './_global-policy.mjs';
import { fetchJpMof, fetchRestrictiveMeasures, fetchUkTra } from './_actor-actions.mjs';

async function attempt(name, log, run) {
  try {
    const result = await run();
    log.log(`  ${name}: ${Array.isArray(result) ? `${result.length} items` : `${result.entries.length} entries`}`);
    return result;
  } catch (error) {
    log.warn(`  ${name} unavailable: ${error?.message || error}`);
    return { error };
  }
}

export async function collectGlobalPolicy({ fetchFn = globalThis.fetch, now = Date.now(), previous = null, log = console } = {}) {
  // Lists parse one after another: each is a 20-40 MB document held as a string.
  const lists = {};
  for (const list of Object.keys(LISTS)) lists[list] = await attempt(list, log, () => fetchList(list, { fetchFn }));
  const items = async (name, run) => {
    const result = await attempt(name, log, run);
    return result.error ? result : { items: result };
  };
  const tradeDefence = await items('EU trade defence', () => fetchTradeDefence(now, { fetchFn }));
  const restrictive = await items('EU restrictive measures', () => fetchRestrictiveMeasures(now, { fetchFn }));
  const tradeActions = {
    GB: await items('UK Trade Remedies Authority', () => fetchUkTra(now, { fetchFn })),
    JP: await items('Japan MOF duty decisions', () => fetchJpMof(now, { fetchFn })),
  };
  const result = buildGlobalPolicy({ lists, tradeDefence, restrictive, tradeActions, previous, now });
  const usable = Object.values(result.lists).some((entry) => entry.status !== 'unavailable')
    || [result.tradeDefence, result.restrictive, ...Object.values(result.tradeActions)].some((entry) => entry.status !== 'unavailable');
  if (!usable) throw new Error('Every global policy source failed');
  return result;
}

export const declareRecords = (data) => Object.values(data.lists).reduce((sum, list) => sum + list.actions.length, 0)
  + data.tradeDefence.items.length + (data.restrictive?.items.length ?? 0)
  + Object.values(data.tradeActions ?? {}).reduce((sum, source) => sum + source.items.length, 0);

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  loadEnvFile(import.meta.url);
  await runSeed('policy', 'global-actions', GLOBAL_POLICY_KEY, async () => {
    const previous = await readCanonicalValue(GLOBAL_POLICY_KEY, { strict: true }).catch(() => null);
    return collectGlobalPolicy({ previous });
  }, {
    ttlSeconds: 3 * 86_400,
    declareRecords,
    zeroIsValid: true,
    schemaVersion: 1,
    sourceVersion: 'eu-uk-un-jp-cn-ru-sanctions-eu-uk-jp-trade-measures-v2',
    maxStaleMin: 1440,
    afterFreshness: () => markActivated('seed-activated:policy:global-actions'),
  });
}
