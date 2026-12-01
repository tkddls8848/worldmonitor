import { isMainModule } from './lib/main-module.mjs';
import { loadEnvFile, runSeed, sleep } from './_seed-utils.mjs';
import { fetchYahooJson } from './_yahoo-fetch.mjs';
import { loadYahooCountryStockIndexes } from './_country-stock-index-registry.mjs';
import { markActivated } from './_world-overview-io.mjs';
import { WORLD_LENS_STOCKS_KEY, shiftLensDate } from '../shared/world-lenses.ts';

export function stockReading(chart, index, now) {
  const row = chart?.chart?.result?.[0];
  if (row?.meta?.symbol !== index.symbol || !row.meta.exchangeTimezoneName || !Array.isArray(row.timestamp)) return undefined;
  let format;
  try {
    format = new Intl.DateTimeFormat('sv-SE', { timeZone: row.meta.exchangeTimezoneName, dateStyle: 'short' });
  } catch {
    return undefined;
  }
  const today = format.format(now);
  const closes = row.indicators?.quote?.[0]?.close;
  if (!Array.isArray(closes)) return undefined;
  const history = row.timestamp.flatMap((time, i) => {
    const close = closes[i];
    if (!Number.isSafeInteger(time) || time <= 0 || time * 1000 > now || !Number.isFinite(close) || close <= 0) return [];
    const date = format.format(time * 1000);
    // Yahoo daily bars can include a still-trading session. Use prior exchange dates.
    return date < today ? [{ date, close }] : [];
  }).sort((a, b) => a.date.localeCompare(b.date));
  const at = date => {
    const bar = history.findLast(item => item.date <= date);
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
  return [current.value, Date.parse(end.date), `${index.name} · ${current.start.date} – ${end.date}`, {}, comparisons];
}

export async function fetchWorldLensStocks(now = Date.now(), fetchJson = fetchYahooJson) {
  const readings = {};
  for (const index of loadYahooCountryStockIndexes()) {
    await sleep(150);
    try {
      const chart = await fetchJson(
        `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(index.symbol)}?range=3mo&interval=1d`,
        { label: `${index.code} monthly lens`, maxRetries: 0, timeoutMs: 4_000 },
      );
      const reading = stockReading(chart, index, now);
      if (reading) readings[index.code] = reading;
    } catch (error) {
      console.warn(`  ${index.code} benchmark unavailable: ${error.message}`);
    }
  }
  return readings;
}

if (isMainModule(import.meta.url, process.argv[1])) {
  loadEnvFile(import.meta.url);
  await runSeed('world', 'lens-stocks', WORLD_LENS_STOCKS_KEY, () => fetchWorldLensStocks(), {
    ttlSeconds: 3 * 86_400,
    validateFn: rows => Object.keys(rows).length >= 15,
    declareRecords: rows => Object.keys(rows).length,
    maxStaleMin: 2 * 1440,
    sourceVersion: 'yahoo-country-index-daily-close',
    afterFreshness: () => markActivated('seed-activated:world:lens-stocks'),
  });
}
