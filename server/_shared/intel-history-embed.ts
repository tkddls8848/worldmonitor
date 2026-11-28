import {
  EMBED_DIMS,
  EMBED_MODEL,
} from '../../scripts/lib/brief-dedup-consts.mjs';
import { stripSourceSuffix } from '../../scripts/lib/brief-dedup-jaccard.mjs';
import { getCachedJson } from './redis';
import { allowsProvider, type AiRoutingDecision } from './ai-routing-policy';

// Historical query vectors share a version with the local SQLite index.
// The key hashes query text so Redis never stores it in the clear.
const EMBED_CACHE_PREFIX = `intel-history:embed:v1:${EMBED_MODEL}:${EMBED_DIMS}:`;

/**
 * SHA-256 via Web Crypto — available on the Edge runtime, unlike the
 * node:crypto hashing the seed-side cache uses.
 */
async function hashCacheInput(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(input));
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * The query-side half of the normalization contract shared with
 * scripts/lib/brief-embedding.mjs:normalizeForEmbedding. The seed writer
 * embeds normalized text; a query normalized any differently ranks against a
 * subtly different vector space and degrades recall with nothing to point at.
 *
 * Kept byte-equivalent to that function — outlet-suffix strip (imported, so
 * the outlet list stays single-sourced), trim, whitespace collapse, lowercase.
 */
export function normalizeQueryText(text: string): string {
  if (typeof text !== 'string') return '';
  return stripSourceSuffix(text).trim().replace(/\s+/g, ' ').toLowerCase();
}

/**
 * A vector is only usable at exactly the index's dimension, all components
 * finite. Stale or corrupt cache entries are treated as misses.
 */
function isUsableVector(value: unknown): value is number[] {
  return (
    Array.isArray(value) &&
    value.length === EMBED_DIMS &&
    value.every((n) => typeof n === 'number' && Number.isFinite(n))
  );
}

/**
 * Query embeddings go to OpenRouter only (there is no other embeddings
 * provider here). A caller whose AI routing policy excludes OpenRouter cannot
 * use semantic search; there is no keyword index to fall back to, so the
 * handler refuses with a policy error instead of sending the query text.
 * Returns null when allowed, else the status and message to raise.
 */
export function queryEmbeddingDenial(decision: AiRoutingDecision): { status: number; message: string } | null {
  if (decision.kind === 'unavailable') {
    return { status: 503, message: 'AI routing policy could not be verified; retry shortly' };
  }
  if (!allowsProvider(decision, 'openrouter')) {
    return { status: 403, message: "Semantic history search is not available under this account's AI routing policy" };
  }
  return null;
}

/** Reuse compatible cached vectors. Cache misses surface as unavailable to callers. */
export async function embedQueryText(text: string): Promise<number[] | null> {
  const input = normalizeQueryText(text);
  if (!input) return null;

  const cacheKey = `${EMBED_CACHE_PREFIX}${await hashCacheInput(input)}`;
  const cached = await getCachedJson(cacheKey);
  return isUsableVector(cached) ? cached : null;
}
