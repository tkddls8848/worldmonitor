import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import {
  BREADTH_HISTORY_KEY,
  readBreadthHistory,
  readPublishedPctAbove200d,
} from '../scripts/_sp500-breadth.mjs';

describe('readBreadthHistory', () => {
  it('returns null for an HTTP 200 empty key', async () => {
    const fetchImpl = async () => new Response(JSON.stringify({ result: null }), { status: 200 });
    assert.equal(await readBreadthHistory({ fetchImpl, url: 'https://upstash.example', token: 't' }), null);
  });

  it('throws on a failed GET instead of treating it as empty history', async () => {
    const fetchImpl = async () => new Response('timeout', { status: 503 });
    const err = await readBreadthHistory({ fetchImpl, url: 'https://upstash.example', token: 't' }).then(
      () => null,
      (caught) => caught,
    );
    assert.match(err?.message ?? '', /Breadth history GET HTTP 503/);
    assert.equal(err.nonRetryable, false);
  });

  it('throws when Redis credentials are missing', async () => {
    const err = await readBreadthHistory({ fetchImpl: async () => { throw new Error('should not fetch'); } }).then(
      () => null,
      (caught) => caught,
    );
    assert.match(err?.message ?? '', /Missing UPSTASH/);
    assert.equal(err.nonRetryable, true);
  });
});

describe('readPublishedPctAbove200d', () => {
  it('returns the published current 200d reading', async () => {
    const payload = { current: { pctAbove20d: 20, pctAbove50d: 50, pctAbove200d: 64.07 }, history: [] };
    const fetchImpl = async (url) => {
      assert.match(url, new RegExp(`/get/${encodeURIComponent(BREADTH_HISTORY_KEY)}$`));
      return new Response(JSON.stringify({ result: JSON.stringify(payload) }), { status: 200 });
    };
    assert.equal(await readPublishedPctAbove200d({ fetchImpl, url: 'https://upstash.example', token: 't' }), 64.07);
  });

  it('returns null when the published current 200d is missing', async () => {
    const payload = { current: { pctAbove20d: 20, pctAbove50d: 50, pctAbove200d: null }, history: [] };
    const fetchImpl = async () => new Response(JSON.stringify({ result: JSON.stringify(payload) }), { status: 200 });
    assert.equal(await readPublishedPctAbove200d({ fetchImpl, url: 'https://upstash.example', token: 't' }), null);
  });
});
