import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  expectedKeysForLocale,
  findPluralBases,
  flatten,
  flattenKeys,
  getPluralCategories,
} from '../scripts/_locale-keys.mjs';
import { syncFromTemplate } from '../scripts/sync-locale-keys.mjs';

const __dirname = dirname(fileURLToPath(import.meta.url));
const LOCALES_DIR = join(__dirname, '..', 'src', 'locales');
const STALE_WEATHER_SCOPE_BY_LOCALE = Object.freeze({
  'ko.json': /미국(?:·|과 )캐나다/,
});

// Weather alerts merge NWS, ECCC, and WMO SWIC into one official-warning
// pipeline. Copy must name all three agencies so a label cannot quietly shrink
// back to US-only NWS. Each file is still asserted; a locale with no entry
// fails loudly rather than going unasserted.
describe('locale completeness', () => {
  const en = JSON.parse(readFileSync(join(LOCALES_DIR, 'en.json'), 'utf8'));
  const enKeys = flattenKeys(en);
  const enFlat = flatten(en);
  const pluralBases = findPluralBases(enFlat);
  const localeFiles = readdirSync(LOCALES_DIR)
    .filter((name) => name.endsWith('.json') && name !== 'en.json' && name !== 'en.shell.json')
    .sort();

  // Sanity tripwire: en is the source catalog (~2400 keys today). A drop below
  // 2000 means the catalog collapsed (bad parse / mass deletion), which would
  // make the per-locale completeness checks below pass vacuously.
  it('en.json defines at least 2000 translation keys', () => {
    // inventory-contract: locale-key-completeness; classification: floor; promise: the English UI catalog remains a full product surface; reason: a 2000-key floor detects mass deletion before locale parity can pass vacuously
    assert.ok(enKeys.length >= 2000, `expected a large en catalog, got ${enKeys.length}`);
  });

  it('syncs only the plural keys in a locale CLDR projection', () => {
    const template = {
      cart: {
        items_one: 'one item',
        items_other: 'many items',
      },
      plain: 'Plain copy',
    };
    const locale = { cart: { items_one: 'uno' } };
    const templateFlat = flatten(template);
    const expected = expectedKeysForLocale(
      templateFlat,
      findPluralBases(templateFlat),
      ['zero', 'one', 'two', 'few', 'many', 'other'],
    );

    assert.deepEqual(syncFromTemplate(template, locale, expected), {
      cart: {
        items_one: 'uno',
        items_other: 'many items',
        items_zero: 'many items',
        items_two: 'many items',
        items_few: 'many items',
        items_many: 'many items',
      },
      plain: 'Plain copy',
    });
  });

  it('does not add an English singular variant to an other-only locale', () => {
    // The projection must not import a CLDR category the locale never uses.
    // Writing `_one` into a locale whose plural rules have no `one` is what
    // makes a sync look complete while emitting a key i18next never selects.
    const template = { alerts_one: '{{count}} alert', alerts_other: '{{count}} alerts', title: 'Status' };
    const templateFlat = flatten(template);
    const expected = expectedKeysForLocale(
      templateFlat,
      findPluralBases(templateFlat),
      getPluralCategories('ja'),
    );

    assert.deepEqual(
      syncFromTemplate(template, { alerts_other: '通知' }, expected),
      { alerts_other: '通知', title: 'Status' },
    );
  });

  it('rebuilds missing flattened array paths as arrays', () => {
    const template = { pricing: { features: ['First', 'Second'] } };
    const expected = { 'pricing.features[0]': 'First', 'pricing.features[1]': 'Second' };

    assert.deepEqual(syncFromTemplate(template, {}, expected), template);
    assert.equal(Array.isArray(syncFromTemplate(template, {}, expected).pricing.features), true);
  });

  for (const file of localeFiles) {
    it(`${file} contains every key required by its CLDR plural rules`, () => {
      const locale = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'));
      const localeKeySet = new Set(flattenKeys(locale));
      const localeCode = file.replace(/\.json$/, '');
      const expected = Object.keys(
        expectedKeysForLocale(enFlat, pluralBases, getPluralCategories(localeCode)),
      );
      const missing = expected.filter((key) => !localeKeySet.has(key));

      // inventory-contract: locale-key-completeness; classification: parity; reason: missing-key parity follows each locale's exact CLDR contract, not English-only plural suffixes or a catalog total
      assert.equal(
        missing.length,
        0,
        `${file} is missing ${missing.length} key(s): ${missing.slice(0, 10).join(', ')}${
          missing.length > 10 ? '…' : ''
        }`,
      );
    });
  }

  // The chokepoint strip shows these names on every dashboard. An English value
  // left in a catalogue renders as English to that locale's readers. Latin-script
  // locales may keep "Suez" or "Panama", but the descriptive names are English
  // phrases, and a non-Latin-script locale has no reason to show Latin text here.
  // flow.mbd is a unit and creditName names an EIA publication.
  const NON_LATIN_SCRIPT = new Set([
    'ar.json', 'bg.json', 'el.json', 'fa.json', 'hi.json', 'ja.json', 'ko.json',
    'ru.json', 'th.json', 'uk.json', 'zh-TW.json', 'zh.json',
  ]);
  const enStrip = flatten(en.components.chokepointStrip);
  for (const file of localeFiles) {
    it(`${file} translates the chokepoint strip names instead of copying English`, () => {
      const locale = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'));
      const strip = flatten(locale.components.chokepointStrip);
      for (const key of ['shortName.bosphorus', 'shortName.doverStrait']) {
        assert.notEqual(strip[key], enStrip[key], `${file} chokepointStrip.${key} is still English`);
      }
      if (!NON_LATIN_SCRIPT.has(file)) return;
      const copied = Object.keys(enStrip).filter((key) =>
        key !== 'flow.mbd' && key !== 'attribution.creditName' && strip[key] === enStrip[key]);
      assert.deepEqual(copied, [], `${file} chokepointStrip keys still English: ${copied.join(', ')}`);
      for (const [key, value] of Object.entries(strip)) {
        if (key.startsWith('shortName.')) {
          assert.doesNotMatch(value, /[A-Za-z]/, `${file} chokepointStrip.${key} shows Latin text: ${value}`);
        }
      }
    });
  }

  for (const file of ['en.json', ...localeFiles]) {
    it(`${file} names omitted countries in the partial assessment copy toast`, () => {
      const locale = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'));
      for (const placeholder of ['{{count}}', '{{max}}', '{{omitted}}']) {
        assert.ok(locale.focus.draftCopiedPartial.includes(placeholder), `${file} is missing ${placeholder}`);
      }
    });
  }

  for (const file of ['en.json', ...localeFiles]) {
    it(`${file} discloses NWS, ECCC, and WMO SWIC coverage in the weather layer help, not the short label`, () => {
      const locale = JSON.parse(readFileSync(join(LOCALES_DIR, file), 'utf8'));
      const staleScope = STALE_WEATHER_SCOPE_BY_LOCALE[file];
      const label = locale.components.deckgl.layers.weatherAlerts;
      assert.equal(typeof label, 'string');
      assert.doesNotMatch(label, /[(（]|NWS|SWIC/, `${file} weatherAlerts label must stay short`);
      const values = [
        locale.components.deckgl.layerHelp.descriptions.weatherAlerts,
        locale.components.deckgl.layerHelp.descriptions.weatherAlertsMarket,
      ];

      for (const value of values) {
        assert.equal(typeof value, 'string');
        assert.match(value, /NWS/i, `${file} weather coverage copy must identify NWS`);
        assert.match(value, /ECCC/i, `${file} weather coverage copy must identify ECCC`);
        assert.match(value, /WMO|SWIC/i, `${file} weather coverage copy must identify WMO SWIC`);
        if (staleScope) {
          assert.doesNotMatch(
            value,
            staleScope,
            `${file} weather coverage copy must not retain the former US/Canada-only scope`,
          );
        }
      }
    });
  }
});
