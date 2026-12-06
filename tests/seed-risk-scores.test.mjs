import assert from 'node:assert/strict';
import { test } from 'node:test';
import { warmRiskScores } from '../scripts/seed-risk-scores.mjs';
import { DEFAULT_COLLECTORS, STANDALONE_INTERVAL_MIN } from '../scripts/personal-collect.mjs';

const quiet = { log() {} };
const answer = (body, status = 200) => async () => new Response(JSON.stringify(body), { status });
const scores = (n, extra = {}) => ({ ciiScores: Array.from({ length: n }, (_, i) => ({ region: `R${i}` })), degraded: false, stale: false, ...extra });

test('the warm-up counts a rebuilt response and rejects the static or stale fallbacks', async () => {
  assert.equal(await warmRiskScores({ fetchFn: answer(scores(31)), port: 3999, log: quiet }), 31);
  await assert.rejects(warmRiskScores({ fetchFn: answer(scores(31, { degraded: true })), log: quiet }), /not rebuilt/);
  await assert.rejects(warmRiskScores({ fetchFn: answer(scores(31, { stale: true })), log: quiet }), /not rebuilt/);
  await assert.rejects(warmRiskScores({ fetchFn: answer(scores(3)), log: quiet }), /3 countries/);
  await assert.rejects(warmRiskScores({ fetchFn: answer({}, 502), log: quiet }), /HTTP 502/);
});

test('the warm-up asks the local server and runs on every collector pass', async () => {
  let url = '';
  await warmRiskScores({ fetchFn: async (input) => { url = String(input); return new Response(JSON.stringify(scores(31))); }, port: 4123, log: quiet });
  assert.equal(url, 'http://127.0.0.1:4123/api/intelligence/v1/get-risk-scores');
  assert.equal(STANDALONE_INTERVAL_MIN['risk-scores'], 10);
  assert.ok(DEFAULT_COLLECTORS.includes('risk-scores'));
});
