import { STRIPPABLE_AT_BOOT_RE, scrubUrl } from '../../shared/sensitive-url-params';

/**
 * Strip params nobody reads (STRIPPABLE_AT_BOOT_RE) from the live URL. Params
 * with a deferred reader stay; their consumers delete them after reading.
 */
export function stripSensitiveParamsFromUrl(): void {
  if (typeof window === 'undefined') return;
  let url: URL;
  try {
    url = new URL(window.location.href);
  } catch {
    return;
  }
  if (!scrubUrl(url, STRIPPABLE_AT_BOOT_RE)) return;
  const query = url.searchParams.toString();
  try {
    window.history.replaceState({}, '', url.pathname + (query ? `?${query}` : '') + url.hash);
  } catch {
    // History API unavailable (extreme embed cases).
  }
}
