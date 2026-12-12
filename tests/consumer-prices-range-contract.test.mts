import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { after, before, beforeEach, describe, it, mock } from 'node:test';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const readSource = (path: string) => readFileSync(resolve(root, path), 'utf8');

const cacheStore = new Map<string, unknown>();
const requestedKeys: string[] = [];
const originalFetch = globalThis.fetch;

let getConsumerPriceBasketSeries: typeof import('../server/worldmonitor/consumer-prices/v1/get-consumer-price-basket-series.ts').getConsumerPriceBasketSeries;
let listConsumerPriceCategories: typeof import('../server/worldmonitor/consumer-prices/v1/list-consumer-price-categories.ts').listConsumerPriceCategories;

before(async () => {
  process.env.UPSTASH_REDIS_REST_URL = 'https://stub-upstash.test';
  process.env.UPSTASH_REDIS_REST_TOKEN = 'stub-token';
  process.env.VERCEL_ENV = 'production';

  mock.method(globalThis, 'fetch', async (url, init) => {
    const href = typeof url === 'string' ? url : url instanceof URL ? url.href : url.url;
    const match = href.match(/\/get\/([^/?#]+)$/);
    if (!match) return originalFetch(url, init);

    const key = decodeURIComponent(match[1]);
    requestedKeys.push(key);
    const value = cacheStore.get(key);
    return new Response(JSON.stringify({ result: value === undefined ? null : JSON.stringify(value) }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });

  ({ getConsumerPriceBasketSeries } = await import('../server/worldmonitor/consumer-prices/v1/get-consumer-price-basket-series.ts'));
  ({ listConsumerPriceCategories } = await import('../server/worldmonitor/consumer-prices/v1/list-consumer-price-categories.ts'));
});

after(() => {
  mock.restoreAll();
});

beforeEach(() => {
  cacheStore.clear();
  requestedKeys.length = 0;
});

describe('consumer-prices unsupported range fallback', () => {
  it('serves the backed 30d basket series for range=180d without reporting an upstream fault', async () => {
    const expected = {
      marketCode: 'ae',
      basketSlug: 'essentials-ae',
      asOf: '1787788800000',
      currencyCode: 'AED',
      range: '30d',
      essentialsSeries: [{ date: '2026-08-27', index: 101.2 }],
      valueSeries: [{ date: '2026-08-27', index: 99.8 }],
      upstreamUnavailable: false,
    };
    cacheStore.set('consumer-prices:basket-series:ae:essentials-ae:30d', expected);

    const response = await getConsumerPriceBasketSeries({}, {
      marketCode: 'ae',
      basketSlug: 'essentials-ae',
      range: '180d',
    });

    assert.deepEqual(response, expected);
    assert.deepEqual(requestedKeys, ['consumer-prices:basket-series:ae:essentials-ae:30d']);
  });

  it('serves the backed 30d categories for range=180d without reporting an upstream fault', async () => {
    const expected = {
      marketCode: 'ae',
      asOf: '1787788800000',
      range: '30d',
      categories: [{
        slug: 'dairy',
        name: 'Dairy',
        wowPct: 0.3,
        momPct: 1.2,
        currentIndex: 101.2,
        sparkline: [100, 101.2],
        coveragePct: 100,
        itemCount: 10,
      }],
      upstreamUnavailable: false,
    };
    cacheStore.set('consumer-prices:categories:ae:30d', expected);

    const response = await listConsumerPriceCategories({}, {
      marketCode: 'ae',
      basketSlug: 'essentials-ae',
      range: '180d',
    });

    assert.deepEqual(response, expected);
    assert.deepEqual(requestedKeys, ['consumer-prices:categories:ae:30d']);
  });
});


describe('consumer price seeded selection boundary', () => {
  it('accepts the published basket-series request example', async () => {
    const spec = JSON.parse(readSource('docs/api/ConsumerPricesService.openapi.json'));
    const parameters = spec.paths['/api/consumer-prices/v1/get-consumer-price-basket-series'].get.parameters;
    const examples = Object.fromEntries(parameters.map((parameter: { name: string; example: string }) => [parameter.name, parameter.example]));
    const response = await getConsumerPriceBasketSeries({}, {
      marketCode: examples.market_code, basketSlug: examples.basket_slug, range: examples.range,
    });
    assert.equal(response.marketCode, examples.market_code.toLowerCase());
    assert.equal(response.basketSlug, examples.basket_slug);
    assert.deepEqual(requestedKeys, [`consumer-prices:basket-series:${response.marketCode}:${response.basketSlug}:${examples.range}`]);
  });

  it('accepts every configured basket, normalizes market case and defaults its basket', async () => {
    for (const market of ['ae', 'sa', 'ch', 'sg', 'us', 'gb', 'br', 'in', 'au', 'ke']) {
      const basket = `essentials-${market}`;
      requestedKeys.length = 0;
      const response = await getConsumerPriceBasketSeries({}, { marketCode: market.toUpperCase(), basketSlug: '', range: '30d' });
      assert.equal(response.marketCode, market);
      assert.equal(response.basketSlug, basket);
      assert.deepEqual(requestedKeys, [`consumer-prices:basket-series:${market}:${basket}:30d`]);
      requestedKeys.length = 0;
      await getConsumerPriceBasketSeries({}, { marketCode: market, basketSlug: basket.toUpperCase(), range: '30d' });
      assert.deepEqual(requestedKeys, [`consumer-prices:basket-series:${market}:${basket}:30d`]);
    }
  });

  it('rejects unsupported, oversized and mismatched selections without dataset reads', async () => {
    for (const [marketCode, basketSlug] of [['zz', ''], ['a'.repeat(100), ''], ['ae', 'x'.repeat(100)], ['ae', 'essentials-us'], ['ae:', ''], ['ae', 'essentials-ae:extra']]) {
      requestedKeys.length = 0;
      await assert.rejects(getConsumerPriceBasketSeries({}, { marketCode, basketSlug, range: '30d' }), { name: 'ValidationError' });
      assert.deepEqual(requestedKeys, []);
    }
  });

  it('validates freshness markets before dataset reads and preserves AE default', async () => {
    const { getConsumerPriceFreshness } = await import('../server/worldmonitor/consumer-prices/v1/get-consumer-price-freshness.ts');
    for (const marketCode of ['zz', 'a'.repeat(100), 'ae:extra']) {
      requestedKeys.length = 0;
      await assert.rejects(getConsumerPriceFreshness({}, { marketCode }), { name: 'ValidationError' });
      assert.deepEqual(requestedKeys, []);
    }
    for (const marketCode of ['', 'AE']) {
      requestedKeys.length = 0;
      const response = await getConsumerPriceFreshness({}, { marketCode });
      assert.equal(response.marketCode, 'ae');
      assert.deepEqual(requestedKeys, ['consumer-prices:freshness:ae']);
    }
  });
});
