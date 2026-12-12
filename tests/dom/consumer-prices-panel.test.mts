/**
 * The Consumer Prices panel shows only official data: monthly CPI per country,
 * national food market prices and their weekly movers. One failing source must
 * not blank the other, and a failed refresh keeps the last good answer.
 */
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { initTestI18n } from './helpers/i18n.mts';

const { mockFetchMonthlyCpi, mockFetchFoodPrices } = vi.hoisted(() => ({
  mockFetchMonthlyCpi: vi.fn(),
  mockFetchFoodPrices: vi.fn(),
}));

vi.mock('@/services/consumer-prices', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/services/consumer-prices')>();
  return { ...actual, fetchMonthlyCpi: mockFetchMonthlyCpi, fetchFoodPrices: mockFetchFoodPrices };
});

vi.mock('@/services/imf-country-data', () => ({
  getAllCountriesInflation: vi.fn(async () => []),
}));

import { ConsumerPricesPanel } from '@/components/ConsumerPricesPanel';
import { foodPriceMovers, type FoodPriceSource } from '@/services/consumer-prices';

const CONTENT_DEBOUNCE_MS = 150;

const cpi = [
  {
    country: 'JP', source: 'imf-cpi', frequency: 'M', indexBase: '2020=100',
    periods: [{ period: Date.UTC(2026, 9, 1), reading: { index: 110, yearOverYear: { percent: 2.1 }, periodOverPeriod: { percent: 0.2 } } }],
  },
  {
    country: 'AU', source: 'abs-cpi', frequency: 'Q', indexBase: '2012=100',
    periods: [{ period: Date.UTC(2026, 6, 1), reading: { index: 140, yearOverYear: { percent: 3.4 } } }],
  },
];

const price = (item: string, market: string, wowPct: number, wowAvailable = true) => ({
  item, market, marketType: 'retail', origin: '', unit: 'kg', currency: 'KES', date: '2026-12-05',
  price: 100, wowAvailable, wowPct, previousDate: '2026-11-28', previousPrice: 90,
});

function source(overrides: Partial<FoodPriceSource> = {}): FoodPriceSource {
  return {
    id: 'kamis', name: 'KAMIS', country: 'Kenya', countryCode: 'KE', url: 'https://kamis.kilimo.go.ke/', cadence: 'weekly',
    contextOnly: false, fetchedAt: '2026-12-08T00:00:00Z', latestReportDate: '2026-12-05', status: 'current',
    prices: [
      price('Maize', 'Nairobi', 2), price('Maize', 'Mombasa', 4), price('Maize', 'Kisumu', 30),
      price('Beans', 'Nairobi', -5), price('Rice', 'Nairobi', 0, false),
    ],
    contexts: [], attribution: '', ...overrides,
  };
}

async function flush(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
  vi.advanceTimersByTime(CONTENT_DEBOUNCE_MS);
}

async function mountPanel(): Promise<{ panel: ConsumerPricesPanel; root: HTMLElement; open(tab: string): void }> {
  const panel = new ConsumerPricesPanel();
  const root = panel.getElement();
  document.body.appendChild(root);
  await panel.fetchData();
  await flush();
  const open = (tab: string): void => {
    root.querySelector<HTMLButtonElement>(`.panel-tab[data-tab="${tab}"]`)!.click();
    vi.advanceTimersByTime(CONTENT_DEBOUNCE_MS);
  };
  return { panel, root, open };
}

beforeAll(async () => {
  await initTestI18n();
});

beforeEach(() => {
  localStorage.clear();
  vi.useFakeTimers({ now: Date.UTC(2026, 11, 12) });
  mockFetchMonthlyCpi.mockReset().mockResolvedValue(cpi);
  mockFetchFoodPrices.mockReset().mockResolvedValue([source()]);
});

afterEach(() => {
  document.body.innerHTML = '';
  vi.useRealTimers();
});

describe('foodPriceMovers', () => {
  it('takes the median change across markets and ignores prices without a prior week', () => {
    const { risers, fallers } = foodPriceMovers([source()]);
    expect(risers).toEqual([expect.objectContaining({ item: 'Maize', wowPct: 4, markets: 3, countryCode: 'KE' })]);
    expect(fallers).toEqual([expect.objectContaining({ item: 'Beans', wowPct: -5 })]);
  });

  it('leaves out stale, unavailable and context-only sources', () => {
    for (const overrides of [{ status: 'stale' }, { status: 'unavailable' }, { contextOnly: true }]) {
      expect(foodPriceMovers([source(overrides)])).toEqual({ risers: [], fallers: [] });
    }
  });
});

describe('ConsumerPricesPanel', () => {
  it('opens on monthly CPI, sorted by annual change, with each row naming its period and source', async () => {
    const { panel, root } = await mountPanel();
    const rows = [...root.querySelectorAll('.cp-world-table tbody tr')].map((row) => row.textContent!.replace(/\s+/g, ' ').trim());
    expect(rows).toHaveLength(2);
    expect(rows[0]).toContain('Australia');
    expect(rows[0]).toContain('+3.4%');
    expect(rows[0]).toContain('2026 Q3');
    expect(rows[1]).toContain('2026-10');
    expect(rows[1]).toContain('IMF CPI');
    panel.destroy();
  });

  it('ranks an old print below current ones and labels it', async () => {
    mockFetchMonthlyCpi.mockResolvedValue([...cpi, {
      country: 'YE', source: 'imf-cpi', frequency: 'M', indexBase: '2010=100',
      periods: [{ period: Date.UTC(2015, 11, 1), reading: { index: 130, yearOverYear: { percent: 23.9 } } }],
    }]);
    const { panel, root } = await mountPanel();
    const rows = [...root.querySelectorAll('.cp-world-table tbody tr')];
    expect(rows[2]!.textContent).toContain('Yemen');
    expect(rows[2]!.textContent).toContain('Older data');
    expect(rows[0]!.textContent).not.toContain('Older data');
    panel.destroy();
  });

  it('shows food movers and the national price table', async () => {
    const { panel, root, open } = await mountPanel();
    open('movers');
    expect(root.querySelector('.cp-movers-grid')!.textContent).toContain('Maize');
    open('food');
    expect(root.querySelector('.food-prices-table')!.textContent).toContain('KES');
    panel.destroy();
  });

  it('keeps the food tabs working when monthly CPI cannot be read', async () => {
    mockFetchMonthlyCpi.mockRejectedValue(new Error('unavailable'));
    const { panel, root, open } = await mountPanel();
    expect(root.querySelector('.cp-empty-state [data-retry]')).not.toBeNull();
    open('movers');
    expect(root.querySelector('.cp-movers-grid')).not.toBeNull();
    panel.destroy();
  });

  it('offers a retry when nothing loads, and keeps good data after a failed refresh', async () => {
    mockFetchMonthlyCpi.mockRejectedValueOnce(new Error('down'));
    mockFetchFoodPrices.mockRejectedValueOnce(new Error('down'));
    const { panel, root } = await mountPanel();
    root.querySelector<HTMLButtonElement>('[data-retry]')!.click();
    await flush();
    expect(root.querySelectorAll('.cp-world-table tbody tr')).toHaveLength(2);

    mockFetchMonthlyCpi.mockRejectedValueOnce(new Error('down'));
    mockFetchFoodPrices.mockRejectedValueOnce(new Error('down'));
    await panel.fetchData();
    await flush();
    expect(root.querySelector('[data-retry]')).toBeNull();
    expect(root.querySelectorAll('.cp-world-table tbody tr')).toHaveLength(2);
    panel.destroy();
  });
});
