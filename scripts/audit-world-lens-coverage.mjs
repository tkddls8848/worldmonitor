// Per-lens country coverage of the running personal server, with the priority
// countries (G20, Russia, the Middle East, China and Korea's neighbours, conflict
// states) listed by name. Read-only: it only calls get-world-lenses.
//
//   node scripts/audit-world-lens-coverage.mjs [--base http://127.0.0.1:3000] [--json]
//
// docs/world-lens-data-report.md ("Coverage audit") classifies each gap this prints.

import { pathToFileURL } from 'node:url';
import { LENS_CATALOG, WORLD_LENS_COUNTRIES } from '../shared/world-lenses.ts';

export const PRIORITY_COUNTRIES = Object.freeze((
  'US CN JP DE GB FR IT CA KR IN BR RU AU MX ID TR SA ZA AR AE QA KW BH OM IL IR IQ SY LB JO EG YE PS '
  + 'UA SD SS MM AF ET LY NG ML BF SO CD KP TW HK MN VN TH PH PK BD KZ BY PL NL CH ES SE NO'
).split(' '));

/**
 * @param {Record<string, Array<{ country: string, value?: number | null }>>} rowsByLens
 * @param {readonly string[]} [priority]
 * @param {readonly string[]} [universe]
 */
export function summarizeLensCoverage(rowsByLens, priority = PRIORITY_COUNTRIES, universe = WORLD_LENS_COUNTRIES) {
  return Object.entries(rowsByLens).map(([lens, rows]) => {
    const measured = new Set(rows.filter(row => Number.isFinite(row.value)).map(row => row.country));
    const missing = priority.filter(code => !measured.has(code));
    return {
      lens,
      measured: universe.filter(code => measured.has(code)).length,
      universe: universe.length,
      priorityMeasured: priority.length - missing.length,
      priority: priority.length,
      priorityMissing: missing,
    };
  });
}

export async function fetchLensRows(base, fetchImpl = fetch) {
  const rows = {};
  for (const { id } of LENS_CATALOG) {
    const response = await fetchImpl(`${base}/api/world-overview/v1/get-world-lenses?lens=${id}`);
    if (!response.ok) throw new Error(`${id}: HTTP ${response.status}`);
    rows[id] = (await response.json()).countries ?? [];
  }
  return rows;
}

export function coverageMarkdown(summary) {
  return [
    '| Lens | Measured | Priority measured | Priority countries without a value |',
    '| --- | ---: | ---: | --- |',
    ...summary.map(row => `| \`${row.lens}\` | ${row.measured} / ${row.universe} | ${row.priorityMeasured} / ${row.priority} | ${row.priorityMissing.join(' ') || '—'} |`),
  ].join('\n');
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const base = args.includes('--base') ? args[args.indexOf('--base') + 1] : 'http://127.0.0.1:3000';
  const summary = summarizeLensCoverage(await fetchLensRows(base));
  console.log(args.includes('--json') ? JSON.stringify(summary, null, 2) : coverageMarkdown(summary));
}
