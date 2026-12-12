/**
 * BCP-47 tag resolution for the i18next catalogue lookup.
 *
 * Split out of `src/services/i18n.ts` so it can be table-tested: that module
 * reaches for `import.meta.glob` at load time, which only exists under Vite, so
 * a `node --test` import of it fails before any assertion runs.
 *
 * `SUPPORTED_LANGUAGES` stays in `src/services/i18n.ts`.
 */

/**
 * Resolve a browser/user language tag to a catalogue code: the base subtag when
 * the catalogue supports it, `en` otherwise. `_` is folded to `-` first, for the
 * POSIX spelling that arrives from stored preferences.
 */
export function resolveLanguageTag(lng: string, supported: ReadonlySet<string>): string {
  const base = (lng || 'en').toLowerCase().replace(/_/g, '-').split('-')[0] || 'en';
  return supported.has(base) ? base : 'en';
}
