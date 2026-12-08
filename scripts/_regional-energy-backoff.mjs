// Per-feed retry backoff for the regional energy bundle. A blocked publisher is
// retried after 15 minutes, then at doubling delays up to four hours, instead of
// on every collector pass. Running a seeder by hand always attempts the fetch.
import { getOptionalUpstashCreds, upstashCommand } from './_upstash-rest.mjs';

const BASE_DELAY_MS = 15 * 60_000;
const MAX_DELAY_MS = 4 * 60 * 60_000;
const STATE_TTL_SECONDS = 86_400;

export const regionalEnergyBackoffKey = id => `seed-backoff:energy:regional-${id}`;
export const backoffDelayMs = failures => Math.min(BASE_DELAY_MS * 2 ** (failures - 1), MAX_DELAY_MS);

async function storeCommand(command) {
  const creds = getOptionalUpstashCreds();
  if (!creds) return null;
  return (await upstashCommand(creds, command)).result;
}

// The store only paces retries, so its failures never block a fetch.
async function readState(id, command) {
  try {
    const state = JSON.parse(await command(['GET', regionalEnergyBackoffKey(id)]));
    return Number.isSafeInteger(state?.failures) && Number.isFinite(state.retryAt) ? state : null;
  } catch {
    return null;
  }
}

/**
 * Wraps a feed fetch. The attempt is recorded before it starts, so a run that is
 * killed by its deadline still backs off; success clears the record.
 */
export function withRegionalEnergyBackoff(id, fetchFeed, { command = storeCommand, now = Date.now, log = console.log } = {}) {
  return async () => {
    const failures = ((await readState(id, command))?.failures ?? 0) + 1;
    const retryAt = now() + backoffDelayMs(failures);
    const key = regionalEnergyBackoffKey(id);
    await command(['SET', key, JSON.stringify({ failures, retryAt }), 'EX', String(STATE_TTL_SECONDS)]).catch(() => {});
    let data;
    try {
      data = await fetchFeed();
    } catch (err) {
      const cause = err.cause?.code || err.cause?.message;
      log(`[regional-energy:${id}] attempt ${failures} failed: ${err.message}${cause ? ` (${cause})` : ''}; next try after ${new Date(retryAt).toISOString()}`);
      // The next attempt is the backoff's job, not an in-run retry.
      err.nonRetryable = true;
      throw err;
    }
    await command(['DEL', key]).catch(() => {});
    return data;
  };
}

/** Feeds still waiting for their next attempt, by id. */
export async function readRegionalEnergyBackoffs(ids, { command = storeCommand, now = Date.now } = {}) {
  const states = await Promise.all(ids.map(async id => [id, await readState(id, command)]));
  return new Map(states.filter(([, state]) => state && state.retryAt > now()));
}
