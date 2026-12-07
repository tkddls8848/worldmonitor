import { isMainModule } from './lib/main-module.mjs';
import { loadEnvFile, runSeed } from './_seed-utils.mjs';
import { fetchCurrencyApiSnapshot } from './_currency-api.mjs';
import { markActivated } from './_world-overview-io.mjs';
import { WORLD_LENS_FX_KEY, shiftLensDate, utcDay } from '../shared/world-lenses.ts';
import currencies from './shared/world-lens-currencies.json' with { type: 'json' };

export function fxReadings(latest, history) {
  const start = shiftLensDate(latest.date, -30);
  const asOf = Date.parse(latest.date);
  const rate = (row, code) => code === 'usd' ? 1 : row?.usd?.[code];
  // Percentage change in the USD value of the currency: tables quote units per USD, so open / close.
  const valueChange = (end, code) => {
    const close = rate(end, code);
    const open = rate(history.get(shiftLensDate(end.date, -30)), code);
    if (!Number.isFinite(close) || !Number.isFinite(open) || close <= 0 || open <= 0) return undefined;
    return Number((100 * (open / close - 1)).toFixed(4)) + 0; // -0 reads as 0
  };
  if (!history.has(start)) return {};
  const readings = {};
  for (const [code, countries] of Object.entries(currencies)) {
    const value = valueChange(latest, code);
    if (value === undefined) continue;
    const comparisons = {};
    for (const days of [7, 30]) {
      const previous = history.get(shiftLensDate(latest.date, -days));
      const baseline = previous && history.has(shiftLensDate(previous.date, -30)) ? valueChange(previous, code) : undefined;
      if (baseline !== undefined) comparisons[days] = baseline;
    }
    for (const country of countries.split(' ')) {
      const currency = code.toUpperCase();
      readings[country] = [value, asOf, `${currency} · ${start} – ${latest.date}`, {}, comparisons, currency];
    }
  }
  return readings;
}

export async function fetchWorldLensFx(now = Date.now(), fetchSnapshot = fetchCurrencyApiSnapshot) {
  const load = date => fetchSnapshot(date).catch(error => {
    console.warn(`  FX table ${date} unavailable: ${error.message}`);
    return null;
  });
  const today = utcDay(now);
  let latest;
  for (let offset = 0; offset < 4 && !latest; offset++) latest = await load(shiftLensDate(today, -offset));
  if (!latest) throw new Error('No recent USD reference table');
  const snapshots = await Promise.all([7, 30, 37, 60].map(days => load(shiftLensDate(latest.date, -days))));
  return fxReadings(latest, new Map(snapshots.filter(Boolean).map(row => [row.date, row])));
}

if (isMainModule(import.meta.url, process.argv[1])) {
  loadEnvFile(import.meta.url);
  await runSeed('world', 'lens-fx', WORLD_LENS_FX_KEY, () => fetchWorldLensFx(), {
    ttlSeconds: 3 * 86_400,
    validateFn: rows => Object.keys(rows).length >= 100,
    declareRecords: rows => Object.keys(rows).length,
    maxStaleMin: 2 * 1440,
    sourceVersion: 'currency-api-usd-daily',
    afterFreshness: () => markActivated('seed-activated:world:lens-fx'),
  });
}
