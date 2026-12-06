import type { TickerItem } from '@/types/world-overview';
import { isTreasuryBenchmark, treasuryAuctionTitle, treasuryCalendarUrl, treasuryDemandLabel, treasuryResultsUrl, type TreasuryAuctions } from '@/services/treasury-auctions';

type Instrument = {
  id: string; label: string; digits: number; unit?: string; aliases: string[]; source: 'marketQuotes' | 'commodityQuotes' | 'macroSignals';
  /** Always show the quote's date: Yahoo serves one dated print for this market. Others show it only when it is stale. */
  dated?: boolean;
};
const STALE_QUOTE_MS = 20 * 3_600_000;
const instruments: Instrument[] = [
  { id: '^TNX', label: '미 10년물 금리', digits: 2, unit: '%', aliases: ['^TNX', 'US10Y', 'DGS10', 'treasury10y', 'us10y'], source: 'macroSignals' },
  { id: '^GSPC', label: 'S&P 500', digits: 0, aliases: ['^GSPC', 'SPX', 'SP500'], source: 'marketQuotes' },
  { id: '^IXIC', label: '나스닥', digits: 0, aliases: ['^IXIC', 'IXIC', 'NASDAQ'], source: 'marketQuotes' },
  { id: '^KS11', label: 'KOSPI', digits: 2, aliases: ['^KS11', 'KS11', 'KOSPI'], source: 'marketQuotes' },
  { id: '^N225', label: '닛케이 225', digits: 0, aliases: ['^N225', 'N225'], source: 'marketQuotes' },
  { id: '000001.SS', label: '상하이종합', digits: 0, aliases: ['000001.SS', 'SSEC'], source: 'marketQuotes' },
  { id: '^HSI', label: '항셍', digits: 0, aliases: ['^HSI', 'HSI'], source: 'marketQuotes' },
  { id: '^GDAXI', label: 'DAX', digits: 0, aliases: ['^GDAXI', 'DAX'], source: 'marketQuotes' },
  { id: '^TASI.SR', label: '사우디 TASI', digits: 0, aliases: ['^TASI.SR', 'TASI'], source: 'marketQuotes', dated: true },
  { id: 'CL=F', label: 'WTI', digits: 2, unit: '$', aliases: ['CL=F', 'WTI'], source: 'commodityQuotes' },
  { id: 'GC=F', label: '금', digits: 2, unit: '$', aliases: ['GC=F', 'GOLD'], source: 'commodityQuotes' },
  { id: 'KRW=X', label: '원/달러', digits: 2, aliases: ['KRW=X', 'USD/KRW', 'USDKRW'], source: 'marketQuotes' },
];
type SourceKey = Instrument['source'];
type TickerExtras = {
  korea?: { ktb10y: { value: number; changeBp: number | null } | null; trade: { month: string; total: { exportYoyPct: number | null }; provisional: { period: string; exportYoyPct: number | null } | null } | null } | null;
  fundingStress?: { ofrFsi?: { value: number; change1d: number | null } | null; sofr?: { rate: number; changeBp: number | null } | null } | null;
  treasuryAuctions?: TreasuryAuctions | null;
  gasFlows?: { origins: Partial<Record<'russia' | 'norway' | 'northAfrica' | 'lng', { gwhPerDay: number; change7dPct: number | null } | null>> } | null;
};
function asRecords(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.filter((item): item is Record<string, unknown> => !!item && typeof item === 'object');
  if (!value || typeof value !== 'object') return [];
  const record = value as Record<string, unknown>;
  for (const key of ['quotes', 'data', 'signals', 'indicators', 'items']) if (Array.isArray(record[key])) return asRecords(record[key]);
  return [record];
}
function findQuote(src: Record<SourceKey, unknown>, instrument: Instrument): Record<string, unknown> | undefined {
  const records = asRecords(src[instrument.source]);
  const aliases = new Set(instrument.aliases.map((x) => x.toUpperCase()));
  return records.find((row) => [row.symbol, row.id, row.key, row.name, row.indicator].some((v) => typeof v === 'string' && aliases.has(v.toUpperCase())))
    ?? records.find((row) => instrument.aliases.some((alias) => Object.prototype.hasOwnProperty.call(row, alias)));
}
function numberFrom(row: Record<string, unknown> | undefined, keys: string[]): number | null {
  if (!row) return null;
  for (const key of keys) {
    const raw = row[key];
    if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
    if (typeof raw === 'string' && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
  }
  for (const value of Object.values(row)) {
    if (value && typeof value === 'object') {
      const nested = value as Record<string, unknown>;
      for (const key of keys) {
        const raw = nested[key];
        if (typeof raw === 'number' && Number.isFinite(raw)) return raw;
        if (typeof raw === 'string' && raw.trim() && Number.isFinite(Number(raw))) return Number(raw);
      }
    }
  }
  return null;
}
const quoteDate = (at: number) => new Date(at).toISOString().slice(5, 10);

export function buildTickerItems(src: { marketQuotes?: unknown; commodityQuotes?: unknown; macroSignals?: unknown }, extras: TickerExtras = {}, language = 'en', now = Date.now()): TickerItem[] {
  const all = src as Record<SourceKey, unknown>;
  const items: TickerItem[] = instruments.map((instrument) => {
    // A few feeds expose the Treasury yield as a market quote rather than a macro signal.
    const row = findQuote(all, instrument) ?? (instrument.id === '^TNX' ? findQuote({ ...all, macroSignals: src.marketQuotes }, instrument) : undefined);
    const sourceSymbol = row && [row.symbol, row.id, row.key].find((value): value is string => typeof value === 'string');
    const priceAt = numberFrom(row, ['priceAt']);
    const showDate = priceAt !== null && (instrument.dated || now - priceAt > STALE_QUOTE_MS);
    return {
      id: sourceSymbol ?? instrument.id, label: showDate ? `${instrument.label} ${quoteDate(priceAt)}` : instrument.label, value: numberFrom(row, ['price', 'value', 'yield', 'last', 'close', ...instrument.aliases]),
      changePct: numberFrom(row, ['changePct', 'changePercent', 'change', 'change_percent']), digits: instrument.digits,
      ...(instrument.unit ? { unit: instrument.unit } : {}),
    };
  });
  const stress = extras.fundingStress;
  const korea = extras.korea;
  if (korea?.ktb10y) items.push({ id: 'kr-ktb10y', label: '국고채 10년', value: korea.ktb10y.value, changePct: korea.ktb10y.changeBp, changeKind: 'bp', digits: 2, unit: '%' });
  if (korea?.trade) {
    const provisional = korea.trade.provisional;
    const yoy = provisional?.exportYoyPct ?? korea.trade.total.exportYoyPct;
    const period = provisional?.exportYoyPct != null ? provisional.period : korea.trade.month;
    items.push({ id: 'kr-exports', label: `한국 수출 ${period}`, value: yoy, changePct: null, digits: 1, unit: '% YoY' });
  }
  if (stress?.ofrFsi) items.push({ id: 'ofr-fsi', label: 'OFR 스트레스', value: stress.ofrFsi.value, changePct: stress.ofrFsi.change1d, changeKind: 'abs', inverse: true, digits: 2 });
  if (stress?.sofr) items.push({ id: 'sofr', label: 'SOFR', value: stress.sofr.rate, changePct: stress.sofr.changeBp, changeKind: 'bp', digits: 2, unit: '%' });
  const latest = extras.treasuryAuctions?.coupons.find(isTreasuryBenchmark);
  if (latest) items.push({
    id: 'treasury-auction-latest', label: `${treasuryAuctionTitle(latest, language)} · ${treasuryDemandLabel(latest.verdict, language)}`,
    value: latest.bidToCover, changePct: null, digits: 2, unit: '×', url: treasuryResultsUrl(latest.resultsFile),
  });
  const next = extras.treasuryAuctions?.nextBenchmarks[0];
  if (next) {
    const ko = language === 'ko';
    const timing = next.status === 'tentative' ? (ko ? '잠정' : 'Tentative') : (ko ? '다음' : 'Next');
    items.push({
      id: 'treasury-auction-next', label: `${timing} · ${treasuryAuctionTitle(next, language)}`,
      value: null, displayValue: `${next.date.slice(5)} ET`, changePct: null, digits: 0, url: treasuryCalendarUrl(next.status),
    });
  }
  const gasLabels = { russia: 'EU 가스(러)', norway: 'EU 가스(노)', lng: 'LNG' } as const;
  for (const origin of ['russia', 'norway', 'lng'] as const) {
    const flow = extras.gasFlows?.origins[origin];
    if (flow) items.push({ id: `eu-gas-${origin}`, label: gasLabels[origin], value: flow.gwhPerDay, changePct: flow.change7dPct, changeKind: 'pct', digits: 0, unit: ' GWh/d' });
  }
  return items;
}

export function buildSupplementalTickerItems(extras: TickerExtras, language = 'en'): TickerItem[] {
  return buildTickerItems({}, extras, language).slice(instruments.length);
}

const TICKER_STOCKS = [
  { symbol: '^TNX', name: 'US 10-Year Yield', display: 'US 10Y' },
  { symbol: '^GSPC', name: 'S&P 500', display: 'SPX' },
  { symbol: '^IXIC', name: 'NASDAQ Composite', display: 'COMP' },
  { symbol: '^KS11', name: 'KOSPI', display: 'KOSPI' },
  { symbol: '^N225', name: 'Nikkei 225', display: 'N225' },
  { symbol: '000001.SS', name: 'Shanghai Composite', display: 'SSEC' },
  { symbol: '^HSI', name: 'Hang Seng', display: 'HSI' },
  { symbol: '^GDAXI', name: 'DAX', display: 'DAX' },
  { symbol: '^TASI.SR', name: 'Tadawul All Share', display: 'TASI' },
  { symbol: 'KRW=X', name: 'USD/KRW', display: 'USDKRW' },
] as const;
const TICKER_COMMODITIES = [
  { symbol: 'CL=F', name: 'WTI Crude', display: 'WTI' },
  { symbol: 'GC=F', name: 'Gold', display: 'GOLD' },
];

/**
 * Ticker quotes through the market services (they read the bootstrap payload
 * first and fall back to the RPCs). The hydrated keys are consume-once, so the
 * first screen must not read them directly.
 */
export async function loadTickerItems(): Promise<TickerItem[]> {
  const { fetchMultipleStocks, fetchCommodityQuotes } = await import('@/services/market');
  const [stocks, commodities] = await Promise.allSettled([
    fetchMultipleStocks(TICKER_STOCKS),
    fetchCommodityQuotes(TICKER_COMMODITIES),
  ]);
  const stockRows = stocks.status === 'fulfilled' ? stocks.value.data : [];
  return buildTickerItems({
    marketQuotes: stockRows,
    macroSignals: stockRows,
    commodityQuotes: commodities.status === 'fulfilled' ? commodities.value.data : [],
  });
}
