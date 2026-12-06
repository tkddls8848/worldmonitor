#!/usr/bin/env node
// Non-US sanctions designations (EU, UK, UN, Switzerland) and EU trade-defence
// regulations. See _global-policy.mjs for sources and how targets are derived.
import { pathToFileURL } from 'node:url';
import { loadEnvFile, readCanonicalValue, runSeed } from './_seed-utils.mjs';
import { markActivated } from './_world-overview-io.mjs';
import { GLOBAL_POLICY_KEY, LISTS, buildGlobalPolicy, fetchList, fetchTradeDefence } from './_global-policy.mjs';

export async function collectGlobalPolicy({ fetchFn = globalThis.fetch, now = Date.now(), previous = null, log = console } = {}) {
  // Lists parse one after another: each is a 20-40 MB document held as a string.
  const lists = {};
  for (const list of Object.keys(LISTS)) {
    try {
      lists[list] = await fetchList(list, { fetchFn });
      log.log(`  ${list}: ${lists[list].entries.length} entries`);
    } catch (error) {
      log.warn(`  ${list} unavailable: ${error?.message || error}`);
      lists[list] = { error };
    }
  }
  let tradeDefence;
  try {
    tradeDefence = { items: await fetchTradeDefence(now, { fetchFn }) };
    log.log(`  EU trade defence: ${tradeDefence.items.length} regulations`);
  } catch (error) {
    log.warn(`  EU trade defence unavailable: ${error?.message || error}`);
    tradeDefence = { error };
  }
  const result = buildGlobalPolicy({ lists, tradeDefence, previous, now });
  const usable = Object.values(result.lists).some((entry) => entry.status !== 'unavailable') || result.tradeDefence.status !== 'unavailable';
  if (!usable) throw new Error('Every global policy source failed');
  return result;
}

export const declareRecords = (data) => Object.values(data.lists).reduce((sum, list) => sum + list.actions.length, 0)
  + data.tradeDefence.items.length;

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
    sourceVersion: 'eu-uk-un-ch-sanctions-eu-trade-defence-v1',
    maxStaleMin: 1440,
    afterFreshness: () => markActivated('seed-activated:policy:global-actions'),
  });
}
