import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  advisoryBootstrapTransform,
  advisoryPublishTransform,
  buildRegisterLevels,
  cdcNoticeCountries,
  fetchAll,
  fetchUkRegister,
  MIN_UK_DESTINATIONS,
  ukCountryCode,
  ukLevel,
} from '../scripts/seed-security-advisories.mjs';
import { normalizeAdvisoryRegisterLevels } from '../shared/intelligence-snapshots.js';

const NOW = Date.parse('2026-11-07T10:00:00Z');
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

// Real ISO 3166-1 alpha-2 codes, so the page's Intl names are real names.
const CODES = [...new Set(Object.values(JSON.parse(readFileSync(new URL('../shared/un-to-iso2.json', import.meta.url), 'utf8')) as Record<string, string>))]
  .filter((code) => /^[A-Z]{2}$/.test(code))
  .sort();

type Row = { title: string; link: string; pubDate: string; source: string; sourceCountry: string; level: string; country: string };

function register(source: 'US' | 'AU', levelFor: (code: string, i: number) => string, count = CODES.length): Row[] {
  return CODES.slice(0, count).map((code, i) => ({
    title: `${code} advisory`,
    link: `https://${source === 'US' ? 'travel.state.gov' : 'www.smartraveller.gov.au'}/${code.toLowerCase()}`,
    pubDate: new Date(NOW - (i + 1) * 5 * DAY).toISOString(),
    source: source === 'US' ? 'US State Dept' : 'Australia DFAT Smartraveller',
    sourceCountry: source,
    level: levelFor(code, i),
    country: code,
  }));
}

describe('travel advisory register levels in the seed', () => {
  const US = { name: 'US State Dept', sourceCountry: 'US', levelParser: 'us' };
  const AU = { name: 'Australia DFAT Smartraveller', sourceCountry: 'AU', levelParser: 'au' };
  const EMBASSY = { name: 'US Embassy Mexico', sourceCountry: 'US', targetCountry: 'MX' };

  it('keeps each register’s own level, skips bulletins and undated levels, and prefers the latest entry', () => {
    const item = (country: string, level: string, updated: string, link = `https://example.gov/${country}`) =>
      ({ title: `${country} advisory`, country, level, link, _registerUpdatedAt: updated });
    const levels = buildRegisterLevels([US, AU, EMBASSY], [
      [item('MX', 'caution', '2026-11-01T00:00:00.000Z'), item('MX', 'reconsider', '2026-10-01T00:00:00.000Z'), item('JP', 'info', '')],
      [item('MX', 'reconsider', '')],
      [item('MX', 'do-not-travel', '2026-11-05T00:00:00.000Z')],
    ]);
    assert.deepEqual(levels, [
      { title: 'MX advisory', link: 'https://example.gov/MX', pubDate: '', source: 'Australia DFAT Smartraveller', sourceCountry: 'AU', level: 'reconsider', country: 'MX' },
      { title: 'MX advisory', link: 'https://example.gov/MX', pubDate: '2026-11-01T00:00:00.000Z', source: 'US State Dept', sourceCountry: 'US', level: 'caution', country: 'MX' },
    ], 'the embassy bulletin is not a register, and the newer US entry wins');
  });

  it('publishes the register levels on the canonical key only, and stores no register date on the news list', async () => {
    const rss = `<?xml version="1.0"?><rss><channel>
      <item><title>Mexico - Level 2: Exercise Increased Caution</title><link>https://travel.state.gov/mexico.html</link><pubDate>Sat, 01 Nov 2026 12:00:00 GMT</pubDate></item>
      <item><title>Japan - Level 1: Exercise Normal Precautions</title><link>https://travel.state.gov/japan.html</link><pubDate>not a date</pubDate></item>
    </channel></rss>`;
    const report = await fetchAll({
      feeds: [{ ...US, url: 'https://travel.state.gov/_res/rss/TAsTWs.xml', sourceCategory: 'travel-advisory' }],
      doFetch: async () => ({ ok: true, status: 200, text: async () => rss }) as never,
    });
    assert.deepEqual(report.registerLevels, [
      { title: 'Japan - Level 1: Exercise Normal Precautions', link: 'https://travel.state.gov/japan.html', pubDate: '', source: 'US State Dept', sourceCountry: 'US', level: 'normal', country: 'JP' },
      { title: 'Mexico - Level 2: Exercise Increased Caution', link: 'https://travel.state.gov/mexico.html', pubDate: '2026-11-01T12:00:00.000Z', source: 'US State Dept', sourceCountry: 'US', level: 'caution', country: 'MX' },
    ], 'an unparseable feed date is left empty, not stamped with the fetch time');
    for (const advisory of report.advisories) assert.ok(!('_registerUpdatedAt' in advisory));
    assert.ok('registerLevels' in advisoryPublishTransform(report));
    const bootstrap = advisoryBootstrapTransform(report);
    assert.ok(!('registerLevels' in bootstrap), 'the dashboard bootstrap stays the size it was');
    assert.deepEqual(bootstrap.byCountry, report.byCountry);
    assert.ok(!('_sourceHealth' in bootstrap));
  });
});

describe('the UK and CDC registers in the seed', () => {
  it('turns the FCDO alert_status into one level, strongest warning first, and refuses an unknown one', () => {
    assert.equal(ukLevel([]), 'none');
    assert.equal(ukLevel(['avoid_all_but_essential_travel_to_parts', 'avoid_all_travel_to_parts']), 'all-parts+essential-parts');
    assert.equal(ukLevel(['avoid_all_travel_to_whole_country']), 'all-whole');
    assert.equal(ukLevel(['avoid_travel_to_moon']), null, 'a new FCDO value is a format change, not "no warning"');
    assert.equal(ukLevel(['constructor']), null, 'an inherited object member is not a known FCDO value');
  });

  it('codes FCDO destination names exactly, so South Georgia is not Georgia', () => {
    assert.equal(ukCountryCode('South Georgia and the South Sandwich Islands'), 'GS');
    assert.equal(ukCountryCode('Georgia'), 'GE');
    assert.equal(ukCountryCode('Myanmar (Burma)'), 'MM');
    assert.equal(ukCountryCode("Côte d'Ivoire"), 'CI');
    assert.equal(ukCountryCode('The Gambia'), 'GM');
    assert.equal(ukCountryCode('St Maarten'), '', 'a territory with no registry code is skipped, not folded into a country');
    assert.equal(ukCountryCode('Constructor'), '', 'an inherited object member is not a country code');
    assert.deepEqual(cdcNoticeCountries('Level 1 - Measles in Constructor, Ghana and toString').countries, ['GH']);
  });

  it('ties a CDC notice to every country it names, including a region of one, and to none for a global notice', () => {
    assert.deepEqual(cdcNoticeCountries('Level 2 - Yellow Fever in Burkina Faso, Côte d’Ivoire, and Ghana'), { level: 'cdc-2', countries: ['BF', 'CI', 'GH'] });
    assert.deepEqual(cdcNoticeCountries('Level 4 - Ebola Bundibugyo Virus Disease in Ituri and Nord-Kivu Provinces of the Democratic Republic of the Congo'), { level: 'cdc-4', countries: ['CD'] });
    assert.deepEqual(cdcNoticeCountries('Level 2 - Ebola Bundibugyo Virus Disease in the Democratic Republic of the Congo and Uganda'), { level: 'cdc-2', countries: ['CD', 'UG'] });
    assert.deepEqual(cdcNoticeCountries('Level 2 - Yellow Fever in Trinidad and Tobago').countries, ['TT'], 'a name with "and" in it is one country');
    assert.deepEqual(cdcNoticeCountries('Level 1 - Measles in Bosnia and Herzegovina, Serbia, and Antigua and Barbuda').countries, ['BA', 'RS', 'AG']);
    assert.deepEqual(cdcNoticeCountries('Level 2 - Dengue in Saint Vincent and the Grenadines and Barbados').countries, ['VC', 'BB']);
    assert.deepEqual(cdcNoticeCountries('Level 1 - Global Dengue').countries, []);
    assert.deepEqual(cdcNoticeCountries('Level 1 - Diphtheria in Sub-Saharan Africa').countries, []);
  });

  const index = (count: number) => ({ links: { children: Array.from({ length: count }, (_, i) => ({ base_path: `/foreign-travel-advice/d${i}` })) } });
  const NAMES = ['France', 'Russia', 'Germany', 'Japan', 'Kenya'];
  function govUk({ failAt = -1, alerts = (i: number) => (i === 1 ? ['avoid_all_travel_to_whole_country'] : []) } = {}) {
    const calls: string[] = [];
    const doFetch = async (url: string) => {
      calls.push(url);
      const json = (body: unknown) => ({ ok: true, status: 200, text: async () => JSON.stringify(body) });
      if (url.endsWith('/api/content/foreign-travel-advice')) return json(index(MIN_UK_DESTINATIONS));
      const i = Number(url.match(/\/d(\d+)$/)?.[1]);
      if (i === failAt) return { ok: false, status: 503, text: async () => '' };
      return json({ public_updated_at: '2026-10-27T16:06:13+00:00', details: { country: { name: NAMES[i % NAMES.length] }, alert_status: alerts(i) } });
    };
    return { calls, doFetch };
  }

  it('reads every FCDO destination page into a UK register row', async () => {
    const { calls, doFetch } = govUk();
    const rows = await fetchUkRegister(doFetch as never);
    assert.equal(calls.length, MIN_UK_DESTINATIONS + 1, 'the index and one page per destination');
    assert.deepEqual(rows.map((row) => row.country), ['DE', 'FR', 'JP', 'KE', 'RU'], 'one row per country');
    assert.deepEqual(rows.find((row) => row.country === 'RU'), {
      title: 'Russia', link: 'https://www.gov.uk/foreign-travel-advice/d1', pubDate: '2026-10-27T16:06:13.000Z', source: 'UK FCDO', sourceCountry: 'UK', level: 'all-whole', country: 'RU',
    });
    assert.deepEqual(normalizeAdvisoryRegisterLevels({ registerLevels: rows }), rows, 'the RPC keeps every UK row');
  });

  it('publishes no UK register when one destination fails twice, and says the UK register is missing', async () => {
    const { doFetch } = govUk({ failAt: 7 });
    assert.deepEqual(await fetchUkRegister(doFetch as never), [], 'a missing page would read as "no UK advice"');
    const report = await fetchAll({ feeds: [{ name: 'UK FCDO', sourceCountry: 'UK', sourceCategory: 'travel-advisory', url: 'https://www.gov.uk/foreign-travel-advice.atom', register: 'uk' }], doFetch: doFetch as never });
    assert.ok(!report.registerLevels.some((row: Row) => row.sourceCountry === 'UK'));
    assert.deepEqual(report._sourceHealth.missingRegisters, ['UK']);
  });

  it('gives up on a slow UK read at its deadline and still publishes the other registers', async () => {
    const STATE = { name: 'US State Dept', sourceCountry: 'US', sourceCategory: 'travel-advisory', url: 'https://travel.state.gov/_res/rss/TAsTWs.xml', levelParser: 'us' };
    const rss = `<?xml version="1.0"?><rss><channel><item><title>Mexico - Level 2: Exercise Increased Caution</title><link>https://travel.state.gov/mexico.html</link><pubDate>Sat, 01 Nov 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
    const { calls, doFetch: govUkFetch } = govUk();
    const slow = (async (url: string) => {
      if (url.includes('TAsTWs')) return { ok: true, status: 200, text: async () => rss };
      await new Promise((resolve) => setTimeout(resolve, 20));
      return govUkFetch(url);
    }) as never;
    const started = Date.now();
    const report = await fetchAll({
      feeds: [STATE, { name: 'UK FCDO', sourceCountry: 'UK', sourceCategory: 'travel-advisory', url: 'https://www.gov.uk/foreign-travel-advice.atom', register: 'uk' }],
      doFetch: slow,
      fetchDeadlineAtMs: Date.now() + 30_000 + 300,
    });
    assert.ok(Date.now() - started < 2_000, 'the UK read stopped at its deadline, 30 s before the seed’s');
    assert.ok(calls.length < MIN_UK_DESTINATIONS, `stopped fetching pages (${calls.length} requests)`);
    assert.deepEqual(report.registerLevels.map((row: Row) => row.country), ['MX']);
    assert.deepEqual(report._sourceHealth.missingRegisters, ['UK']);
  });

  it('keeps the UK and CDC rows out of the level index the risk scores read', async () => {
    const cdcRss = `<?xml version="1.0"?><rss><channel><item><title>Level 2 - Yellow Fever in Ghana</title><link>https://wwwnc.cdc.gov/travel/notices/level2/yellow-fever-ghana</link><pubDate>Thu, 16 Oct 2026 12:00:00 GMT</pubDate></item></channel></rss>`;
    const { doFetch: govUkFetch } = govUk();
    const report = await fetchAll({
      feeds: [
        { name: 'UK FCDO', sourceCountry: 'UK', sourceCategory: 'travel-advisory', url: 'https://www.gov.uk/foreign-travel-advice.atom', register: 'uk' },
        { name: 'CDC Travel Notices', sourceCountry: 'US', sourceCategory: 'health', url: 'https://wwwnc.cdc.gov/travel/rss/notices.xml', register: 'cdc' },
      ],
      doFetch: (async (url: string) => (url.includes('notices.xml') ? { ok: true, status: 200, text: async () => cdcRss } : govUkFetch(url))) as never,
    });
    assert.deepEqual(report.byCountry, {});
    assert.deepEqual(report.registerLevels.find((row: Row) => row.source === 'CDC Travel Notices'), {
      title: 'Level 2 - Yellow Fever in Ghana', link: 'https://wwwnc.cdc.gov/travel/notices/level2/yellow-fever-ghana', pubDate: '2026-10-16T12:00:00.000Z', source: 'CDC Travel Notices', sourceCountry: 'US', level: 'cdc-2', country: 'GH',
    });
    assert.ok(report.advisories.every((advisory: Record<string, unknown>) => !('_registerUpdatedAt' in advisory)));
  });
});
