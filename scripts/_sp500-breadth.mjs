import { httpRetryError } from './_seed-utils.mjs';
import { unwrapEnvelope } from './_seed-envelope-source.mjs';

// Reader for the published S&P 500 breadth series (market:breadth-history:v1).
// Nothing here fetches it any more: the only source that carried the three
// moving-average shares was TradingView's undocumented scanner endpoint, and
// TradingView's Terms of Use (section 12) prohibit automated access to it. The
// last published series stays readable until its TTL lapses.

export const BREADTH_HISTORY_KEY = 'market:breadth-history:v1';

function readError(message, { nonRetryable = true } = {}) {
  const err = new Error(message);
  err.nonRetryable = nonRetryable;
  return err;
}

async function readSeededKey(key, label, {
  fetchImpl = fetch,
  url,
  token,
  timeoutMs = 5_000,
} = {}) {
  if (!url || !token) {
    throw readError('Missing UPSTASH_REDIS_REST_URL or UPSTASH_REDIS_REST_TOKEN');
  }
  const resp = await fetchImpl(`${url}/get/${encodeURIComponent(key)}`, {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (resp.status !== 200) {
    const err = httpRetryError(resp);
    err.message = `${label} GET HTTP ${resp.status}`;
    throw err;
  }
  let parsed;
  try {
    parsed = await resp.json();
  } catch {
    throw readError(`${label} GET returned not JSON`);
  }
  const result = parsed?.result;
  if (!result) return null;
  try {
    return unwrapEnvelope(typeof result === 'string' ? JSON.parse(result) : result).data;
  } catch {
    throw readError(`${label} GET returned not an envelope`);
  }
}

export function readBreadthHistory(opts) {
  return readSeededKey(BREADTH_HISTORY_KEY, 'Breadth history', opts);
}

export async function readPublishedPctAbove200d(opts) {
  const data = await readBreadthHistory(opts);
  const value = data?.current?.pctAbove200d;
  return Number.isFinite(value) ? value : null;
}
