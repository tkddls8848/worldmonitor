// Country-name dictionaries for the languages official trade and sanctions
// notices are written in (en, ja, zh, ru, ko). Names come from the CLDR data
// shipped in Node's ICU (Intl.DisplayNames); the small alias tables add the
// official long forms CLDR does not use ("中華人民共和国", "People's Republic").
// Nothing here guesses: a name either resolves to one ISO-3166 alpha-2 code or
// it does not match.

import iso3ToIso2 from '../shared/iso3-to-iso2.json' with { type: 'json' };

const CODES = [...new Set(Object.values(iso3ToIso2))].filter((code) => /^[A-Z]{2}$/.test(code)).sort();

const ALIASES = {
  en: {
    Turkey: 'TR', Türkiye: 'TR', Czechia: 'CZ', Vietnam: 'VN', Russia: 'RU', Iran: 'IR', Syria: 'SY', Taiwan: 'TW',
    'South Korea': 'KR', 'Republic of Korea': 'KR', 'North Korea': 'KP', 'Hong Kong': 'HK', Macau: 'MO',
    Chinese: 'CN', US: 'US', USA: 'US', 'U.S.': 'US', 'United States': 'US', UK: 'GB', Britain: 'GB',
    "People's Republic of China": 'CN', 'People’s Republic of China': 'CN', Burma: 'MM',
  },
  ja: {
    中華人民共和国: 'CN', 大韓民国: 'KR', 朝鮮民主主義人民共和国: 'KP', 台湾: 'TW', ロシア連邦: 'RU', アメリカ合衆国: 'US',
    米国: 'US', ベトナム社会主義共和国: 'VN', タイ王国: 'TH', インドネシア共和国: 'ID', ベラルーシ共和国: 'BY',
    'シリア・アラブ共和国': 'SY', 'イラン・イスラム共和国': 'IR', ミャンマー連邦共和国: 'MM', インド共和国: 'IN',
    トルコ共和国: 'TR', 'フィリピン共和国': 'PH', マレーシア連邦: 'MY', 'パキスタン・イスラム共和国': 'PK',
    '台湾、澎湖諸島、金門及び馬祖から成る独立の関税地域': 'TW',
  },
  zh: {
    中华人民共和国: 'CN', 大韩民国: 'KR', 朝鲜民主主义人民共和国: 'KP', 俄罗斯联邦: 'RU', 美利坚合众国: 'US', 美国: 'US',
    欧盟: 'EU', 中国台湾: 'TW', 日本国: 'JP', 越南社会主义共和国: 'VN', 印度共和国: 'IN', 土耳其共和国: 'TR',
    伊朗伊斯兰共和国: 'IR', 白俄罗斯共和国: 'BY',
  },
  ru: {
    'Российская Федерация': 'RU', Россия: 'RU', США: 'US', 'Соединенные Штаты Америки': 'US', 'Соединённые Штаты Америки': 'US',
    'Китайская Народная Республика': 'CN', Китай: 'CN', 'Республика Корея': 'KR', 'Южная Корея': 'KR',
    'Корейская Народно-Демократическая Республика': 'KP', КНДР: 'KP', 'Республика Беларусь': 'BY', Белоруссия: 'BY',
    'Исламская Республика Иран': 'IR', 'Турецкая Республика': 'TR', 'Украина': 'UA', Великобритания: 'GB',
    'Республика Индия': 'IN', Япония: 'JP', Тайвань: 'TW',
  },
  ko: { 미국: 'US', 중국: 'CN', 일본: 'JP', 러시아: 'RU', 한국: 'KR', 북한: 'KP', 대만: 'TW', 유럽연합: 'EU' },
};

const BLOCS = new Set(['EU']);
const maps = new Map();

function dictionary(lang) {
  if (maps.has(lang)) return maps.get(lang);
  const names = new Map();
  const display = new Intl.DisplayNames(lang, { type: 'region' });
  for (const code of CODES) {
    const name = display.of(code);
    if (name && name !== code) names.set(name, code);
  }
  for (const [name, code] of Object.entries(ALIASES[lang] ?? {})) names.set(name, code);
  // Longest first, so "South Korea" wins over "Korea" and "インドネシア" over "インド".
  const entries = [...names].sort((a, b) => b[0].length - a[0].length || a[0].localeCompare(b[0], 'en'));
  maps.set(lang, entries);
  return entries;
}

// Latin and Cyrillic names need word boundaries; CJK text has none.
const spaced = (lang) => lang === 'en' || lang === 'ru';
const letter = /[\p{L}\p{N}]/u;

/** Country at the start of `text` (longest name), or null. Used for "<country>産…" style headings. */
export function leadingCountry(text, lang) {
  const value = String(text ?? '');
  for (const [name, code] of dictionary(lang)) {
    if (!value.startsWith(name)) continue;
    if (spaced(lang) && letter.test(value[name.length] ?? '')) continue;
    return { code, length: name.length };
  }
  return null;
}

/** Distinct ISO-2 codes named anywhere in `text`, in order of first appearance. Matches never overlap. */
export function findCountries(text, lang, { blocs = false } = {}) {
  const value = String(text ?? '');
  const taken = new Array(value.length).fill(false);
  const hits = [];
  for (const [name, code] of dictionary(lang)) {
    if (BLOCS.has(code) && !blocs) continue;
    let from = 0;
    for (;;) {
      const at = value.indexOf(name, from);
      if (at < 0) break;
      from = at + 1;
      const end = at + name.length;
      if (taken.slice(at, end).some(Boolean)) continue;
      if (spaced(lang) && (letter.test(value[at - 1] ?? '') || letter.test(value[end] ?? ''))) continue;
      taken.fill(true, at, end);
      hits.push([at, code]);
    }
  }
  return [...new Set(hits.sort((a, b) => a[0] - b[0]).map(([, code]) => code))];
}
