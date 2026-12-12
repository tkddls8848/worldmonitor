/**
 * Shared helpers for i18n locale tooling.
 */

/**
 * Flatten a nested translation object into dot-delimited leaf paths.
 * Arrays are treated as leaf values (translations are objects of strings).
 *
 * Assumes individual keys contain no literal `.` — matching i18next's default
 * `keySeparator: '.'`, where a dotted key would itself be ambiguous at runtime.
 *
 * @param {unknown} obj
 * @param {string} [prefix]
 * @returns {string[]}
 */
export function flattenKeys(obj, prefix = '') {
  /** @type {string[]} */
  const keys = [];

  if (obj && typeof obj === 'object' && !Array.isArray(obj)) {
    for (const [key, value] of Object.entries(obj)) {
      const path = prefix ? `${prefix}.${key}` : key;
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        keys.push(...flattenKeys(value, path));
      } else {
        keys.push(path);
      }
    }
  }

  return keys;
}

/**
 * Tokenize a flattened locale path into object keys and array indices.
 *
 * @param {string} dotted
 * @returns {Array<{type: 'key', value: string} | {type: 'index', value: number}>}
 */
export function localePathTokens(dotted) {
  const tokens = [];
  for (const part of dotted.split('.')) {
    const match = part.match(/^([^[]*)((?:\[\d+\])*)$/);
    if (match?.[1]) tokens.push({ type: 'key', value: match[1] });
    if (match?.[2]) {
      for (const index of match[2].matchAll(/\[(\d+)\]/g)) {
        tokens.push({ type: 'index', value: Number(index[1]) });
      }
    }
  }
  return tokens;
}

export function flatten(obj, prefix = '', out = {}) {
  if (Array.isArray(obj)) {
    // Array elements get encoded with a `[N]` suffix so setNested can rebuild
    // the array shape on the receiving end. Required for things like pricing
    // tier `features` lists that i18next consumes via `returnObjects: true`.
    obj.forEach((item, i) => {
      const key = `${prefix}[${i}]`;
      if (typeof item === 'string') out[key] = item;
      else if (item && typeof item === 'object') flatten(item, key, out);
    });
    return out;
  }
  for (const [k, v] of Object.entries(obj)) {
    const key = prefix ? `${prefix}.${k}` : k;
    if (Array.isArray(v)) flatten(v, key, out);
    else if (v && typeof v === 'object') flatten(v, key, out);
    else if (typeof v === 'string') out[key] = v;
  }
  return out;
}

// Return the CLDR plural categories required for this locale. Driven by
// the V8-native Intl.PluralRules so adding a new locale to LOCALES picks up
// the right categories automatically — no per-locale lookup table to drift.
//   en/fr/de/...    → ['one','other']
//   ro              → ['one','few','other']
//   hr              → ['one','few','other']
//   cs/pl/ru        → ['one','few','many','other']
//   ar              → ['zero','one','two','few','many','other']
//   ja/ko/zh/vi/th  → ['other']
// The returned array is normalized to the CLDR canonical category order
// (zero, one, two, few, many, other). V8 does NOT guarantee an ordering for
// `pluralCategories` across versions — this Node (v22.23.2) returns
// ['few','many','one','other'] for ru, which contradicted the docstring above
// and made a deep-equal assertion on the order flaky across Node upgrades.
// Every consumer treats the result as a SET (expectedKeysForLocale,
// classifyKeys, completeness checks), so the normalization is safe; only the
// order of generated JSON keys would change, which is cosmetic.
const CLDR_PLURAL_ORDER = ['zero', 'one', 'two', 'few', 'many', 'other'];

function canonicalPluralOrder(categories) {
  return [...categories].sort((a, b) => {
    const ia = CLDR_PLURAL_ORDER.indexOf(a);
    const ib = CLDR_PLURAL_ORDER.indexOf(b);
    return (ia === -1 ? CLDR_PLURAL_ORDER.length : ia) - (ib === -1 ? CLDR_PLURAL_ORDER.length : ib) || a.localeCompare(b, 'en-US');
  });
}

export function getPluralCategories(loc) {
  try {
    // `?? ['one','other']` covers the case where pluralCategories itself is
    // absent (older Node where the property predates the spec) — the catch
    // block only fires on constructor throws (e.g. unknown locale tag), not
    // on a successful constructor that returns an options object without
    // the property. Without this guard the next `for (const cat of ...)`
    // throws TypeError mid-run.
    const categories = new Intl.PluralRules(loc).resolvedOptions().pluralCategories;
    return categories ? canonicalPluralOrder(categories) : ['one', 'other'];
  } catch {
    return ['one', 'other'];
  }
}

// Identify pluralized "bases" in EN — keys where both `<base>_one` and
// `<base>_other` exist. EN only ever defines those two (English plural
// rules collapse everything else into _other), but the script will fan
// these out per-locale in expectedKeysForLocale().
export function findPluralBases(enFlat) {
  const bases = new Map();
  for (const k of Object.keys(enFlat)) {
    const m = k.match(/^(.+)_(one|other)$/);
    if (!m) continue;
    const [, base, suffix] = m;
    if (!bases.has(base)) bases.set(base, {});
    bases.get(base)[suffix] = enFlat[k];
  }
  return new Map([...bases].filter(([, v]) => v.one && v.other));
}

// Build the set of keys we EXPECT this locale to have. For non-plural
// keys this is a 1:1 copy of EN. For pluralized bases, EN's `_one`/
// `_other` pair is expanded to one key per CLDR category the locale
// requires. The expected-value (the EN source) is `_one` for the `_one`
// slot, otherwise the `_other` form — which is the more representative
// "count != 1" sentence and the right morphological baseline for every
// non-one category the model is being asked to inflect.
// Convention: any dotted path segment that starts with `_` is a "private"
// translator-instruction key (e.g. `_methodologyLink_translatorNote` is a
// TODO note for human translators about its sibling `methodologyLink`).
// Such values are meant to remain in English so translators reading the
// raw locale files can understand them; sending them through the model
// has produced visible mistranslations (Arabic/Japanese/Portuguese/Thai
// translated the note text itself). Skip them here so they never enter
// either the missing-keys batch or the post-write coverage scan.
function isPrivateKey(k) {
  return k.split('.').some(seg => seg.startsWith('_'));
}

export function expectedKeysForLocale(enFlat, pluralBases, categories) {
  const expected = {};
  const pluralEnKeys = new Set();
  for (const base of pluralBases.keys()) {
    pluralEnKeys.add(`${base}_one`);
    pluralEnKeys.add(`${base}_other`);
  }
  for (const [k, v] of Object.entries(enFlat)) {
    if (isPrivateKey(k)) continue;
    if (!pluralEnKeys.has(k)) expected[k] = v;
  }
  for (const [base, forms] of pluralBases) {
    if (isPrivateKey(base)) continue;
    for (const cat of categories) {
      expected[`${base}_${cat}`] = cat === 'one' ? forms.one : forms.other;
    }
  }
  return expected;
}
