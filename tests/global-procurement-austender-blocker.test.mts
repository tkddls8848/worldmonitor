import test from 'node:test';
import assert from 'node:assert/strict';

// Any AusTender identifier, host, or notice-path reference in CODE (the blocker
// comment legitimately cites the feed URLs, so comments are stripped first)
// means a scraper or adapter is being reintroduced without going through the
// documented unblock path.
const SCRAPER_PATTERN = /austender|tenders\.gov\.au|atm\/(show|searchdescription|docshow)/i;

test('the guard pattern catches casing and naming evasions', () => {
  // A negative assertion fails open if its pattern can be sidestepped, so pin
  // the pattern's reach explicitly — a green guard must not be able to coexist
  // with a renamed or relocated scraper.
  for (const evasion of [
    'function scrapeAusTender() {}',
    "fetch('https://www.TENDERS.gov.au/Atm/Show/abc')",
    'const url = `${base}/ATM/SHOW/${id}`',
    'AUSTENDER_FEED_URL',
  ]) {
    assert.match(evasion, SCRAPER_PATTERN, `guard pattern must catch: ${evasion}`);
  }
});
