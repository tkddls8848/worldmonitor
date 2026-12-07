import assert from 'node:assert/strict';
import test from 'node:test';
import {
  advisoryReadings, designationReadings, earthquakeReadings, freshMarketReadings,
  industrialReadings, newsTensionReadings, outbreakReadings,
} from '../scripts/_world-lens-observations.mjs';
import { fxReadings, fetchWorldLensFx } from '../scripts/seed-world-lens-fx.mjs';
import { stockReading } from '../scripts/seed-world-lens-stocks.mjs';
import { baselineWindow, currentWindow, no2YearOverYear } from '../scripts/seed-no2-activity.mjs';
import { WORLD_LENS_DAY as day } from '../shared/world-lenses.ts';
import fixture from './fixtures/world-lens-fast-sources.json' with { type: 'json' };

const now = Date.parse(`${fixture.capturedAt}T12:45:00Z`);

test('dated FX rates measure the change in currency value, union membership, and dollarization', async () => {
  const [latest] = fixture.fx;
  const tables = new Map(fixture.fx.map(row => [row.date, row]));
  const rows = fxReadings(latest, tables);
  assert.equal(rows.KR[0], 0.3253, 'a won that buys more dollars is positive');
  assert.equal(rows.KR[5], 'KRW');
  // The won's own move: 1344.07 per USD a week earlier, 1329.21 now.
  assert.deepEqual(rows.KR[6], { 7: 1.1179, 30: 0.3253 });
  for (const [left, right] of [['FR', 'DE'], ['CM', 'GA'], ['SN', 'CI'], ['AG', 'DM']]) {
    assert.deepEqual(rows[left], rows[right]);
  }
  for (const code of ['US', 'EC', 'PA', 'SV', 'TL', 'FM']) assert.ok(Object.is(rows[code][0], 0), `${code} is a measured, unsigned zero`);
  assert.equal(rows.ZW, undefined);
  assert.equal(rows.PS, undefined);
  assert.equal(rows.JP, undefined, 'Missing rate is unmeasured');
  const seeded = await fetchWorldLensFx(now, async date => {
    if (!tables.has(date)) throw new Error('Not published');
    return tables.get(date);
  });
  assert.deepEqual(seeded, rows);
  assert.deepEqual(freshMarketReadings(rows, now + 5 * day, 4), {});
});

test('Yahoo closes align with the exchange calendar and skip the exchange current day', () => {
  const index = { symbol: '^KS11', name: 'KOSPI' };
  const row = stockReading(fixture.stock, index, now);
  // The index's own close-to-close move over the last week.
  const { timestamp, indicators } = fixture.stock.chart.result[0];
  const close = date => indicators.quote[0].close[timestamp.findIndex(time => new Date(time * 1000).toISOString().startsWith(date))];
  const ownWeek = Number((100 * (close('2026-11-30') / close('2026-11-23') - 1)).toFixed(4));
  assert.equal(row[0], -8.8919);
  assert.equal(row[1], Date.parse('2026-11-30'));
  assert.deepEqual(row[6], { 7: ownWeek, 30: -8.8919 });
  assert.equal(stockReading(fixture.stock, { ...index, symbol: '^GSPC' }, now), undefined);
  assert.equal(stockReading(fixture.stock, index, now + 15 * day), undefined);
});

test('GDELT uses consecutive complete weeks and country article coverage', () => {
  const rows = newsTensionReadings(fixture.gdelt, now);
  assert.equal(rows.KR[0], 3.5503);
  assert.deepEqual(rows.KR[4], { 7: -3.3229 });
  const incomplete = structuredClone(fixture.gdelt);
  incomplete.days['2026-11-28'].cohorts = 95;
  assert.deepEqual(newsTensionReadings(incomplete, now), {});
  const noBaseline = structuredClone(fixture.gdelt);
  delete noBaseline.days['2026-11-10'];
  assert.deepEqual(newsTensionReadings(noBaseline, now).KR[4], {});
});

test('GDELT retains denominators and applies the inclusive floor to each complete week', () => {
  const snapshot = structuredClone(fixture.gdelt);
  for (const day of Object.values(snapshot.days)) {
    for (const code of ['CR', 'HT', 'GT', 'HN']) delete day.countries[code];
  }
  const recent = snapshot.days['2026-11-30'].countries;
  const previous = snapshot.days['2026-11-23'].countries;
  const baseline = snapshot.days['2026-11-16'].countries;
  recent.CR = previous.HT = baseline.GT = [299, 0];
  recent.HT = recent.GT = recent.HN = [300, 30];
  previous.CR = previous.GT = previous.HN = [300, 60];
  baseline.CR = baseline.HT = baseline.HN = [300, 0];
  const rows = newsTensionReadings(snapshot, now);
  assert.equal(rows.CR[0], null);
  assert.equal(rows.HT[0], null);
  assert.equal(rows.GT[0], -10);
  assert.deepEqual(rows.GT[4], {});
  assert.equal(rows.HN[0], -10);
  assert.deepEqual(rows.HN[4], { 7: 20 });
  assert.deepEqual(rows.GT[3], {
    currentArticles: 300, currentConflictArticles: 30,
    previousArticles: 300, previousConflictArticles: 60,
    baselineArticles: 299, baselineConflictArticles: 0,
  });
});

test('NO₂ uses the matching prior-year window and preserves unavailable source comparisons', () => {
  const current = currentWindow(now);
  const prior = baselineWindow(current, 1);
  const days = Object.fromEntries([
    ...current.dates.map(date => [date, [0.00012, 0.75]]),
    ...prior.dates.map(date => [date, [0.0001, 0.75]]),
  ]);
  assert.equal(no2YearOverYear({ days }, current), 20);
  delete days[prior.windowStart];
  assert.equal(no2YearOverYear({ days }, current), undefined);
  const row = { countryCode: 'KR', kind: 'country', current, yearOverYear: { 0: 20, 7: 11 } };
  const data = { generatedAt: new Date(now).toISOString(), regions: { country: row, cluster: { ...row, kind: 'cluster', countryCode: 'JP' } } };
  assert.deepEqual(industrialReadings(data, now), {
    KR: [20, Date.parse(current.windowEnd), `${current.windowStart} – ${current.windowEnd}`, {}, { 7: 11 }],
  });
  assert.deepEqual(industrialReadings(data, now + 4 * day), {});
  // Effective windows (newest stored day) override the nominal window end; old payloads above still read.
  const effective = { start: '2026-10-06', end: '2026-11-30', baselineStart: '2025-10-06', baselineEnd: '2025-11-30' };
  const fresh = { ...data, regions: { country: { ...row, yearOverYearWindows: { 0: effective } } } };
  assert.deepEqual(industrialReadings(fresh, now).KR.slice(0, 3), [20, Date.parse('2026-11-30'), '10-06 ~ 11-30 vs 전년 동기']);
});

test('travel levels use the highest comparable national register and reject a missing register', () => {
  const row = (sourceCountry, level) => ({ country: 'KR', sourceCountry, level });
  const data = { fetchedAt: new Date(now).toISOString(), registerLevels: [
    row('US', 'normal'), row('AU', 'caution'), row('UK', 'do-not-travel'), row('US', 'cdc-3'),
  ] };
  assert.deepEqual(advisoryReadings(data, now).KR, [2, now, '2026-12-01', { US: 1, AU: 2 }]);
  assert.deepEqual(advisoryReadings({ ...data, registerLevels: [row('US', 'normal')] }, now), {});
  assert.deepEqual(advisoryReadings(data, now + day), {});
});

test('WHO reports count country-coded recent notices and retain the last publication date', () => {
  const row = { id: 'a', sourceName: 'WHO', publishedAt: now - day, countryCode: 'KR' };
  const data = { fetchedAt: now, outbreaks: [row, row, { ...row, id: 'b', publishedAt: now - 4 * day },
    { ...row, id: 'c', countryCode: 'JP', publishedAt: now - 31 * day },
    { ...row, id: 'd', countryCode: 'US', sourceName: 'CDC' }] };
  assert.deepEqual(outbreakReadings(data, now), { KR: [2, row.publishedAt, '2026-11-01 – 2026-12-01'] });
});

test('designation stock uses matching store metadata and does not infer zero elsewhere', () => {
  const counts = { KR: 5, AU: 0, CN: -1, JP: 20 };
  const meta = { fetchedAt: now };
  const snapshot = { fetchedAt: now - 100, datasetDate: now - day };
  const rows = designationReadings(counts, meta, snapshot, now);
  assert.deepEqual(Object.keys(rows), ['KR', 'JP']);
  assert.deepEqual(rows.KR, [5, now - day, '2026-11-30']);
  assert.deepEqual(designationReadings(counts, meta, { ...snapshot, fetchedAt: now - day }, now), {});
});

test('USGS weekly land match excludes offshore epicenters, holes, duplicates, and old events', () => {
  const square = x => [[x, 0], [x + 10, 0], [x + 10, 10], [x, 10], [x, 0]];
  const land = [
    { code: 'KR', polygons: [[square(0), [[2, 2], [4, 2], [4, 4], [2, 4], [2, 2]]]] },
    { code: 'JP', polygons: [[square(20)]] },
  ];
  const quake = (id, lon, lat, occurredAt = now) => ({
    id, occurredAt, magnitude: 5, location: { longitude: lon, latitude: lat },
  });
  const data = { newestAt: now, earthquakes: [
    quake('a', 1, 1), quake('a', 1, 1), quake('b', 3, 3), quake('c', 13, 1), quake('d', 23, 1, now - 8 * day),
  ] };
  assert.equal(earthquakeReadings(data, now, land).KR[0], 1);
  assert.equal(earthquakeReadings(data, now, land).JP[0], 0);
  assert.deepEqual(earthquakeReadings(data, now + day, land), {});
});
