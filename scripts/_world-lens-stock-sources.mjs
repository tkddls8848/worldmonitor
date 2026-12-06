// Benchmark closes -> World Lens equity readings, one adapter per upstream.
//
// Every adapter ends in `readingFromBars`, so the 30-day rule (and the 7/30-day
// comparison baselines) is identical whatever the provider. The provider is part
// of the reading's period text ("KOSPI · Yahoo Finance · 2026-10-30 – 2026-11-30"),
// which is where the lens shows per-country provenance.
//
// Pure transforms only: the seeder injects network access.

import { shiftLensDate } from '../shared/world-lenses.ts';
import { parseMoexHistoryBars } from './_country-stock-index-moex.mjs';

export const YAHOO_LABEL = 'Yahoo Finance';
export const YAHOO_LEDGER_LABEL = 'Yahoo Finance daily ledger';
export const MOEX_LABEL = 'Moscow Exchange ISS';
export const TSETMC_LABEL = 'TSETMC';

/** Yahoo serves a full daily history for most indexes; fewer bars than this means it returns only the latest quote. */
export const MIN_NATIVE_BARS = 20;
/** Calendar days of own closes kept for the indexes whose Yahoo history is missing. */
export const LEDGER_DAYS = 100;

/** Tehran Securities Exchange Total Index (TEDPIX); the id is part of the public history URL. */
export const TSETMC_TEDPIX_ID = '32097828799138957';
export const TSETMC_HISTORY_URL = `https://cdn.tsetmc.com/api/Index/GetIndexB2History/${TSETMC_TEDPIX_ID}`;

/**
 * Lens-only benchmarks. Iran, Qatar, Kuwait and Vietnam are outside the public
 * country-index enum. Poland, Hungary and Egypt are in it but flagged unavailable
 * there (the panel needs two closes); the lens can still use these symbols because
 * Yahoo dates their latest quote, which feeds the daily ledger.
 */
export const LENS_ONLY_INDEXES = Object.freeze([
  Object.freeze({ code: 'IR', symbol: 'TEDPIX', name: 'TEDPIX', source: 'tsetmc' }),
  Object.freeze({ code: 'PL', symbol: 'WIG20.WA', name: 'WIG 20' }),
  Object.freeze({ code: 'HU', symbol: '^BUX.BD', name: 'BUX' }),
  Object.freeze({ code: 'EG', symbol: '^CASE30', name: 'EGX 30' }),
  Object.freeze({ code: 'QA', symbol: '^GNRI.QA', name: 'QE Index' }),
  Object.freeze({ code: 'KW', symbol: '^BKA.KW', name: 'Boursa Kuwait All-Share' }),
  Object.freeze({ code: 'VN', symbol: '^VNINDEX.VN', name: 'VN-Index' }),
]);

const dateFormatter = timeZone => new Intl.DateTimeFormat('sv-SE', { timeZone, dateStyle: 'short' });

function exchangeToday(timeZone, now) {
  try {
    const format = dateFormatter(timeZone);
    return { format, today: format.format(now) };
  } catch {
    return undefined;
  }
}

/**
 * 30-day local-currency price return from completed daily closes.
 * @param {Array<{ date: string, close: number }>} history ascending, exchange dates
 * @param {string} today exchange-local date; the bar for today may still be trading and is never used
 * @param {string} label provenance text placed before the date range
 */
export function readingFromBars(history, today, label) {
  const completed = history.filter(bar => bar.date < today);
  const at = date => {
    const bar = completed.findLast(item => item.date <= date);
    return bar?.date >= shiftLensDate(date, -5) ? bar : undefined;
  };
  const read = end => {
    if (!end) return undefined;
    const start = at(shiftLensDate(end.date, -30));
    return start && { start, value: Number((100 * (end.close / start.close - 1)).toFixed(4)) };
  };
  const end = at(shiftLensDate(today, -1));
  const current = read(end);
  if (!current) return undefined;
  const comparisons = {};
  for (const days of [7, 30]) {
    const previous = read(at(shiftLensDate(end.date, -days)));
    if (previous) comparisons[days] = previous.value;
  }
  return [current.value, Date.parse(end.date), `${label} · ${current.start.date} – ${end.date}`, {}, comparisons];
}

const validClose = close => Number.isFinite(close) && close > 0;

/**
 * Yahoo chart -> reading. Indexes with a normal history are read directly. Where
 * Yahoo returns only the latest quote (Tadawul, DFM, SET, PSEi, MERVAL, EGX 30 ...),
 * each daily run adds that quote's close to a small ledger and the 30-day return
 * starts once the ledger spans 30 days. `closes` is the updated ledger to persist,
 * and is undefined for indexes that need none.
 * @returns {{ reading?: ReturnType<typeof readingFromBars>, closes?: Record<string, number> }}
 */
export function yahooReading(chart, index, now, ledger = {}) {
  const row = chart?.chart?.result?.[0];
  if (row?.meta?.symbol !== index.symbol || !row.meta.exchangeTimezoneName) return {};
  const clock = exchangeToday(row.meta.exchangeTimezoneName, now);
  if (!clock) return {};
  const { format, today } = clock;
  const bars = new Map();
  const closes = row.indicators?.quote?.[0]?.close;
  if (Array.isArray(row.timestamp) && Array.isArray(closes)) {
    row.timestamp.forEach((time, i) => {
      // Yahoo daily bars can include a still-trading session. Use prior exchange dates.
      if (Number.isSafeInteger(time) && time > 0 && time * 1000 <= now && validClose(closes[i])) bars.set(format.format(time * 1000), closes[i]);
    });
  }
  if (bars.size >= MIN_NATIVE_BARS) {
    return { reading: readingFromBars([...bars].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date)), today, `${index.name} · ${YAHOO_LABEL}`) };
  }

  // Latest-quote-only market: keep our own closes.
  const quoteTime = row.meta.regularMarketTime;
  if (Number.isSafeInteger(quoteTime) && quoteTime > 0 && quoteTime * 1000 <= now && validClose(row.meta.regularMarketPrice)) {
    const date = format.format(quoteTime * 1000);
    const sessionEnd = row.meta.currentTradingPeriod?.regular?.end;
    // Today's quote is a final close only once the regular session has ended.
    if (date < today || (Number.isSafeInteger(sessionEnd) && sessionEnd * 1000 <= now)) bars.set(date, row.meta.regularMarketPrice);
  }
  const floor = shiftLensDate(today, -LEDGER_DAYS);
  const merged = new Map();
  for (const [date, close] of [...Object.entries(ledger), ...bars]) {
    if (/^\d{4}-\d{2}-\d{2}$/.test(date) && date >= floor && validClose(close)) merged.set(date, close);
  }
  const history = [...merged].map(([date, close]) => ({ date, close })).sort((a, b) => a.date.localeCompare(b.date));
  // A final close recorded today is excluded from today's reading but kept for tomorrow's.
  const ledgerCloses = Object.fromEntries(history.map(bar => [bar.date, bar.close]));
  const reading = readingFromBars(history, today, `${index.name} · ${YAHOO_LEDGER_LABEL}`);
  return { reading, closes: history.length ? ledgerCloses : undefined };
}

/** The pre-ledger behaviour: a reading from the chart alone. */
export function stockReading(chart, index, now) {
  return yahooReading(chart, index, now).reading;
}

export function moexReading(payload, index, now) {
  const clock = exchangeToday('Europe/Moscow', now);
  return clock && readingFromBars(parseMoexHistoryBars(payload), clock.today, `${index.name} · ${MOEX_LABEL}`);
}

/** TSETMC index history rows carry a Gregorian `dEven` (YYYYMMDD) and the day's close in `xNivInuClMresIbs`. */
export function parseTsetmcHistoryBars(payload) {
  if (!Array.isArray(payload?.indexB2)) return [];
  return payload.indexB2.flatMap(row => {
    const day = String(row?.dEven);
    return /^\d{8}$/.test(day) && validClose(row.xNivInuClMresIbs)
      ? [{ date: `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`, close: row.xNivInuClMresIbs }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
}

export function tsetmcReading(payload, index, now) {
  const clock = exchangeToday('Asia/Tehran', now);
  return clock && readingFromBars(parseTsetmcHistoryBars(payload), clock.today, `${index.name} · ${TSETMC_LABEL}`);
}
