import iso2ToIso3 from './iso2-to-iso3.json' with { type: 'json' };

export const WORLD_LENSES_KEY = 'world:lenses:v1';
export const WORLD_LENS_INDICATORS_KEY = 'world:lens-indicators:v1';
export const WORLD_LENS_COUNTRIES = Object.keys(iso2ToIso3).filter(code => /^[A-Z]{2}$/.test(code)).sort();
export const WORLD_LENS_DAY = 86_400_000;
// Include both endpoints of a 90-day comparison.
export const WORLD_LENS_HISTORY_DAYS = 91;

const weo = { name: 'IMF World Economic Outlook via DataMapper', url: 'https://www.imf.org/external/datamapper/datasets/WEO' };
const wdi = { name: 'World Bank World Development Indicators', url: 'https://data.worldbank.org/' };
const normalization = 'Midrank percentile among countries with data on this date (0–100). Ties share score and rank. A single value scores 50.';

export const LENS_CATALOG = [
  { id: 'conflict', label: 'Recorded conflict deaths', metric: 'UCDP best estimate of deaths from organized violence by event location', unit: 'deaths', direction: 'More recorded deaths', cadence: 'UCDP releases', sources: [{ name: 'Uppsala Conflict Data Program GED and Candidate Events', url: 'https://ucdp.uu.se/downloads/' }], method: 'Sum of UCDP best estimates in the 12 months ending on the latest available event date, using the complete uncapped country-day aggregate. A country with no recorded deaths in that window is measured as zero.' },
  { id: 'growth', label: 'Economic growth', metric: 'Real GDP growth', unit: '% annual change', direction: 'Higher growth', cadence: 'Annual', sources: [weo], method: 'Prior calendar year, latest WEO vintage. WEO historical estimates may be revised.' },
  { id: 'inflation', label: 'Consumer inflation', metric: 'National consumer price index, year-over-year change', unit: '% year-over-year', direction: 'Higher inflation', cadence: 'Monthly', sources: [{ name: 'IMF Consumer Price Index', url: 'https://data.imf.org/en/datasets/IMF.STA:CPI' }], method: 'Latest usable month within 120 days, using national CPI for that month and the same month a year earlier. Negative readings indicate deflation.' },
  { id: 'debt', label: 'Public debt', metric: 'General government gross debt', unit: '% of GDP', direction: 'Higher debt ratio', cadence: 'Annual', sources: [weo], method: 'Prior calendar year, latest WEO vintage. A debt stock measure.' },
  { id: 'trade', label: 'Trade openness', metric: 'Goods and services imports plus exports', unit: '% of GDP', direction: 'Higher trade intensity', cadence: 'Annual', sources: [wdi], method: 'WDI NE.TRD.GNFS.ZS. Latest reported year in the last three completed calendar years. The headline measures total trade, with no partner split.' },
  { id: 'fuel-imports', label: 'Fuel import share', metric: 'Fuels in merchandise imports', unit: '% of merchandise imports', direction: 'Higher fuel share', cadence: 'Annual', sources: [wdi], method: 'WDI TM.VAL.FUEL.ZS.UN. Latest reported year in the last three completed calendar years. This measures the composition of merchandise imports.' },
  { id: 'displacement', label: 'Refugees abroad', metric: 'Refugees by country of origin', unit: 'people', direction: 'More refugees abroad', cadence: 'Annual', sources: [{ name: 'UNHCR Refugee Data Finder', url: 'https://www.unhcr.org/refugee-statistics/' }], method: 'UNHCR year-end refugee stock aggregated by origin. The absolute count excludes asylum seekers and internally displaced people. UNHCR may suppress small counts.' },
  { id: 'pressure', label: 'Incoming policy pressure', metric: 'Observed sanctions and tariff impact-link magnitude', unit: 'impact-link points', direction: 'More observed pressure', cadence: '30 minutes', partial: true, sources: [{ name: 'World Monitor impact links', url: '/api/world-overview/v1/get-impact-links' }], method: 'Sum of directed sanctions and tariff link magnitudes with evidence in the previous 7 days. Components are observed sums by kind. Coverage follows captured actions.' },
  { id: 'cycle', label: 'Economic cycle', metric: 'OECD composite leading indicator, amplitude adjusted', unit: 'index (100 = trend)', direction: 'Higher relative to trend', cadence: 'Monthly', partial: true, sources: [{ name: 'OECD Composite Leading Indicators', url: 'https://www.oecd.org/en/data/indicators/composite-leading-indicator-cli.html' }], method: 'Latest published country level in the local OECD CLI feed, excluding aggregate areas.' },
  { id: 'gpr', label: 'Geopolitical risk', metric: 'Country geopolitical risk index', unit: 'index', direction: 'More geopolitical risk coverage', cadence: 'Monthly', partial: true, sources: [{ name: 'Caldara and Iacoviello GPR', url: 'https://www.matteoiacoviello.com/gpr.htm' }], method: 'Latest monthly country GPR from newspaper articles. Cross-country ranks reflect relative press coverage and use the published index levels.' },
] as const;

export type LensId = typeof LENS_CATALOG[number]['id'];
export type LensReading = [value: number, asOf: number, period: string, components?: Record<string, number>];
type ReadingRun = [date: string, reading?: LensReading];
export type LensReadings = Partial<Record<LensId, Record<string, LensReading>>>;
export type WorldLensArchive = {
  dates: string[];
  lenses: Partial<Record<LensId, Record<string, ReadingRun[]>>>;
};

export const utcDay = (time: number) => new Date(time).toISOString().slice(0, 10);
export const shiftLensDate = (date: string, days: number) => utcDay(Date.parse(date) + days * WORLD_LENS_DAY);

export function readingAt(runs: ReadingRun[] | undefined, date: string): LensReading | undefined {
  if (!runs) return undefined;
  for (let index = runs.length - 1; index >= 0; index--) {
    const [from, reading] = runs[index]!;
    if (from <= date) return reading;
  }
  return undefined;
}

/** Store each changed reading once and preserve explicit gaps. Refreshing today replaces today's state. */
export function publishLensDay(previous: WorldLensArchive | null, readings: LensReadings, date: string): WorldLensArchive {
  const latest = previous?.dates[previous.dates.length - 1];
  if (latest && latest > date) throw new Error('Cannot publish a world lens date before the latest snapshot');
  const cutoff = shiftLensDate(date, 1 - WORLD_LENS_HISTORY_DAYS);
  const dates = [...(previous?.dates.filter(day => day >= cutoff && day < date) ?? []), date];
  const start = dates[0]!;
  const lenses: WorldLensArchive['lenses'] = {};
  for (const { id } of LENS_CATALOG) {
    const prior = previous?.lenses[id] ?? {};
    const current = readings[id] ?? {};
    const cells: Record<string, ReadingRun[]> = {};
    for (const country of new Set([...Object.keys(prior), ...Object.keys(current)])) {
      const runs: ReadingRun[] = [];
      const initial = date === start ? undefined : readingAt(prior[country], start);
      if (initial) runs.push([start, initial]);
      runs.push(...(prior[country]?.filter(([day]) => day > start && day < date) ?? []));
      const next = current[country];
      if (JSON.stringify(runs[runs.length - 1]?.[1]) !== JSON.stringify(next)) runs.push(next ? [date, next] : [date]);
      if (runs.some((run) => run[1])) cells[country] = runs;
    }
    lenses[id] = cells;
  }
  return { dates, lenses };
}

export function describeLenses(coverages: Partial<Record<LensId, number>>) {
  return LENS_CATALOG.map(({ sources, ...definition }) => ({
    ...definition,
    normalization,
    sources: [...sources],
    coverage: coverages[definition.id] ?? 0,
    partial: ('partial' in definition && definition.partial) || (coverages[definition.id] ?? 0) < 100,
  }));
}

export function lensPeriod(reading: LensReading | undefined) {
  return reading ? { value: reading[0], asOf: reading[1], period: reading[2] } : { asOf: 0, period: '' };
}

/** Competition rank and midrank percentile both use the same measured population. */
export function rankLens(archive: WorldLensArchive, lens: LensId, date: string) {
  const cells = archive.lenses[lens] ?? {};
  const measured = Object.entries(cells).flatMap(([country, runs]) => {
    const reading = readingAt(runs, date);
    return reading ? [{ country, reading }] : [];
  }).sort((a, b) => b.reading[0] - a.reading[0] || a.country.localeCompare(b.country));
  const prior7d = shiftLensDate(date, -7);
  const prior30d = shiftLensDate(date, -30);
  const compare7d = archive.dates.includes(prior7d);
  const compare30d = archive.dates.includes(prior30d);
  const result = [];
  for (let start = 0; start < measured.length;) {
    const value = measured[start]!.reading[0];
    let end = start + 1;
    while (measured[end]?.reading[0] === value) end++;
    const display = measured.length === 1 ? 50
      : Number((100 * (measured.length - 1 - (start + end - 1) / 2) / (measured.length - 1)).toFixed(2));
    for (const { country, reading } of measured.slice(start, end)) {
      const older7d = compare7d ? readingAt(cells[country], prior7d) : undefined;
      const older30d = compare30d ? readingAt(cells[country], prior30d) : undefined;
      result.push({
        country,
        ...lensPeriod(reading),
        display,
        rank: start + 1,
        ...(older7d ? { change7d: Number((value - older7d[0]).toFixed(8)) } : {}),
        ...(older30d ? { change30d: Number((value - older30d[0]).toFixed(8)) } : {}),
        components: reading[3] ?? {},
      });
    }
    start = end;
  }
  return result;
}
