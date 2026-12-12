import { createLazyClient, getRpcBaseUrl, rpcFetch } from '@/services/rpc-client';
import { EconomicServiceClient } from '@/services/generated-rpc-clients';
import type { FoodPriceSource, WorldCpiCountry } from '@/generated/client/worldmonitor/economic/v1/service_client';

export type { FoodPriceSource, WorldCpiCountry };

const getEconomicClient = createLazyClient(() => new EconomicServiceClient(getRpcBaseUrl(), { fetch: rpcFetch }));

/** The latest monthly (Australia: quarterly) CPI print per country. */
export async function fetchMonthlyCpi(): Promise<WorldCpiCountry[]> {
  const data = await getEconomicClient().getWorldCpiMonthly({ history: false, country: '' });
  if (data.unavailable) throw new Error('monthly CPI unavailable');
  return data.countries ?? [];
}

/** National market prices published by each country's own price monitor. */
export async function fetchFoodPrices(): Promise<FoodPriceSource[]> {
  const data = await getEconomicClient().getFoodPrices({});
  const sources = data.sources ?? [];
  if (data.unavailable || sources.length === 0) throw new Error('national food prices unavailable');
  return sources;
}

export interface FoodPriceMover {
  item: string;
  unit: string;
  countryCode: string;
  country: string;
  /** Median week-over-week change across the markets that report the item. */
  wowPct: number;
  markets: number;
  date: string;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/**
 * The largest week-over-week food price changes across the national sources.
 * Sources that are stale or unavailable are left out, so an old week is never
 * presented as a current move.
 */
export function foodPriceMovers(sources: FoodPriceSource[], limit = 8): { risers: FoodPriceMover[]; fallers: FoodPriceMover[] } {
  const movers: FoodPriceMover[] = [];
  for (const source of sources) {
    if (source.contextOnly || (source.status !== 'current' && source.status !== 'partial')) continue;
    const items = new Map<string, { item: string; unit: string; date: string; changes: number[] }>();
    for (const price of source.prices) {
      if (!price.wowAvailable) continue;
      const key = JSON.stringify([price.item, price.unit, price.marketType]);
      const entry = items.get(key) ?? { item: price.item, unit: price.unit, date: price.date, changes: [] };
      entry.changes.push(price.wowPct);
      items.set(key, entry);
    }
    for (const { item, unit, date, changes } of items.values()) {
      movers.push({ item, unit, date, countryCode: source.countryCode, country: source.country, wowPct: median(changes), markets: changes.length });
    }
  }
  return {
    risers: movers.filter((m) => m.wowPct > 0).sort((a, b) => b.wowPct - a.wowPct).slice(0, limit),
    fallers: movers.filter((m) => m.wowPct < 0).sort((a, b) => a.wowPct - b.wowPct).slice(0, limit),
  };
}
