import { Panel } from './Panel';
import { FoodPricesCard } from './FoodPricesCard';
import { getLocale, t } from '@/services/i18n';
import { escapeHtml, unsafeRawHtml } from '@/utils/sanitize';
import { h, setTrustedHtml, trustedHtml } from '@/utils/dom-utils';
import {
  fetchFoodPrices,
  fetchMonthlyCpi,
  foodPriceMovers,
  type FoodPriceMover,
  type FoodPriceSource,
  type WorldCpiCountry,
} from '@/services/consumer-prices';
import { getAllCountriesInflation, type CountryInflationRow } from '@/services/imf-country-data';

type TabId = 'cpi' | 'food' | 'movers' | 'world';

// A CPI print this old is shown, but never ranked against current ones. Wide
// enough for a quarterly series published a quarter late.
const CPI_STALE_MS = 400 * 86_400_000;

const SETTINGS_KEY = 'wm-consumer-prices-v1';
// Dispatched by CMD+K (search-manager) to deep-link straight to a tab, e.g.
// the `panel:consumer-prices@world` command landing on the annual inflation tab.
const OPEN_TAB_EVENT = 'wm-consumer-prices-open-tab';
const TAB_IDS: readonly TabId[] = ['cpi', 'food', 'movers', 'world'];
const CPI_SOURCES: Record<string, string> = {
  'eurostat-hicp': 'Eurostat HICP',
  'imf-cpi': 'IMF CPI',
  'imf-hicp': 'IMF HICP',
  'abs-cpi': 'ABS CPI',
};

function loadTab(): TabId {
  try {
    const tab = JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}').tab;
    if (TAB_IDS.includes(tab)) return tab;
  } catch {}
  return 'cpi';
}

function saveTab(tab: TabId): void {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify({ tab }));
  } catch {}
}

// Colour band for an annual inflation reading (thresholds mirror the
// directional logic in buildImfEconomicIndicators: >5% reads as a stability
// risk, >10% acute, <0 deflationary).
function inflationSeverityClass(pct: number | null): string {
  if (pct == null) return 'cp-infl--unknown';
  if (pct >= 10) return 'cp-infl--high';
  if (pct >= 5) return 'cp-infl--warn';
  if (pct < 0) return 'cp-infl--deflation';
  return 'cp-infl--ok';
}

function fmtPercent(pct: number | null): string {
  if (pct == null) return '—';
  return `${pct >= 0 ? '+' : ''}${pct.toFixed(1)}%`;
}

function countryName(iso2: string): string {
  try {
    return new Intl.DisplayNames([getLocale()], { type: 'region' }).of(iso2) ?? iso2;
  } catch {
    return iso2;
  }
}

interface CpiRow {
  iso2: string;
  name: string;
  period: string;
  yoy: number | null;
  previous: number | null;
  source: string;
  stale: boolean;
}

function cpiRow(country: WorldCpiCountry): CpiRow | null {
  const latest = country.periods[country.periods.length - 1];
  if (!latest?.reading) return null;
  const date = new Date(latest.period);
  const month = date.getUTCMonth();
  return {
    iso2: country.country,
    name: countryName(country.country),
    period: country.frequency === 'Q'
      ? `${date.getUTCFullYear()} Q${Math.floor(month / 3) + 1}`
      : `${date.getUTCFullYear()}-${String(month + 1).padStart(2, '0')}`,
    yoy: latest.reading.yearOverYear?.percent ?? null,
    previous: latest.reading.periodOverPeriod?.percent ?? null,
    source: CPI_SOURCES[country.source] ?? country.source,
    stale: Date.now() - latest.period > CPI_STALE_MS,
  };
}

/**
 * Consumer prices from official publishers: the latest monthly CPI print per
 * country, national food market prices, their weekly movers, and the IMF
 * annual inflation figures.
 */
export class ConsumerPricesPanel extends Panel {
  // null = not loaded yet; [] = the source had nothing or could not be read.
  private cpiRows: CpiRow[] | null = null;
  private foodSources: FoodPriceSource[] | null = null;
  // Annual tab: IMF WEO inflation for every reporting economy, loaded on first view.
  private globalInflation: CountryInflationRow[] | null = null;
  private inflationLoading = false;
  private filter = '';
  private tab: TabId = loadTab();
  private loading: Promise<void> | null = null;
  private readonly foodHost = h('div', {});
  private readonly foodCard = new FoodPricesCard(this.foodHost);

  // CMD+K deep-link: switch to the requested tab when opened via
  // `panel:consumer-prices@world`. Bound once so destroy() can drop it.
  private readonly openTabHandler = (e: Event): void => {
    const tab = (e as CustomEvent<{ tab?: string }>).detail?.tab;
    if (tab && TAB_IDS.includes(tab as TabId)) this.openTab(tab as TabId);
  };

  constructor() {
    super({
      id: 'consumer-prices',
      title: t('panels.consumerPrices'),
      defaultRowSpan: 2,
      infoTooltip: t('components.consumerPrices.infoTooltip'),
    });

    this.content.addEventListener('click', (e) => {
      const target = e.target as HTMLElement;
      const tab = target.closest<HTMLElement>('.panel-tab')?.dataset.tab;
      if (tab) this.openTab(tab as TabId);
      else if (target.closest('[data-retry]')) void this.fetchData();
    });
    this.content.addEventListener('input', (e) => this.handleInput(e));
    if (typeof window !== 'undefined') {
      window.addEventListener(OPEN_TAB_EVENT, this.openTabHandler);
    }
  }

  public destroy(): void {
    if (typeof window !== 'undefined') {
      window.removeEventListener(OPEN_TAB_EVENT, this.openTabHandler);
    }
    super.destroy?.();
  }

  private openTab(tab: TabId): void {
    this.tab = tab;
    this.filter = '';
    saveTab(tab);
    this.render();
  }

  public fetchData(): Promise<void> {
    this.loading ??= this.load().finally(() => { this.loading = null; });
    return this.loading;
  }

  private async load(): Promise<void> {
    if (this.cpiRows === null && this.foodSources === null) this.showLoading();
    const [cpi, food] = await Promise.allSettled([fetchMonthlyCpi(), fetchFoodPrices()]);
    if (!this.element?.isConnected) return;
    // A failed refresh keeps the last good answer. With nothing to keep, the tab
    // says so and offers a retry; the other tabs stay usable.
    if (cpi.status === 'fulfilled') {
      this.cpiRows = cpi.value
        .map(cpiRow)
        .filter((row): row is CpiRow => row !== null)
        .sort((a, b) => Number(a.stale) - Number(b.stale) || (b.yoy ?? -Infinity) - (a.yoy ?? -Infinity));
    } else this.cpiRows ??= [];
    if (food.status === 'fulfilled') this.foodSources = food.value;
    else this.foodSources ??= [];
    this.render();
  }

  private handleInput(e: Event): void {
    const target = e.target as HTMLElement;
    if (!(target instanceof HTMLInputElement) || target.dataset.inflationFilter === undefined) return;
    this.filter = target.value;
    // Patch only the rows + count in place — the live <input> node stays
    // mounted, so its focus and caret survive without a full-panel rebuild.
    const tbody = this.content.querySelector('.cp-world-table tbody');
    if (tbody) {
      const rows = this.tab === 'cpi' ? this.cpiTbodyHtml(this.visible(this.cpiRows)) : this.annualTbodyHtml(this.visible(this.globalInflation));
      setTrustedHtml(tbody, trustedHtml(rows, 'escaped inflation rows'));
    }
    const count = this.content.querySelector('.cp-world-count');
    if (count) count.textContent = this.countText((this.tab === 'cpi' ? this.visible(this.cpiRows) : this.visible(this.globalInflation)).length);
  }

  private async loadGlobalInflation(): Promise<void> {
    if (this.inflationLoading) return;
    this.inflationLoading = true;
    try {
      const rows = await getAllCountriesInflation();
      if (!this.element?.isConnected) return;
      this.globalInflation = rows;
      if (this.tab === 'world') this.render();
    } finally {
      this.inflationLoading = false;
    }
  }

  private render(): void {
    const tabsHtml = `
      <div class="panel-tabs">
        ${TAB_IDS.map((id) => `
          <button class="panel-tab${this.tab === id ? ' active' : ''}" data-tab="${id}">
            ${escapeHtml(t(`components.consumerPrices.tabs.${id}`))}
          </button>
        `).join('')}
      </div>
    `;

    if (this.tab === 'food') {
      const wrapper = h('div', { className: 'consumer-prices-panel' });
      setTrustedHtml(wrapper, trustedHtml(tabsHtml, 'escaped tab labels'));
      wrapper.appendChild(this.foodHost);
      if (this.foodSources?.length) this.foodCard.update(this.foodSources);
      else if (this.foodSources) this.foodCard.showError(() => { void this.fetchData(); });
      this.setContentNodes(wrapper);
      return;
    }

    const body = this.tab === 'world' ? this.renderAnnual() : this.tab === 'movers' ? this.renderMovers() : this.renderCpi();
    this.setSafeContent(unsafeRawHtml(`
      <div class="consumer-prices-panel">
        ${tabsHtml}
        <div class="cp-body">${body}</div>
      </div>
    `, 'escaped panel markup'));
  }

  private visible<T extends { name: string; iso2: string }>(rows: T[] | null): T[] {
    const filter = this.filter.trim().toLowerCase();
    if (!filter) return rows ?? [];
    return (rows ?? []).filter(
      (r) => r.name.toLowerCase().includes(filter) || r.iso2.toLowerCase().includes(filter),
    );
  }

  private countText(count: number): string {
    const label = count === 1
      ? t('components.consumerPrices.world.countSingular')
      : t('components.consumerPrices.world.countPlural');
    return `${count} ${label}`;
  }

  private noMatchRow(): string {
    return `<tr><td colspan="5" class="cp-global-pending">${escapeHtml(t('components.consumerPrices.world.noMatches'))}</td></tr>`;
  }

  private cpiTbodyHtml(rows: CpiRow[]): string {
    if (rows.length === 0) return this.noMatchRow();
    return rows.map((r) => `
      <tr class="cp-global-row">
        <td class="cp-global-flag">${escapeHtml(r.name)}</td>
        <td class="cp-infl-yoy ${inflationSeverityClass(r.yoy)}">${fmtPercent(r.yoy)}</td>
        <td class="cp-infl-eop">${fmtPercent(r.previous)}</td>
        <td class="cp-infl-year">${escapeHtml(r.stale ? `${r.period} · ${t('components.foodPrices.stale')}` : r.period)}</td>
        <td class="cp-infl-year">${escapeHtml(r.source)}</td>
      </tr>`).join('');
  }

  private annualTbodyHtml(rows: CountryInflationRow[]): string {
    if (rows.length === 0) return this.noMatchRow();
    return rows.map((r) => `
      <tr class="cp-global-row">
        <td class="cp-global-flag">${escapeHtml(r.name)}</td>
        <td class="cp-infl-yoy ${inflationSeverityClass(r.inflationPct)}">${fmtPercent(r.inflationPct)}</td>
        <td class="cp-infl-eop">${fmtPercent(r.cpiEopPct)}</td>
        <td class="cp-infl-year">${r.year ?? '—'}</td>
      </tr>`).join('');
  }

  private tableHtml(columns: string[], tbody: string, count: number, source: string): string {
    return `
      <div class="cp-world-controls">
        <input type="search" class="cp-world-filter" data-inflation-filter
          placeholder="${escapeHtml(t('components.consumerPrices.world.filterPlaceholder'))}"
          value="${escapeHtml(this.filter)}" />
        <span class="cp-world-count">${escapeHtml(this.countText(count))}</span>
      </div>
      <div class="table-scroll" role="group" tabindex="0" aria-labelledby="${this.panelId}Title">
      <table class="wm-table cp-global-table cp-world-table">
        <thead>
          <tr>${columns.map((c) => `<th scope="col">${escapeHtml(c)}</th>`).join('')}</tr>
        </thead>
        <tbody>${tbody}</tbody>
      </table>
      </div>
      <div class="cp-global-hint">${escapeHtml(source)}</div>
    `;
  }

  private renderCpi(): string {
    if (this.cpiRows === null) return this.renderEmptyState(t('components.consumerPrices.cpi.loading'));
    if (this.cpiRows.length === 0) return this.renderEmptyState(t('components.consumerPrices.cpi.empty'), true);
    const rows = this.visible(this.cpiRows);
    return this.tableHtml(
      ['country', 'yoy', 'previous', 'period', 'sourceColumn'].map((key) => t(`components.consumerPrices.cpi.${key}`)),
      this.cpiTbodyHtml(rows),
      rows.length,
      t('components.consumerPrices.cpi.source'),
    );
  }

  private renderAnnual(): string {
    if (this.globalInflation === null) {
      if (!this.inflationLoading) void this.loadGlobalInflation();
      return this.renderEmptyState(t('components.consumerPrices.world.loading'));
    }
    if (this.globalInflation.length === 0) {
      return this.renderEmptyState(t('components.consumerPrices.world.empty'));
    }
    const rows = this.visible(this.globalInflation);
    return this.tableHtml(
      ['country', 'inflationYoY', 'endOfPeriod', 'year'].map((key) => t(`components.consumerPrices.world.${key}`)),
      this.annualTbodyHtml(rows),
      rows.length,
      t('components.consumerPrices.world.source'),
    );
  }

  private renderMovers(): string {
    if (this.foodSources === null) return this.renderEmptyState(t('components.consumerPrices.movers.loading'));
    const { risers, fallers } = foodPriceMovers(this.foodSources);
    if (!risers.length && !fallers.length) {
      return this.renderEmptyState(t('components.consumerPrices.movers.empty'), this.foodSources.length === 0);
    }

    const column = (movers: FoodPriceMover[], dir: 'up' | 'down', title: string): string => `
      <div class="cp-movers-col">
        <div class="cp-col-header cp-col-header--${dir}">${escapeHtml(title)}</div>
        ${movers.map((m) => `
          <div class="cp-mover-row cp-mover-row--${dir}">
            <div class="cp-mover-title">${escapeHtml(m.item)}</div>
            <div class="cp-mover-meta">
              <span class="cp-mover-cat">${escapeHtml(countryName(m.countryCode))}</span>
              <span class="cp-mover-retailer">${escapeHtml(`${m.unit} · ${m.markets} ${t('components.consumerPrices.movers.markets')} · ${m.date}`)}</span>
            </div>
            <div class="cp-mover-pct">${fmtPercent(m.wowPct)}</div>
          </div>`).join('') || `<div class="cp-empty-col">${escapeHtml(t('components.consumerPrices.movers.none'))}</div>`}
      </div>`;

    return `
      <div class="cp-movers-grid">
        ${column(risers, 'up', t('components.consumerPrices.movers.rising'))}
        ${column(fallers, 'down', t('components.consumerPrices.movers.falling'))}
      </div>
      <div class="cp-global-hint">${escapeHtml(t('components.consumerPrices.movers.note'))}</div>
    `;
  }

  private renderEmptyState(msg: string, retry = false): string {
    const button = retry
      ? `<button type="button" class="panel-tab" data-retry>${escapeHtml(t('common.retry'))}</button>`
      : '';
    return `<div class="cp-empty-state">${escapeHtml(msg)} ${button}</div>`;
  }
}
