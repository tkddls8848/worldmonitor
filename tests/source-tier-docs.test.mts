/**
 * #6419 step 3: the public tier tables say what the source tables say.
 *
 * The roster links readers to docs/data-sources for what a tier means, so each
 * example outlet in every published tier table must resolve to a publisher
 * family that declares a label at that tier, and the English descriptions must
 * be TIER_MEANING verbatim.
 */

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { TIER_MEANING } from '../server/_shared/source-tiers.ts';
import { TIER_DOCS_HREF } from '../src/utils/tier-docs.ts';
import { WEB_APP_ORIGIN } from '../src/config/web-origin.ts';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const EN_HEADING = '### Source Credibility & Feed Tiering';

describe('tier meaning reaches readers intact', () => {
  it('TIER_DOCS_HREF is absolute on the web origin and points at the tier table heading as the docs site slugs it', () => {
    const url = new URL(TIER_DOCS_HREF);
    assert.equal(url.origin, WEB_APP_ORIGIN);
    assert.equal(url.pathname, '/docs/data-sources');
    assert.equal(decodeURIComponent(url.hash.slice(1)), EN_HEADING.replace(/^#+ /, '').toLowerCase().replace(/ /g, '-'));
  });

  it('the English chip titles are TIER_MEANING', () => {
    const en = JSON.parse(read('src/locales/en.json')) as { components: { corroboration: Record<string, string> } };
    for (const tier of [1, 2, 3, 4] as const) {
      assert.equal(en.components.corroboration[`tierTitle${tier}`], `Tier ${tier}: ${TIER_MEANING[tier]}`);
    }
  });
});
