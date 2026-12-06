import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTickerItems } from '../src/services/world-ticker.ts';

test('returns the market instruments in stable display order and keeps missing values', () => {
  const items = buildTickerItems({
    marketQuotes: { quotes: [{ symbol: '^TNX', price: 4.2, change: 0.1 }, { symbol: '^GSPC', price: 6000, change: 1 }, { symbol: '^IXIC', price: 19000, change: -1 }, { symbol: '^KS11', price: 2500, change: 0 }, { symbol: 'KRW=X', price: 1400, change: 0 }] },
    commodityQuotes: { quotes: [{ symbol: 'CL=F', price: 70, change: -2 }, { symbol: 'GC=F', price: 2700, change: 1 }] },
  });
  assert.deepEqual(items.map((item) => item.id), ['^TNX', '^GSPC', '^IXIC', '^KS11', '^N225', '000001.SS', '^HSI', '^GDAXI', '^TASI.SR', 'CL=F', 'GC=F', 'KRW=X']);
  assert.deepEqual(items.map((item) => item.value), [4.2, 6000, 19000, 2500, null, null, null, null, null, 70, 2700, 1400]);
  const stress = buildTickerItems({}, {
    fundingStress: { ofrFsi: { value: 0.42, change1d: 0.13 }, sofr: { rate: 4.3, changeBp: 2 } } as never,
    gasFlows: { origins: { russia: { gwhPerDay: 100, change7dPct: -2 }, norway: { gwhPerDay: 200, change7dPct: 1 }, lng: { gwhPerDay: 300, change7dPct: 3 } } },
  });
  assert.deepEqual(stress.slice(items.length, items.length + 2).map(({ label, value, changePct, changeKind, inverse }) => ({ label, value, changePct, changeKind, inverse })), [
    { label: 'OFR 스트레스', value: 0.42, changePct: 0.13, changeKind: 'abs', inverse: true },
    { label: 'SOFR', value: 4.3, changePct: 2, changeKind: 'bp', inverse: undefined },
  ]);
  assert.deepEqual(stress.slice(items.length + 2).map((item) => [item.label, item.value, item.changePct]), [
    ['EU 가스(러)', 100, -2], ['EU 가스(노)', 200, 1], ['LNG', 300, 3],
  ]);
  assert.equal(buildTickerItems({})[0].value, null);
});

test('adds Korean 10-year yield and provisional export growth without duplicating USD/KRW', () => {
  const items = buildTickerItems({ marketQuotes: { quotes: [{ symbol: 'KRW=X', price: 1400 }] } }, { korea: {
    ktb10y: { value: 3.4, changeBp: 2.1 },
    trade: { month: '202610', total: { exportYoyPct: 4.2 }, provisional: { period: '11월 1~10일', exportYoyPct: 8.7 } },
  } });
  assert.equal(items.filter((item) => item.id === 'KRW=X').length, 1);
  assert.deepEqual(items.slice(-2).map(({ label, value, changePct, changeKind }) => [label, value, changePct, changeKind]), [
    ['국고채 10년', 3.4, 2.1, 'bp'], ['한국 수출 11월 1~10일', 8.7, null, undefined],
  ]);
});

test('adds Japan, China, Europe and Gulf indexes and dates a quote that is stale or the only print', () => {
  const now = Date.parse('2026-12-06T04:00:00Z');
  const quote = (symbol: string, price: number, change: number, priceAt?: number) => ({ symbol, price, change, ...(priceAt ? { priceAt } : {}) });
  const items = buildTickerItems({ marketQuotes: { quotes: [
    quote('^N225', 59944.73, -2.7, Date.parse('2026-12-04T06:00:00Z')),
    quote('000001.SS', 3618.69, -1.24, now - 3_600_000),
    quote('^HSI', 22272.52, -1.17),
    quote('^GDAXI', 25917.05, 0.4, Date.parse('2026-12-04T16:30:00Z')),
    quote('^TASI.SR', 10223.76, 0.15, Date.parse('2026-12-06T02:00:00Z')),
  ] } }, {}, 'ko', now);
  const byId = Object.fromEntries(items.map((item) => [item.id, item]));
  // A closed market shows the day of its last print; a live one does not.
  assert.equal(byId['^N225']?.label, '닛케이 225 12-04');
  assert.equal(byId['000001.SS']?.label, '상하이종합');
  assert.equal(byId['^HSI']?.label, '항셍', 'no market time, no date');
  assert.equal(byId['^GDAXI']?.label, 'DAX 12-04');
  // Yahoo serves one dated print for Tadawul, so its date is always shown.
  assert.equal(byId['^TASI.SR']?.label, '사우디 TASI 12-06');
  assert.deepEqual([byId['^N225']?.value, byId['^N225']?.changePct, byId['^TASI.SR']?.digits], [59944.73, -2.7, 0]);
});
