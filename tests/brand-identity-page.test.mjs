// Published-document check by design (#8690, section 2): this suite pins
// the Organization JSON-LD identity data in index.html.
// Runtime application tests do not check the document bytes crawlers read.
//
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

function organizationBlocks(html) {
  return [...html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)]
    .map((match) => JSON.parse(match[1]))
    .filter((block) => block['@type'] === 'Organization');
}

describe('Organization JSON-LD NAP alignment', () => {
  it('keeps index.html linked to the canonical Organization without redeclaring it', () => {
    const orgs = organizationBlocks(read('index.html'));
    assert.equal(orgs.length, 0, 'the dashboard must not redeclare Organization');
    const html = read('index.html');
    assert.match(html, /"publisher": \{\s*"@id": "https:\/\/www\.worldmonitor\.app\/#organization"\s*\}/);
  });
});
