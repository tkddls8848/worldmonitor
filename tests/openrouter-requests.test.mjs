import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fetchLlm, openOpenRouterQuota } from '../shared/openrouter-requests.mjs';

const CHAT = 'https://openrouter.ai/api/v1/chat/completions';
const MODEL = 'google/gemma-4-26b-a4b-it:free';
const BACKUP = 'nvidia/nemotron-3.5-super-vl:free';
const message = { role: 'user', content: 'Reply OK.' };
const payload = { model: MODEL, messages: [message] };
const request = (body) => ({ method: 'POST', body: JSON.stringify(body) });

test('forwards a free text completion and refuses paid ids, fallback routing, and add-ons before fetch', async () => {
  const calls = [];
  const transport = async (url, init) => {
    calls.push({ url, init });
    return Response.json({});
  };
  for (const mutation of [
    { model: 'google/gemma-4-26b-a4b-it' },
    { model: 'openrouter/free' },
    { model: MODEL + ':online' },
    { model: 'google/gemma-4-26b-a4b-it:online:free' },
    { models: [MODEL, 'google/gemma-4-26b-a4b-it'] },
    { plugins: [{ id: 'web' }] },
    { web_search_options: {} },
    { tools: [{ type: 'openrouter:web_search' }] },
    { provider: { extra_body: { plugins: [{ id: 'web' }] } } },
    { messages: [{ ...message, content: [{ type: 'file', file: {} }] }] },
  ]) {
    await assert.rejects(fetchLlm(CHAT, request({ ...payload, ...mutation }), transport), /OpenRouter policy/);
  }
  await assert.rejects(fetchLlm('https://openrouter.ai/api/v1/embeddings', request(payload), transport), /OpenRouter policy/);
  await assert.rejects(fetchLlm(CHAT + '?model=paid', request(payload), transport), /OpenRouter policy/);
  await assert.rejects(fetchLlm(CHAT.replace('openrouter.ai', 'www.openrouter.ai'), request(payload), transport), /OpenRouter policy/);
  assert.equal(calls.length, 0);

  const response = await fetchLlm(CHAT, request({ ...payload, stream: true }), transport);
  assert.equal(response.status, 200);
  assert.equal(calls[0].init.redirect, 'error');
  assert.equal(calls.length, 1);
});

test('shares minute and rolling daily attempts and cooldowns across database connections', (t) => {
  const directory = mkdtempSync(join(tmpdir(), 'wm-openrouter-quota-'));
  const filename = join(directory, 'quota.sqlite');
  const minute = 60_000;
  const day = 24 * 60 * minute;
  const initial = 2 * day;
  let now = initial;
  const first = openOpenRouterQuota(filename, () => now);
  const second = openOpenRouterQuota(filename, () => now);
  t.after(() => {
    second.close();
    first.close();
    rmSync(directory, { recursive: true, force: true });
  });

  for (let i = 0; i < 950; i++) {
    const quota = i % 2 ? second : first;
    assert.equal(quota.reserve(i % 2 ? MODEL : BACKUP, i < 600 ? 'news-events' : 'forecasts'), null);
    if (i % 20 === 19) {
      assert.deepEqual(second.reserve(BACKUP), { reason: 'minute-cap', waitMs: minute });
      now += minute;
    }
    if (i === 599) assert.equal(second.reserve(BACKUP, 'news-events')?.reason, 'news-daily-cap');
  }
  assert.equal(first.reserve(BACKUP)?.reason, 'daily-cap');
  now = initial + day - 1;
  assert.deepEqual(second.reserve(MODEL), { reason: 'daily-cap', waitMs: 1 });
  now++;
  assert.equal(second.reserve(MODEL), null);

  first.coolDown(30_000, MODEL);
  assert.equal(second.reserve(MODEL)?.reason, 'model-cooldown');
  assert.equal(second.reserve(BACKUP), null);
  first.coolDown(55_000);
  assert.deepEqual(second.reserve(BACKUP), { reason: 'cooldown', waitMs: 55_000 });
  now += 55_000;
  assert.equal(second.reserve(MODEL), null);
});
