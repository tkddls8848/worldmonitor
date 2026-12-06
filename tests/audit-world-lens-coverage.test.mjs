import assert from 'node:assert/strict';
import test from 'node:test';

import { PRIORITY_COUNTRIES, coverageMarkdown, fetchLensRows, summarizeLensCoverage } from '../scripts/audit-world-lens-coverage.mjs';
import { LENS_CATALOG, WORLD_LENS_COUNTRIES } from '../shared/world-lenses.ts';

test('coverage counts measured values and names the priority countries that lack one', () => {
  const rows = {
    stocks: [{ country: 'KR', value: -1.5 }, { country: 'JP', value: 0 }, { country: 'RU', value: null }, { country: 'IR' }],
  };
  const [stocks] = summarizeLensCoverage(rows, ['KR', 'JP', 'RU', 'IR', 'SA'], ['KR', 'JP', 'RU', 'IR', 'SA', 'FR']);
  assert.deepEqual(stocks, {
    lens: 'stocks', measured: 2, universe: 6, priorityMeasured: 2, priority: 5, priorityMissing: ['RU', 'IR', 'SA'],
  });
  assert.match(coverageMarkdown([stocks]), /\| `stocks` \| 2 \/ 6 \| 2 \/ 5 \| RU IR SA \|/);
});

test('the priority list names real lens countries once each', () => {
  assert.equal(new Set(PRIORITY_COUNTRIES).size, PRIORITY_COUNTRIES.length);
  assert.ok(PRIORITY_COUNTRIES.every(code => WORLD_LENS_COUNTRIES.includes(code)));
});

test('rows are read lens by lens from the local server', async () => {
  const seen = [];
  const rows = await fetchLensRows('http://local.test', async url => {
    seen.push(url);
    return { ok: true, json: async () => ({ countries: [{ country: 'KR', value: 1 }] }) };
  });
  assert.equal(seen.length, LENS_CATALOG.length);
  assert.ok(seen.every(url => url.startsWith('http://local.test/api/world-overview/v1/get-world-lenses?lens=')));
  assert.deepEqual(Object.keys(rows), LENS_CATALOG.map(lens => lens.id));
  await assert.rejects(() => fetchLensRows('http://local.test', async () => ({ ok: false, status: 503 })), /HTTP 503/);
});
