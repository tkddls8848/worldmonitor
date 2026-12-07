// Coverage fixes for the World Lens (docs/world-lens-data-report.md, "Coverage audit"):
// Russia (Moscow Exchange ISS), Iran (TSETMC), indexes whose Yahoo history is only
// the latest quote (own daily closes), and the IMF WEO codes the ISO table lacks.
// The fixture holds live captures; nothing here touches the network.

import assert from 'node:assert/strict';
import { X509Certificate } from 'node:crypto';
import test from 'node:test';

import { parseMoexHistoryBars } from '../scripts/_country-stock-index-moex.mjs';
import { MOEX_ROOT_CA_SHA256, loadMoexRootCa, moexFetch } from '../scripts/_moex-fetch.mjs';
import {
  LEDGER_DAYS, LENS_ONLY_INDEXES, moexReading, parseTsetmcHistoryBars, readingFromBars, stockReading,
  tsetmcReading, yahooReading,
} from '../scripts/_world-lens-stock-sources.mjs';
import { imfCpiCountryMap, splitImfCpiRows } from '../scripts/seed-world-cpi-imf.mjs';
import { parseWeo } from '../scripts/seed-world-lens-indicators.mjs';
import { LEDGER_FIELD, fetchWorldLensStocks, loadLensStockIndexes } from '../scripts/seed-world-lens-stocks.mjs';
import { WORLD_LENS_COUNTRIES, shiftLensDate } from '../shared/world-lenses.ts';
import fixture from './fixtures/world-lens-coverage-sources.json' with { type: 'json' };

const now = Date.parse(`${fixture.capturedAt}T12:00:00Z`);
const MOEX = { code: 'RU', symbol: 'IMOEX', name: 'MOEX Russia Index', source: 'moex-iss' };
const TASI = { code: 'SA', symbol: '^TASI.SR', name: 'Tadawul' };

test('MOEX ISS history becomes a 30-day return with the exchange as provenance', () => {
  const bars = parseMoexHistoryBars(fixture.moex);
  assert.ok(bars.length > 40);
  const close = date => bars.find(bar => bar.date === date).close;
  // 2026-11-04 is a Russian holiday, so the 30-day start is the previous session.
  const expected = Number((100 * (close('2026-12-04') / close('2026-11-03') - 1)).toFixed(4));
  const reading = moexReading(fixture.moex, MOEX, now);
  assert.equal(reading[0], expected);
  assert.equal(reading[1], Date.parse('2026-12-04'));
  assert.equal(reading[2], 'MOEX Russia Index · Moscow Exchange ISS · 2026-11-03 – 2026-12-04');
  assert.deepEqual(reading[6], { 7: Number((100 * (close('2026-12-04') / close('2026-11-27') - 1)).toFixed(4)), 30: expected });
  assert.equal(moexReading({ history: { columns: ['CLOSE'], data: [[1]] } }, MOEX, now), undefined, 'columns are read by name');
});

test('TSETMC TEDPIX history uses Gregorian session dates and ignores unusable rows', () => {
  const bars = parseTsetmcHistoryBars(fixture.tsetmc);
  assert.equal(bars.at(-1).date, '2026-12-05');
  assert.deepEqual(parseTsetmcHistoryBars({ indexB2: [{ dEven: 20261205, xNivInuClMresIbs: 0 }, { dEven: 'x', xNivInuClMresIbs: 1 }, null] }), []);
  assert.deepEqual(parseTsetmcHistoryBars({}), []);
  const close = date => bars.find(bar => bar.date === date).close;
  const reading = tsetmcReading(fixture.tsetmc, { name: 'TEDPIX' }, now);
  assert.equal(reading[0], Number((100 * (close('2026-12-05') / close('2026-11-04') - 1)).toFixed(4)));
  assert.equal(reading[2], 'TEDPIX · TSETMC · 2026-11-04 – 2026-12-05');
  // Tehran is already on 2026-12-06 here; its still-open day is never read.
  assert.equal(tsetmcReading(fixture.tsetmc, { name: 'TEDPIX' }, Date.parse('2026-12-14T12:00:00Z')), undefined);
});

test('a bar for the exchange current day is never used', () => {
  const bars = [{ date: '2026-10-31', close: 100 }, { date: '2026-11-30', close: 110 }, { date: '2026-12-01', close: 500 }];
  assert.deepEqual(readingFromBars(bars, '2026-12-01', 'X')[2], 'X · 2026-10-31 – 2026-11-30');
  assert.equal(readingFromBars(bars, '2026-12-01', 'X')[0], 10);
});

test('latest-quote-only Yahoo indexes accumulate closes until 30 days exist', () => {
  assert.equal(stockReading(fixture.yahooTasi, TASI, now), undefined, 'one close is not a 30-day return');
  const first = yahooReading(fixture.yahooTasi, TASI, now);
  assert.deepEqual(first.closes, { '2026-12-03': 10223.76 });

  // A ledger that already spans a month produces a labelled reading and is carried forward.
  const ledger = {};
  for (let day = 0; day <= 31; day++) ledger[shiftLensDate('2026-11-02', day)] = 10000 + day * 10;
    const next = yahooReading(fixture.yahooTasi, TASI, now, ledger);
  assert.equal(next.reading[0], Number((100 * (10223.76 / 10010 - 1)).toFixed(4)));
  assert.equal(next.reading[2], 'Tadawul · Yahoo Finance daily ledger · 2026-11-03 – 2026-12-03');
  assert.equal(next.closes['2026-12-03'], 10223.76, 'the fresh quote replaces the stored close for that date');

  // Entries older than the ledger window, or malformed ones, are dropped.
  const stale = yahooReading(fixture.yahooTasi, TASI, now, { [shiftLensDate('2026-12-06', -LEDGER_DAYS - 1)]: 1, 'not-a-date': 2, '2026-11-01': -5 });
  assert.deepEqual(stale.closes, { '2026-12-03': 10223.76 });
});

test('a closed session today is recorded for tomorrow but not read today', () => {
  const chart = structuredClone(fixture.yahooTasi);
  const meta = chart.chart.result[0].meta;
  const sameDay = Date.parse('2026-12-06T13:00:00Z');
  meta.regularMarketTime = Math.floor(Date.parse('2026-12-06T12:00:00Z') / 1000);
  meta.regularMarketPrice = 10400;
  meta.currentTradingPeriod = { regular: { end: Math.floor(Date.parse('2026-12-06T12:30:00Z') / 1000) } };
  assert.equal(yahooReading(chart, TASI, sameDay).closes['2026-12-06'], 10400);
  meta.currentTradingPeriod.regular.end = Math.floor(Date.parse('2026-12-06T15:00:00Z') / 1000);
  assert.equal(yahooReading(chart, TASI, sameDay).closes['2026-12-06'], undefined, 'still trading');
  assert.equal(yahooReading({ chart: { result: [{ meta: { symbol: 'X' } }] } }, TASI, now).closes, undefined);
});

test('the seeder routes each benchmark to its provider and keeps the ledger through an outage', async () => {
  const codes = loadLensStockIndexes().map(index => index.code);
  for (const code of ['RU', 'IR', 'PL', 'HU', 'EG', 'QA', 'KW', 'VN', 'SA', 'AE', 'NO']) assert.ok(codes.includes(code), code);
  assert.equal(new Set(codes).size, codes.length, 'one benchmark per country');
  assert.ok(codes.every(code => WORLD_LENS_COUNTRIES.includes(code)));
  assert.ok(LENS_ONLY_INDEXES.every(index => !loadLensStockIndexes().some(other => other !== index && other.code === index.code)));

  const calls = [];
  const fetchJson = async url => {
    calls.push(url);
    if (url.includes('TASI')) return fixture.yahooTasi;
    throw new Error('Yahoo unavailable');
  };
  const priorSa = { '2026-11-25': 9000 };
  const priorAe = { '2026-11-25': 6000 };
  const rows = await fetchWorldLensStocks(now, fetchJson, { [LEDGER_FIELD]: { SA: priorSa, AE: priorAe } }, {
    delayMs: 0, moexJson: async () => fixture.moex, tsetmcJson: async () => fixture.tsetmc,
  });
  assert.equal(rows.RU[0], moexReading(fixture.moex, MOEX, now)[0]);
  assert.match(rows.RU[2], /Moscow Exchange ISS/);
  assert.match(rows.IR[2], /TSETMC/);
  assert.deepEqual(rows[LEDGER_FIELD].SA, { '2026-11-25': 9000, '2026-12-03': 10223.76 });
  assert.deepEqual(rows[LEDGER_FIELD].AE, priorAe, 'a failed fetch keeps the closes gathered so far');
  assert.ok(calls.every(url => url.startsWith('https://query1.finance.yahoo.com/')), 'only Yahoo-sourced indexes use Yahoo');
  assert.ok(!calls.some(url => /IMOEX|TEDPIX/.test(url)));
  assert.equal(rows.SA, undefined, 'a one-day ledger measures nothing yet');
});

test('MOEX HTTPS trusts only the pinned Russian root, and only for the MOEX host', async () => {
  const certificate = new X509Certificate(loadMoexRootCa());
  assert.equal(certificate.fingerprint256, MOEX_ROOT_CA_SHA256);
  assert.equal(certificate.subject, certificate.issuer, 'a root, not a leaf');
  assert.match(certificate.subject, /Russian Trusted Root CA/);
  for (const url of ['https://example.com/iss/index.json', 'http://iss.moex.com/iss/index.json', 'https://iss.moex.com.evil.test/']) {
    await assert.rejects(() => moexFetch(url), /only serves https:\/\/iss\.moex\.com/);
  }
});

test('IMF WEO uses WBG and UVK for the West Bank and Gaza and Kosovo', () => {
  assert.deepEqual(parseWeo(fixture.weo, 'NGDP_RPCH', 2025), {
    PS: [4.3, Date.UTC(2025, 11, 31), '2025'],
    XK: [3.6, Date.UTC(2025, 11, 31), '2025'],
    KR: [1.1, Date.UTC(2025, 11, 31), '2025'],
  });
  assert.ok(WORLD_LENS_COUNTRIES.includes('PS') && WORLD_LENS_COUNTRIES.includes('XK'));
});

test('IMF CPI rows filed under WBG are kept for the West Bank and Gaza', () => {
  const countries = imfCpiCountryMap({ PSE: 'PS', KOR: 'KR' });
  assert.equal(countries.get('WBG'), 'PS');
  const rows = [
    { COUNTRY: 'WBG', INDEX_TYPE: 'CPI', FREQUENCY: 'M', TIME_PERIOD: '2026-M08', OBS_VALUE: '150.96', COMMON_REFERENCE_PERIOD: '2018A' },
    { COUNTRY: 'XXX', INDEX_TYPE: 'CPI', FREQUENCY: 'M', TIME_PERIOD: '2026-M08', OBS_VALUE: '1' },
  ];
  assert.deepEqual(splitImfCpiRows(rows, countries).national, { PS: [{ date: '2026-M08', value: 150.96 }] });
});
