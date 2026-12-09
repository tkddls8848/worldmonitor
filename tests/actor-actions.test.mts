import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { findCountries, leadingCountry } from '../scripts/_country-names-i18n.mjs';
import {
  chineseListings, japaneseDutyOrigins, japaneseRegimeStates, parseCsv, parseJpMofRss, parseOpenSanctionsList,
  parseRestrictiveMeasures, parseUkTra,
} from '../scripts/_actor-actions.mjs';
import { LISTS, buildGlobalPolicy, parseTradeDefence, summarizeList } from '../scripts/_global-policy.mjs';
import { buildImpactLinks } from '../scripts/seed-impact-links.mjs';

// Trimmed excerpts of the live sources captured 2026-12-09.
const fixture = (name: string) => readFileSync(new URL(`./fixtures/global-policy/${name}`, import.meta.url), 'utf8');
const json = (name: string) => JSON.parse(fixture(name));
const now = Date.parse('2026-12-09T04:00:00Z');
const DAY = 86_400_000;

test('country names resolve in the language of the notice, longest name first', () => {
  assert.deepEqual(findCountries('from India, Taiwan, Turkey and Vietnam.', 'en'), ['IN', 'TW', 'TR', 'VN']);
  assert.deepEqual(findCountries('imports from South Korea and North Korea', 'en'), ['KR', 'KP']);
  assert.deepEqual(findCountries('Russia’s actions destabilising the situation in Ukraine', 'en'), ['RU', 'UA']);
  assert.deepEqual(findCountries('Indonesia and India', 'en'), ['ID', 'IN']);
  assert.deepEqual(findCountries('商务部决定对原产于日本、韩国和美国的进口产品', 'zh'), ['JP', 'KR', 'US']);
  assert.deepEqual(findCountries('меры против Китайская Народная Республика и США', 'ru'), ['CN', 'US'], 'Russian names are matched in the nominative only');
  assert.deepEqual(findCountries('インドネシアとインド', 'ja'), ['ID', 'IN']);
  assert.deepEqual(leadingCountry('中華人民共和国産溶融亜鉛めっき', 'ja'), { code: 'CN', length: 7 });
  assert.equal(leadingCountry('溶融亜鉛めっき鋼帯', 'ja'), null);
  // A name inside a longer word is not a country.
  assert.deepEqual(findCountries('Chinatown Indiana', 'en'), []);
});

test('Japanese duty headings name their origins before 産 and nowhere else', () => {
  assert.deepEqual(japaneseDutyOrigins('大韓民国産及び中華人民共和国産溶融亜鉛めっき鋼帯及び鋼板に対する不当廉売関税の課税を決定しました'), ['KR', 'CN']);
  assert.deepEqual(japaneseDutyOrigins('大韓民国産並びに台湾、澎湖諸島、金門及び馬祖から成る独立の関税地域産ビスフェノールＡに対する不当廉売関税'), ['KR', 'TW']);
  // The product word タイヤ must not read as タイ (Thailand).
  assert.deepEqual(japaneseDutyOrigins('中華人民共和国産タイヤに対する不当廉売関税の課税を決定しました'), ['CN']);
  assert.deepEqual(japaneseDutyOrigins('タイ王国産及びマレーシア産鋼管に対する不当廉売関税'), ['TH', 'MY']);
});

test('Japan MOF duty decisions become dated measures against the named origins', () => {
  const items = parseJpMofRss(fixture('jp-mof-news.rss'), now);
  assert.deepEqual(items.map((item: any) => [item.id, item.stage, item.targets]), [
    ['ka20261127-3', 'extended', ['KR', 'CN']], ['ka20261127-2', 'imposed', ['KR', 'TW']], ['ka20261127-1', 'imposed', ['KR', 'CN']],
  ]);
  const [first] = items;
  assert.equal(first.at, Date.parse('2026-11-27T15:02:00+09:00'), 'the feed dates are Japan time');
  assert.match(first.title, /^大韓民国産.*不当廉売関税の課税期間の延長を決定しました$/, 'the Japanese title stays as evidence');
  assert.ok(first.url.startsWith('https://www.mof.go.jp/'));
  assert.ok(!items.some((item: any) => /外為法|議事録/.test(item.title)), 'council minutes and FEFTA guidance are not measures');
  // A termination or an item after "now" is not an action.
  assert.deepEqual(parseJpMofRss(fixture('jp-mof-news.rss'), Date.parse('2026-11-01T00:00:00Z')), []);
});

test('UK Trade Remedies Authority stories become measures against the origins they name', () => {
  const items = parseUkTra(json('uk-tra-search.json'), now);
  const byId = Object.fromEntries(items.map((item: any) => [item.id, item]));
  assert.deepEqual(byId['tra-to-investigate-imported-coated-steel-products'].targets, ['IN', 'TW', 'TR', 'VN']);
  assert.equal(byId['tra-to-investigate-imported-coated-steel-products'].stage, 'initiation');
  assert.equal(byId['new-measure-imposed-on-hot-rolled-steel-plate-from-south-korea'].stage, 'imposed');
  assert.deepEqual(byId['new-measure-imposed-on-hot-rolled-steel-plate-from-south-korea'].targets, ['KR']);
  assert.equal(byId['tra-proposes-new-anti-dumping-measure-on-boom-lifts-from-china'].stage, 'proposed');
  assert.ok(items.every((item: any) => item.actor === 'GB' && item.url.startsWith('https://www.gov.uk/government/news/')));
  assert.ok(!items.some((item: any) => /minutes|Import Trends/i.test(item.title)), 'board minutes and research are not measures');
});

test('EU Council acts name the regime state; protected states and thematic regimes name none', () => {
  const items = parseRestrictiveMeasures(json('cellar-restrictive.json').results.bindings, now);
  const byCelex = Object.fromEntries(items.map((item: any) => [item.celex, item]));
  assert.deepEqual(byCelex['32026R2632'].targets, ['RU'], 'Regulation 833/2014 targets Russia, not the state it protects');
  assert.deepEqual(byCelex['32026D2621'].targets, ['TR']);
  assert.ok(!items.some((item: any) => /human rights|terrorism|territorial integrity/i.test(item.title)));
  assert.ok(!items.some((item: any) => /R\(01\)$/.test(item.celex)), 'corrigenda are not acts');
  assert.equal(byCelex['32026R2632'].url, 'https://eur-lex.europa.eu/legal-content/EN/TXT/?uri=CELEX:32026R2632');
});

test('EU initiation notices open a proceeding against each named origin', () => {
  const items = parseTradeDefence(json('cellar-initiation.json').results.bindings, now);
  const byCelex = Object.fromEntries(items.map((item: any) => [item.celex, item]));
  assert.deepEqual(byCelex['52026XC06396'].targets, ['CN']);
  assert.equal(byCelex['52026XC06396'].stage, 'initiation');
  assert.deepEqual(byCelex['52026XC06281'].targets, ['CN', 'TR']);
  assert.ok(!items.some((item: any) => /safeguard/i.test(item.title)), 'a safeguard names no origin');
  assert.ok(!items.some((item: any) => /^Notice amending/i.test(item.title)));
});

test('Japanese asset-freeze entries take the regime state from the Japanese programme text', () => {
  assert.deepEqual(japaneseRegimeStates('資産凍結等の措置の対象となるロシア連邦の団体及び個人'), ['RU']);
  assert.deepEqual(japaneseRegimeStates('ロシア連邦及びベラルーシ共和国の団体'), ['RU', 'BY']);
  assert.deepEqual(japaneseRegimeStates('ウクライナ東部の不安定化に関与するロシア連邦の者'), ['RU'], 'the protected state is dropped');
  assert.deepEqual(japaneseRegimeStates('ロシア連邦及びベラルーシ共和国以外の国の団体を指定する件'), [], 'countries other than those named');
  const mof = parseOpenSanctionsList('JP', fixture('os-jp-mof-sanctions.csv'));
  const byTime = (entry: any) => [new Date(entry.listedAt).toISOString().slice(0, 10), entry.state, entry.countries];
  assert.deepEqual(mof.entries.map(byTime), [
    ['2026-11-04', null, ['AF']], ['2026-11-04', null, ['AF']], ['2023-04-20', 'RU', []], ['2023-05-26', 'RU', []],
  ]);
  const meti = parseOpenSanctionsList('JE', fixture('os-jp-meti-ru.csv'));
  assert.deepEqual(meti.entries.map((entry: any) => [entry.state, entry.excluded]), [[null, 'UA'], ['RU', null]]);
});

test('a first-seen day that holds a quarter of a list is a bulk load, not new designations', () => {
  const header = '"id","schema","name","aliases","birth_date","countries","addresses","identifiers","sanctions","phones","emails","program_ids","dataset","first_seen","last_seen","last_change"';
  const row = (id: string, seen: string) => `"${id}","Person","n","","","us","","","","","","","d","${seen}","2026-12-09T00:00:00","${seen}"`;
  const bulk = Array.from({ length: 130 }, (_, i) => row(`b${i}`, '2026-12-02T15:46:27')).concat([row('fresh', '2026-12-08T10:00:00')]);
  const parsed = parseOpenSanctionsList('RU', [header, ...bulk].join('\n'));
  assert.equal(parsed.entries.filter((entry: any) => entry.listedAt > 0).length, 1);
  assert.equal(parsed.entries.at(-1).listedAt, Date.parse('2026-12-08T10:00:00Z'));
  assert.equal(parseCsv(`${header}\n"a","b","line\nbreak, ""quoted"""`).length, 0, 'a short row is dropped');
});

test('China dates each listing itself and ignores suspension notes', () => {
  assert.deepEqual(chineseListings('AFSL - 2023-09-15;List of Export Controls - 2026-02-24').map(({ name }: any) => name),
    ['Anti-Foreign Sanctions Law countermeasure', 'Export control list']);
  assert.deepEqual(chineseListings('List of Export Controls - 停止上述相关措施 - 2025-11-10 - 2026-11-10'), []);
  const parsed = parseOpenSanctionsList('CN', fixture('os-cn-sanctions.csv'));
  const dutch = parsed.entries.find((entry: any) => entry.countries.includes('NL'));
  assert.deepEqual([dutch.regime, new Date(dutch.listedAt).toISOString().slice(0, 10)], ['Export control list', '2026-07-24']);
  const china = summarizeList({ list: 'CN', ...parsed }, Date.parse('2026-08-01T00:00:00Z'), { windowDays: 45 });
  assert.deepEqual(china.actions.map((action: any) => [action.actor, action.regime, action.targets]), [['CN', 'Export control list', { NL: 1 }]]);
});

test('impact links name China, Japan, Russia, the UK and the EU as actors with original-language evidence', () => {
  const tradeDefence = { items: parseTradeDefence(json('cellar-initiation.json').results.bindings, now) };
  const restrictive = { items: parseRestrictiveMeasures(json('cellar-restrictive.json').results.bindings, now) };
  const tradeActions = {
    GB: { items: parseUkTra(json('uk-tra-search.json'), now) }, JP: { items: parseJpMofRss(fixture('jp-mof-news.rss'), now) },
  };
  // China's Dutch export-control listing of 2026-07-24 is inside the window on 2026-08-10.
  const chinaNow = Date.parse('2026-08-10T00:00:00Z');
  const lists = Object.fromEntries((['JP', 'JE', 'CN', 'RU'] as const).map((key) => [key, {
    list: key, ...parseOpenSanctionsList(key, fixture({ JP: 'os-jp-mof-sanctions.csv', JE: 'os-jp-meti-ru.csv', CN: 'os-cn-sanctions.csv', RU: 'os-ru-mfa-sanctions.csv' }[key])),
  }]));
  const chinaPolicy = buildGlobalPolicy({ lists, tradeDefence: { items: [] }, previous: null, now: chinaNow });
  const china = buildImpactLinks({ globalPolicy: chinaPolicy }, chinaNow).links;
  assert.ok(china.some((link: any) => link.id === 'sanctions:CN:NL'), 'China listed a Dutch entity on 2026-07-24');
  assert.equal(china.find((link: any) => link.id === 'sanctions:CN:NL').evidence[0].source, LISTS.CN.source);

  const policy = buildGlobalPolicy({
    lists: { JP: { list: 'JP', ...parseOpenSanctionsList('JP', fixture('os-jp-mof-sanctions.csv')) } },
    tradeDefence, restrictive, tradeActions, previous: null, now,
  });
  const { links } = buildImpactLinks({ globalPolicy: policy }, now);
  const byId = Object.fromEntries(links.map((link: any) => [link.id, link]));
  assert.ok(byId['tariffs:JP:CN'] && byId['tariffs:JP:KR'] && byId['tariffs:JP:TW'], 'Japan MOF duty decisions of 2026-11-27');
  assert.match(byId['tariffs:JP:CN'].evidence[0].title, /^大韓民国産.*不当廉売関税/);
  assert.ok(byId['tariffs:GB:CN'] && byId['tariffs:GB:VN'], 'UK Trade Remedies Authority');
  assert.ok(byId['tariffs:EU:CN'], 'EU initiation notices');
  assert.ok(byId['sanctions:EU:RU'] && byId['sanctions:EU:TR'], 'Council restrictive-measures acts');
  assert.equal(byId['sanctions:EU:RU'].evidence[0].source, 'EU Official Journal (EUR-Lex)');
  // Listed 35 days earlier: stock, not evidence.
  assert.ok(!byId['sanctions:JP:AF']);
  assert.ok(links.every((link: any) => link.actor !== 'US'));
  for (const link of links) assert.ok(link.evidence.every((item: any) => /^https:\/\//.test(item.url) && item.publishedAt <= now));
  // The measure ages out after 30 days.
  assert.ok(!buildImpactLinks({ globalPolicy: policy }, now + 40 * DAY).links.some((link: any) => link.actor === 'JP'));
});

test('a source that fails keeps its measures as retained, then drops them', () => {
  const items = parseUkTra(json('uk-tra-search.json'), now);
  const first = buildGlobalPolicy({ lists: {}, tradeActions: { GB: { items } }, previous: null, now });
  const retained = buildGlobalPolicy({ lists: {}, tradeActions: { GB: { error: new Error('HTTP 503') } }, previous: first, now: now + DAY });
  assert.equal(retained.tradeActions.GB.status, 'retained');
  assert.equal(retained.tradeActions.GB.items.length, items.length);
  assert.equal(retained.tradeActions.JP.status, 'unavailable');
  const expired = buildGlobalPolicy({ lists: {}, tradeActions: { GB: { error: new Error('HTTP 503') } }, previous: first, now: now + 46 * DAY });
  assert.equal(expired.tradeActions.GB.status, 'unavailable');
});
