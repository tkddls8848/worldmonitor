import css from '@/styles/world-lens-workbench.css?inline';
import { SCENARIO_TEMPLATES } from '@/config/scenario-templates';
import { CHOKEPOINT_REGISTRY } from '@/config/chokepoint-registry';
import { COMPARE_COLORS, LENS_NO_DATA, lensPalette, lensStep, swatchText } from '@/config/world-lens-palette';
import { LENS_SCENARIO_LABELS, WORLD_LENS_LABELS } from '@/config/world-lens-labels';
import {
  lensBaseline, lensChanges, lensMovers, loadCountryLensProfile, loadEventExposure, loadWorldLenses,
  type CountryLensSeries, type EventExposureSelector, type GetCountryLensProfileResponse, type GetEventExposureResponse,
  type GetWorldLensesResponse, type LensCountryValue, type LensDefinition, type LensHorizon,
} from '@/services/world-lenses';
import { countryName } from '@/services/world-overview-view';
import { getCurrentTheme } from '@/utils/theme-manager';
import { safeStorageGet, safeStorageSet } from '@/utils/safe-storage';
import type { WorldMapView } from '@/types/world-overview';
import { lensChangeClass, lensChangeThresholds, lensClassCuts, lensScaleFor } from '../../../shared/world-lens-scales';
import { battleButton, battleNode as node } from './BattleMapChrome';
import type { LensMapAnnotation } from './BattleMapOverlay';

const INITIAL_LENS = 'pressure';
const NO_COMPARISONS: readonly string[] = [];
const OVERLAY_KEY = 'worldmonitor-lens-impact-overlay';
const LENS_KEY = 'worldmonitor-workbench-lens';
const NUMBER = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 2 });
const GPR_NUMBER = new Intl.NumberFormat('ko-KR', { maximumFractionDigits: 4 });
const SLOT_LABELS = ['①', '②', '③'];
const COMPARE_SCENARIOS = ['hormuz-tanker-blockade', 'taiwan-strait-full-closure', 'suez-bab-simultaneous'];
const CHOKEPOINT_NAMES: Record<string, string> = {
  hormuz_strait: '호르무즈', taiwan_strait: '대만 해협', suez: '수에즈', bab_el_mandeb: '바브엘만데브',
  panama: '파나마', bosphorus: '보스포루스', dover_strait: '도버 해협',
};
const SOURCE_LABELS: Record<string, string> = {
  conflict: 'UCDP', growth: 'IMF WEO', inflation: 'IMF CPI', debt: 'IMF WEO', trade: '세계은행',
  'fuel-imports': '세계은행', displacement: 'UNHCR', pressure: 'WorldMonitor', cycle: 'OECD CLI', gpr: 'GPR',
  'fx-pressure': 'Currency API', stocks: 'Yahoo Finance', 'news-tension': 'GDELT', industrial: 'NASA OMI',
  advisories: '미국·호주', earthquakes: 'USGS', outbreaks: 'WHO', 'designation-stock': 'OFAC·SEMA',
};
const countryLabel = (code: string) => `${code} ${countryName(code, 'ko')}`;
const lensLabel = (lens: LensDefinition) => WORLD_LENS_LABELS[lens.id]?.name ?? lens.label;
const direction = (lens: LensDefinition) => WORLD_LENS_LABELS[lens.id]?.direction ?? `높을수록 · ${lens.direction}`;
const unitOf = (lens: LensDefinition) => WORLD_LENS_LABELS[lens.id]?.unit ?? lens.unit;
const changeUnit = (lens: LensDefinition) => unitOf(lens).replace(/^%(?: GDP)?$/, '%p');
const rawValue = (row: LensCountryValue, lens: LensDefinition) => row.value === undefined ? '자료 없음'
  : `${(lens.id === 'gpr' ? GPR_NUMBER : NUMBER).format(row.value)} ${WORLD_LENS_LABELS[lens.id]?.unit ?? lens.unit}`;
const observation = (row: LensCountryValue, lens: LensDefinition) =>
  lens.id === 'conflict' && row.value === 0 ? '기록된 사망 없음' : row.period || dataDay(row.asOf);
const percent = (value: number) => `${Math.min(100, Math.max(0, value))}%`;
const dataDay = (ms: number) => ms ? new Date(ms).toISOString().slice(0, 10) : '자료 없음';
const collecting = (count: number) => `기준 데이터 누적 중 (${count}일)`;
const sheetButton = (label: string, action: () => void, selected?: boolean) => {
  const button = battleButton(label, action, 'wl-button');
  if (selected !== undefined) button.setAttribute('aria-pressed', String(selected));
  return button;
};
const compatible = SCENARIO_TEMPLATES.filter(template => template.affectedChokepointIds.length);
type View = 'closed' | 'ranking' | 'profile' | 'compare' | 'scenarios' | 'exposure' | 'time' | 'search';
type Order = 'top' | 'bottom' | 'movers';
type Mode = 'level' | 'change';

function profileChange(series: CountryLensSeries, date: string, horizon: LensHorizon) {
  if (horizon === 7) return series.current?.change7d;
  if (horizon === 30) return series.current?.change30d;
  const prior = series.history.find(point => point.date === lensBaseline(date, horizon))?.value;
  return prior === undefined || series.current?.value === undefined ? undefined : series.current.value - prior;
}

function deltaText(delta: number | undefined) {
  if (delta === undefined) return '—';
  return `${delta > 0 ? '▲ +' : delta < 0 ? '▼ −' : ''}${NUMBER.format(Math.abs(delta))}`;
}

function legendClasses(id: string): string[] {
  const scale = lensScaleFor(id);
  if (!scale) return ['0–<20', '20–<40', '40–<60', '60–<80', '80+'];
  if (scale.kind === 'ordinal') return scale.knots.map(String);
  const cuts = lensClassCuts(scale);
  const [first, ...rest] = cuts.map(value => NUMBER.format(value));
  const top = `${rest[rest.length - 1]}+`;
  if (scale.kind === 'count' && id !== 'pressure') {
    return ['0', ...cuts.map((upper, i) => {
      const lower = cuts[i - 1] ?? 1;
      return lower === upper - 1 ? NUMBER.format(lower) : `${NUMBER.format(lower)}–${NUMBER.format(upper - 1)}`;
    }), top];
  }
  return [
    ...(scale.kind === 'count' ? ['0', `>0–<${first}`] : [`<${first}`]),
    ...rest.map((upper, i) => `${NUMBER.format(cuts[i]!)}–<${upper}`), top,
  ];
}

function changeClasses(id: string): string[] {
  const [inner, outer] = lensChangeThresholds(id).map(value => NUMBER.format(value));
  return [`≤−${outer}`, `(−${outer}, −${inner}]`, `(−${inner}, +${inner})`, `[+${inner}, +${outer})`, `≥+${outer}`];
}

function overlayPreferences(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(sessionStorage.getItem(OVERLAY_KEY) ?? '{}');
    if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).filter((entry): entry is [string, boolean] => typeof entry[1] === 'boolean'));
  } catch { /* session storage unavailable */ }
  return {};
}

function sourceLinks(sources: LensDefinition['sources']) {
  const list = node('ul', 'wl-sources');
  for (const source of sources) {
    const item = node('li', '');
    try {
      const url = new URL(source.url, location.origin);
      if (!['https:', 'http:'].includes(url.protocol)) continue;
      const link = node('a', '', source.name);
      link.href = url.href;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      item.append(link);
      list.append(item);
    } catch { /* invalid source URL */ }
  }
  return list;
}

interface WorkbenchActions {
  selectCountry(code: string): void;
  closeDetails(): void;
  onMapChange(): void;
  impactChanged(): void;
  compareLinks(countries: readonly string[]): HTMLElement[];
}

export class WorldLensWorkbench {
  readonly switcher = node('div', 'wl-switcher');
  readonly dock = node('div', 'wl-dock');
  readonly panel = node('aside', 'wl-panel');
  readonly legend = node('details', 'wl-legend');
  readonly profile = node('section', 'wl-profile');
  readonly banner = node('div', 'wl-exposure-banner');
  readonly tooltip = node('div', 'wl-tooltip');
  private readonly style = node('style', '', css);
  private readonly controls = node('div', 'wl-controls');
  private readonly timeline = node('div', 'wl-time');
  private readonly rankTab: HTMLButtonElement;
  private readonly impactButton: HTMLButtonElement;
  private readonly mobileTime: HTMLButtonElement;
  private readonly more: HTMLButtonElement;
  private readonly live = node('span', 'wl-sr-only');
  private readonly legendSummary = node('summary', 'wl-legend-summary');
  private readonly legendBody = node('div', 'wl-legend-body');
  private readonly catalogRow = node('div', 'wl-catalog');
  private readonly levelButton: HTMLButtonElement;
  private readonly changeButton: HTMLButtonElement;
  private readonly coverage = node('div', 'wl-coverage');
  private readonly profileData = new Map<string, Promise<GetCountryLensProfileResponse>>();
  private readonly exposureCache = new Map<string, Promise<GetEventExposureResponse>>();
  private response: GetWorldLensesResponse | null = null;
  private baseline: GetWorldLensesResponse | undefined;
  private changes = new Map<string, number>();
  private lens = INITIAL_LENS;
  private date = '';
  private horizon: LensHorizon = 7;
  private mode: Mode = 'level';
  private order: Order = 'top';
  private view: View = matchMedia('(max-width: 700px)').matches ? 'closed' : 'ranking';
  private fromProfile: View = 'ranking';
  private country: string | null = null;
  private compare = ['KR'];
  private hovered: string | null = null;
  private exposure: GetEventExposureResponse | null = null;
  private exposureSelector: EventExposureSelector | null = null;
  private exposureTitle = '';
  private exposureDisruption: number | null = null;
  private exposureError = false;
  private lensError = false;
  private retryRequest: { lens: string; date: string } | null = null;
  private savedLens = safeStorageGet(LENS_KEY);
  private loading = false;
  private readonly overlay = overlayPreferences();
  private frame = 0;
  private exposureFrame = 0;
  private profileFrame = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private disposed = false;
  private hiddenForDetails = false;
  private rankScroll = 0;
  private includeMissing = false;
  private countryLevels: WorldMapView['countries'] = {};

  constructor(private readonly actions: WorkbenchActions, more: HTMLButtonElement, tools: HTMLElement) {
    this.more = more;
    this.rankTab = sheetButton('순위', () => this.toggleView('ranking'));
    this.impactButton = sheetButton('영향선', () => this.toggleOverlay());
    this.mobileTime = sheetButton('시점', () => this.toggleView('time'));
    const scenarios = sheetButton('시나리오 ▾', () => this.toggleView('scenarios'));
    this.controls.append(this.rankTab, this.impactButton, scenarios, this.mobileTime, this.timeline, more);
    this.dock.append(this.controls, tools);
    this.catalogRow.setAttribute('role', 'radiogroup');
    this.catalogRow.setAttribute('aria-label', '세계 분석 렌즈');
    this.live.setAttribute('role', 'status');
    const mode = node('div', 'wl-mode');
    mode.setAttribute('role', 'group');
    mode.setAttribute('aria-label', '지도 표시 방식');
    this.levelButton = sheetButton('수준', () => this.setMode('level'), true);
    this.changeButton = sheetButton('변화', () => this.setMode('change'), false);
    mode.append(this.levelButton, this.changeButton);
    this.switcher.append(this.style, this.catalogRow, mode, this.coverage, this.live);
    this.legend.append(this.legendSummary, this.legendBody);
    this.panel.setAttribute('aria-label', '세계 분석 워크벤치');
    this.profile.dataset.section = 'lens-profile';
    this.tooltip.hidden = true;
    this.tooltip.setAttribute('aria-hidden', 'true');
    this.render();
  }

  get overlayOn() { return this.overlay[this.lens] ?? this.lens === 'pressure'; }
  get overlayVisible() { return this.overlayOn && !this.date && this.view !== 'exposure'; }

  private get isChangeMap() { return this.mode === 'change' && this.view !== 'exposure'; }
  private get mapLens() { return this.view === 'exposure' ? 'exposure' : this.isChangeMap ? 'change' : this.lens; }

  private get scenario() {
    if (!this.exposureSelector || !('templateId' in this.exposureSelector)) return undefined;
    const id = this.exposureSelector.templateId;
    return compatible.find(template => template.id === id);
  }

  private get exposureScale() {
    const scenario = this.scenario;
    return scenario && this.exposureDisruption !== null ? this.exposureDisruption / scenario.disruptionPct : 1;
  }

  mapView(): Pick<WorldMapView, 'countries' | 'lens' | 'date'> {
    return {
      date: this.response?.date ?? '',
      countries: this.countryLevels,
      lens: { id: this.mapLens,
        compare: this.view === 'compare' ? this.compare : NO_COMPARISONS, hovered: this.hovered },
    };
  }

  annotations(center: (code: string) => [number, number] | null): LensMapAnnotation[] {
    const theme = getCurrentTheme();
    if (this.view === 'compare' && this.compare.length > 1) return this.compare.flatMap((code, i) => {
      const at = center(code);
      return at ? [{ at, label: SLOT_LABELS[i]!, color: COMPARE_COLORS[theme][i]! }] : [];
    });
    if (this.view !== 'exposure' || !this.exposureSelector || !('templateId' in this.exposureSelector)) return [];
    const ids = this.scenario?.affectedChokepointIds;
    const exposed = this.exposure?.countries.filter(row => row.value > 0).sort((a, b) => b.value - a.value).slice(0, 8) ?? [];
    return CHOKEPOINT_REGISTRY.filter(point => ids?.includes(point.id)).map(point => ({
      at: [point.lon, point.lat],
      color: lensPalette('exposure', theme).accent,
      label: `◆ ${CHOKEPOINT_NAMES[point.id] ?? point.displayName}`,
      targets: exposed.flatMap(row => {
        const at = center(row.country);
        return at && row.components.some(part => part.id.endsWith(`:${point.id}`) && part.value > 0) ? [at] : [];
      }),
    }));
  }

  hoverCountry(point?: { code: string; x: number; y: number }): void {
    if (!point) {
      if (!this.tooltip.hidden) this.tooltip.hidden = true;
      return;
    }
    const country = countryLabel(point.code);
    const definition = this.definition;
    const reading = this.response?.countries.find(row => row.country === point.code);
    const exposure = this.exposure?.countries.find(row => row.country === point.code);
    if (this.view === 'exposure') {
      this.tooltip.textContent = `${country} · ${exposure ? `${NUMBER.format(exposure.value * this.exposureScale)}점 · ${dataDay(exposure.asOf)}` : '노출 근거 없음'}`;
    } else {
      this.tooltip.textContent = `${country} · ${definition && reading?.value !== undefined
        ? `${rawValue(reading, definition)} · ${observation(reading, definition)}${this.isChangeMap ? ` · ${this.countryChange(point.code, definition)}` : ''}`
        : '자료 없음'}`;
    }
    this.tooltip.style.setProperty('--wl-x', `${Math.round(point.x)}px`);
    this.tooltip.style.setProperty('--wl-y', `${Math.round(point.y)}px`);
    this.tooltip.hidden = false;
  }

  private updateMap(): void {
    const rows = this.view === 'exposure'
      ? this.exposure?.countries.map(row => [row.country, row.asOf ? lensStep(row.value * this.exposureScale) : null] as const)
      : this.response?.countries.map(row => {
        const delta = this.changes.get(row.country);
        const level = this.isChangeMap
          ? delta === undefined ? null : lensChangeClass(this.lens, delta)
          : row.display === undefined ? null : lensStep(row.display);
        return [row.country, level] as const;
      });
    this.countryLevels = Object.fromEntries((rows ?? []).map(([iso2, level]) => [
      iso2, { iso2, level, unrestOutline: false, blocIds: [] },
    ]));
    this.actions.impactChanged();
  }

  private setMode(mode: Mode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.rankScroll = 0;
    if (this.mode === 'change' && this.horizon === 90) this.horizon = 7;
    if (this.response) this.changes = lensChanges(this.response, this.horizon, this.baseline);
    this.tooltip.hidden = true;
    this.render();
    this.updateMap();
  }

  private countryChange(code: string, lens: LensDefinition): string {
    const delta = this.changes.get(code);
    return delta === undefined ? '비교 기준 없음' : `${deltaText(delta)} ${changeUnit(lens)}`;
  }

  refresh(): void {
    if (!this.loading && !this.date) {
      this.exposureCache.clear();
      void this.load(this.lens, this.date);
    }
  }

  private async load(lens: string, date: string): Promise<void> {
    const frame = ++this.frame;
    this.loading = true;
    this.lensError = false;
    this.render();
    try {
      const response = await loadWorldLenses(lens, date);
      if (this.disposed || frame !== this.frame) return;
      if (!Array.isArray(response.catalog) || !Array.isArray(response.countries) || !Array.isArray(response.availableDates)) {
        throw new Error('Invalid lens response');
      }
      this.lens = response.lens;
      this.date = date;
      this.response = response;
      this.retryRequest = null;
      const saved = this.savedLens;
      this.savedLens = null;
      if (saved && saved !== this.lens && response.catalog.some(entry => entry.id === saved)) {
        this.renderSwitcher();
        void this.load(saved, date);
        return;
      }
      safeStorageSet(LENS_KEY, this.lens);
      this.profileData.clear();
      this.baseline = undefined;
      this.changes = lensChanges(response, this.horizon);
      const definition = this.definition;
      this.live.textContent = `${definition ? lensLabel(definition) : '분석 렌즈'} · ${response.date || '자료 없음'}`;
    } catch {
      if (this.disposed || frame !== this.frame) return;
      this.lensError = true;
      this.retryRequest = { lens, date };
    }
    this.loading = false;
    this.render();
    this.updateMap();
    void this.loadBaseline();
  }

  private async loadBaseline(): Promise<void> {
    const response = this.response;
    if (!response || this.horizon !== 90 || !response.availableDates.includes(lensBaseline(response.date, 90))) return;
    try {
      const baseline = await loadWorldLenses(response.lens, lensBaseline(response.date, 90));
      if (this.disposed || this.response !== response || this.horizon !== 90) return;
      this.baseline = baseline;
      this.changes = lensChanges(response, 90, baseline);
      this.renderPanel();
    } catch {
      if (!this.disposed && this.response === response && this.horizon === 90) this.renderPanel();
    }
  }

  private chooseLens(id: string): void {
    if (id === this.lens && this.view !== 'exposure' && !this.loading) return;
    if (this.view === 'exposure') this.setView('ranking');
    this.rankScroll = 0;
    this.includeMissing = false;
    void this.load(id, this.date);
  }

  selectLensKey(key: string): void {
    const index = key === '0' ? 9 : Number(key) - 1;
    const id = (this.catalogRow.children[index] as HTMLElement | undefined)?.dataset.lensId;
    if (id) this.chooseLens(id);
  }

  toggleOverlay(): void {
    if (this.date || this.view === 'exposure') return;
    this.overlay[this.lens] = !this.overlayOn;
    try { sessionStorage.setItem(OVERLAY_KEY, JSON.stringify(this.overlay)); } catch { /* session storage unavailable */ }
    this.renderControls();
    this.actions.impactChanged();
  }

  themeChanged(): void { this.render(); }

  destroy(): void {
    this.disposed = true;
    this.stopPlayback();
    for (const element of [this.switcher, this.dock, this.panel, this.legend, this.banner, this.tooltip]) element.remove();
  }

  showProfile(code: string): void {
    if (this.view !== 'profile') this.fromProfile = this.view;
    this.country = code;
    this.setView('profile');
  }

  returnFromProfile(): void {
    if (this.view === 'profile') this.setView(this.fromProfile);
  }

  hideForDetails(hide: boolean): void {
    if (hide === this.hiddenForDetails) return;
    this.hiddenForDetails = hide;
    this.renderPanel();
  }

  openSearch(): void {
    this.toggleView('search', false);
    this.panel.querySelector('input')?.focus();
  }

  addCompare(code: string): void {
    if (this.compare.includes(code)) return;
    if (this.compare.length >= 3) { this.live.textContent = '비교 국가는 최대 3개입니다.'; return; }
    this.compare = [...this.compare, code];
    if (this.compare.length > 1) this.toggleView('compare', false);
    else this.render();
  }

  private toggleCompare(code: string): void {
    if (this.compare.includes(code)) {
      this.compare = this.compare.filter(item => item !== code);
      this.render();
      this.updateMap();
    } else this.addCompare(code);
  }

  private toggleView(view: View, toggle = true): void {
    if (this.view === 'profile' || this.hiddenForDetails) this.actions.closeDetails();
    this.setView(toggle && this.view === view ? 'closed' : view);
    if (this.view === view) this.panel.querySelector<HTMLElement>('header button')?.focus({ preventScroll: true });
  }

  private setView(view: View): void {
    const wasExposure = this.view === 'exposure';
    const wasCompare = this.view === 'compare';
    this.view = view;
    this.hiddenForDetails = false;
    this.hovered = null;
    this.hoverCountry();
    this.render();
    if (wasExposure !== (view === 'exposure') || wasCompare !== (view === 'compare')) this.updateMap();
    else this.actions.onMapChange();
  }

  escape(): boolean {
    if (this.view === 'closed' || this.view === 'profile') return false;
    this.setView(this.view === 'ranking' ? 'closed' : 'ranking');
    this.rankTab.focus();
    return true;
  }

  stepDate(delta: number): void {
    const dates = this.response?.availableDates ?? [];
    const index = dates.indexOf(this.response?.date ?? '') + delta;
    if (dates[index]) this.goToDate(index);
  }

  stepFromKeyboard(delta: number): void {
    this.stopPlayback();
    this.stepDate(delta);
  }

  private goToDate(index: number): void {
    const dates = this.response?.availableDates ?? [];
    const date = dates[index];
    if (date) void this.load(this.lens, index === dates.length - 1 ? '' : date);
  }

  private stopPlayback(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  private play(): void {
    if (this.timer !== undefined) {
      this.stopPlayback();
      this.renderControls();
      return;
    }
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const dates = this.response?.availableDates ?? [];
    if (dates.length < 2) return;
    if (!this.date) this.goToDate(0);
    this.timer = setInterval(() => {
      if (this.loading) return;
      if (!this.date) { this.stopPlayback(); this.renderControls(); }
      else this.stepDate(1);
    }, 1200);
    this.renderControls();
  }

  suspend(): void { this.stopPlayback(); this.renderControls(); }

  showExposure(selector: EventExposureSelector, title: string): void {
    this.actions.closeDetails();
    this.exposure = null;
    this.exposureError = false;
    this.exposureSelector = selector;
    this.exposureDisruption = null;
    this.exposureTitle = title;
    this.setView('exposure');
    const frame = ++this.exposureFrame;
    void this.fetchExposure(selector).then(result => {
      if (this.disposed || this.exposureFrame !== frame) return;
      this.exposure = result;
      if (this.view !== 'exposure') return;
      this.render();
      this.updateMap();
    }).catch(() => {
      if (this.disposed || this.exposureFrame !== frame) return;
      this.exposureError = true;
      if (this.view === 'exposure') this.render();
    });
  }

  private fetchExposure(selector: EventExposureSelector) {
    const key = JSON.stringify(selector);
    let result = this.exposureCache.get(key);
    if (!result) {
      result = loadEventExposure(selector).catch(error => {
        this.exposureCache.delete(key);
        throw error;
      });
      this.exposureCache.set(key, result);
    }
    return result;
  }

  private get definition() { return this.response?.catalog.find(item => item.id === this.lens); }

  private get latestObservation() {
    const dates = (this.response?.countries ?? []).filter(row => row.asOf > 0).map(row => row.asOf);
    return dates.length ? dataDay(Math.max(...dates)) : '자료 없음';
  }

  private render(): void {
    this.renderSwitcher();
    this.renderControls();
    this.renderLegend();
    this.renderPanel();
    if (this.view === 'profile' && this.country) void this.renderProfile(this.country);
  }

  private renderSwitcher(): void {
    this.switcher.dataset.lens = this.lens;
    this.switcher.dataset.mode = this.mode;
    this.levelButton.setAttribute('aria-pressed', String(this.mode === 'level'));
    this.changeButton.setAttribute('aria-pressed', String(this.mode === 'change'));
    this.levelButton.disabled = this.changeButton.disabled = this.view === 'exposure' || !this.response;
    this.switcher.setAttribute('aria-busy', String(this.loading));
    const theme = getCurrentTheme();
    const focused = (document.activeElement as HTMLElement | null)?.dataset.lensId;
    const catalog = this.response?.catalog ?? [];
    const priority = new Map([['pressure', 0], ['conflict', 1]]);
    const ordered = [...catalog].sort((a, b) => (priority.get(a.id) ?? 2) - (priority.get(b.id) ?? 2));
    // The catalog defines membership and labels for unknown IDs.
    const buttons = ordered.map((lens, index) => {
      const button = sheetButton(`${lensLabel(lens)}${lens.partial ? ' ◐' : ''}`, () => this.chooseLens(lens.id));
      button.dataset.lensId = lens.id;
      button.setAttribute('role', 'radio');
      if (lens.partial) button.setAttribute('aria-label', `${lensLabel(lens)} · 부분 집계`);
      button.setAttribute('aria-checked', String(lens.id === this.lens));
      button.tabIndex = lens.id === this.lens ? 0 : -1;
      button.style.setProperty('--wl-lens', lensPalette(lens.id, theme).accent);
      button.title = `${direction(lens)} · ${lens.coverage}개국${lens.partial ? ' · 부분 집계' : ''} · ${(index + 1) % 10}`;
      button.addEventListener('keydown', event => {
        if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
        event.preventDefault();
        const at = ordered.indexOf(lens);
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? ordered.length - 1
          : (at + (event.key === 'ArrowRight' ? 1 : -1) + ordered.length) % ordered.length;
        const radio = this.catalogRow.children[next] as HTMLButtonElement | undefined;
        radio?.focus();
        radio?.click();
      });
      return button;
    });
    const scroll = this.catalogRow.scrollLeft;
    this.catalogRow.replaceChildren(...(buttons.length ? buttons : [node('span', 'wl-muted', '분석 렌즈 불러오는 중')]));
    this.catalogRow.scrollLeft = scroll;
    if (focused) buttons.find(button => button.dataset.lensId === focused)?.focus({ preventScroll: true });
    this.coverage.textContent = this.definition
      ? `${this.isChangeMap ? this.changes.size : this.definition.coverage}개국${this.definition.partial ? ' · 부분' : ''} · ${this.response?.date || '자료 없음'}` : '';
  }

  private renderControls(): void {
    this.dock.dataset.archive = String(Boolean(this.date));
    this.rankTab.setAttribute('aria-expanded', String(this.view === 'ranking'));
    this.impactButton.setAttribute('aria-pressed', String(this.overlayOn));
    this.impactButton.disabled = Boolean(this.date) || this.view === 'exposure';
    this.impactButton.title = this.impactButton.disabled ? '최신 렌즈에서 영향선을 표시합니다' : '영향선 표시 전환 (L)';
    this.mobileTime.textContent = this.response?.date.slice(5) || '시점';
    this.more.classList.add('wl-more');
    this.renderTimeline(this.timeline);
  }

  private renderTimeline(target: HTMLElement): void {
    const dates = this.response?.availableDates ?? [];
    const index = Math.max(0, dates.indexOf(this.response?.date ?? ''));
    const change = (days: LensHorizon) => {
      this.horizon = days;
      if (this.response) this.changes = lensChanges(this.response, days, this.baseline);
      this.render();
      if (this.isChangeMap) this.updateMap();
      void this.loadBaseline();
    };
    const period = node('div', 'wl-period');
    const horizons: readonly LensHorizon[] = this.isChangeMap ? [7, 30] : [7, 30, 90];
    for (const days of horizons) period.append(sheetButton(`${days}일`, () => change(days), days === this.horizon));
    const date = node('input', 'wl-date');
    date.type = 'date';
    date.setAttribute('aria-label', '보관 날짜 선택');
    date.value = dates[index] ?? '';
    date.min = dates[0] ?? '';
    date.max = dates[dates.length - 1] ?? '';
    date.disabled = dates.length < 2;
    date.title = this.date ? '과거 시점' : '최신 스냅샷';
    date.addEventListener('change', () => {
      const chosen = dates.indexOf(date.value);
      if (chosen < 0) {
        this.live.textContent = '선택한 날짜에 보관된 자료가 없습니다.';
        date.setCustomValidity(this.live.textContent);
        date.reportValidity();
        date.value = dates[index] ?? '';
        date.setCustomValidity('');
        return;
      }
      this.stopPlayback();
      this.goToDate(chosen);
    });
    const input = node('input', 'wl-slider');
    input.type = 'range';
    input.min = '0';
    input.max = String(Math.max(0, dates.length - 1));
    input.value = String(index);
    input.disabled = dates.length < 2;
    input.setAttribute('aria-label', '렌즈 보관 시점');
    input.setAttribute('aria-valuetext', dates[index] ?? '자료 없음');
    input.addEventListener('input', () => {
      this.stopPlayback();
      date.value = dates[Number(input.value)] ?? '';
      input.setAttribute('aria-valuetext', date.value);
    });
    input.addEventListener('change', () => this.goToDate(Number(input.value)));
    const play = sheetButton(this.timer === undefined ? '▶' : 'Ⅱ', () => this.play());
    play.setAttribute('aria-label', this.timer === undefined ? '시점 재생' : '시점 일시정지');
    play.disabled = dates.length < 2 || matchMedia('(prefers-reduced-motion: reduce)').matches;
    const previous = sheetButton('‹', () => { this.stopPlayback(); this.stepDate(-1); });
    previous.setAttribute('aria-label', '이전 보관일');
    previous.disabled = index === 0;
    const next = sheetButton('›', () => { this.stopPlayback(); this.stepDate(1); });
    next.setAttribute('aria-label', '다음 보관일');
    next.disabled = index >= dates.length - 1;
    target.replaceChildren(play, previous, input, next);
    if (this.date) target.append(node('span', 'wl-archive-tag', '과거 시점'));
    target.append(date);
    if (this.date) target.append(sheetButton('최신으로', () => { this.stopPlayback(); void this.load(this.lens, ''); }));
    const collected = dates.filter(day => day <= (this.response?.date ?? '')).length;
    if (collected < 8 && !this.changes.size) target.append(node('small', 'wl-accumulating', collecting(collected)));
    target.append(period);
  }

  private renderLegend(): void {
    const definition = this.definition;
    const id = this.mapLens;
    const theme = getCurrentTheme();
    const { steps } = lensPalette(id, theme);
    const title = id === 'exposure' ? '노출도 · 높을수록 노출이 큼' : definition
      ? `${lensLabel(definition)} · ${this.isChangeMap ? `${this.horizon}일 변화` : direction(definition)}` : '세계 분석 렌즈';
    const scale = node('span', 'wl-scale');
    const labels = this.isChangeMap ? changeClasses(this.lens) : legendClasses(id);
    for (const [i, color] of steps.entries()) {
      const swatch = node('span', '', labels[i]);
      swatch.style.setProperty('--wl-swatch', color);
      swatch.style.color = swatchText(color);
      scale.append(swatch);
    }
    const missing = node('span', 'wl-missing-key', this.isChangeMap ? '자료 또는 비교 기준 없음' : '자료 없음');
    missing.style.setProperty('--wl-swatch', LENS_NO_DATA[theme]);
    scale.append(missing);
    const unit = id === 'exposure' ? '점' : definition && (this.isChangeMap ? changeUnit(definition) : unitOf(definition));
    this.legendSummary.replaceChildren(node('strong', '', title));
    if (unit) this.legendSummary.append(node('span', 'wl-scale-unit', ` · ${unit}`));
    this.legendSummary.append(scale);
    if (id === 'exposure') {
      this.legendBody.replaceChildren(node('p', '', '0–100 색 구간 · 링크 강도 또는 시나리오 추정 노출 점수. 지도는 양의 노출 근거가 있는 국가를 강조합니다.'));
    } else if (definition) {
      this.legendBody.replaceChildren(
        node('p', '', `${this.isChangeMap ? this.changes.size : definition.coverage}개국${definition.partial ? ' · ◐ 부분 집계' : ''} · 최신 자료 기준 ${this.latestObservation}`),
        node('p', '', this.isChangeMap ? '현재 지표에서 비교 시점의 같은 지표를 뺀 값입니다. 파랑은 감소, 주황은 증가입니다.'
          : '색 구간은 고정된 원시값을 기준으로 합니다. 원시값이 같으면 순위도 같습니다.'),
        node('p', '', `${WORLD_LENS_LABELS[this.lens]?.method ?? definition.method} · 단위 ${unitOf(definition)}`),
        sourceLinks(definition.sources),
      );
    }
    this.legend.style.borderTopColor = lensPalette(id, theme).accent;
    this.banner.hidden = id !== 'exposure';
    if (!this.banner.hidden) {
      const scenario = this.scenario;
      this.banner.replaceChildren(node('strong', '', this.exposureTitle));
      if (scenario) {
        const scale = node('span', 'wl-disruption');
        scale.setAttribute('aria-label', '가정 차단율');
        for (const rate of [50, 80, 100]) scale.append(sheetButton(`${rate}%`, () => {
          this.exposureDisruption = rate;
          this.renderLegend();
          this.renderExposure();
          this.updateMap();
          this.banner.querySelector<HTMLElement>('[aria-pressed="true"]')?.focus();
        }, (this.exposureDisruption ?? scenario.disruptionPct) === rate));
        this.banner.append(scale);
      }
      this.banner.append(sheetButton('노출 종료 ×', () => this.setView('ranking')));
    }
  }

  private header(title: string, ...actions: HTMLElement[]) {
    const header = node('header', 'wl-panel-header');
    const close = sheetButton(this.view === 'ranking' ? '›' : '×', () => {
      this.setView(this.view === 'ranking' ? 'closed' : 'ranking');
      (this.view === 'closed' ? this.rankTab : this.panel.querySelector<HTMLElement>('header button'))?.focus();
    });
    close.setAttribute('aria-label', this.view === 'ranking' ? '순위 접기' : '닫기');
    header.append(node('h2', '', title), ...actions, close);
    return header;
  }

  private renderPanel(): void {
    this.panel.dataset.view = this.view;
    this.panel.hidden = this.hiddenForDetails || this.view === 'closed' || this.view === 'profile';
    if (this.panel.hidden) return;
    if (this.view === 'compare') { void this.renderCompare(); return; }
    if (this.view === 'exposure') { this.renderExposure(); return; }
    if (this.view === 'scenarios') { this.renderScenarios(); return; }
    if (this.view === 'search') { this.renderSearch(); return; }
    if (this.view === 'time') {
      const timeline = node('div', 'wl-time-sheet');
      this.renderTimeline(timeline);
      this.panel.replaceChildren(this.header('시점'), timeline);
      return;
    }
    this.renderRanking();
  }

  private renderRanking(): void {
    const definition = this.definition;
    const active = document.activeElement;
    const priorList = this.panel.querySelector('.wl-rank-list');
    if (priorList) this.rankScroll = priorList.scrollTop;
    const compare = sheetButton(`비교 · ${this.compare.length}/3`, () => this.toggleView('compare'));
    const header = this.header(definition ? `${lensLabel(definition)} 순위` : '렌즈 순위', compare);
    this.panel.replaceChildren(header);
    if (this.lensError) {
      this.panel.append(this.note('렌즈 자료를 불러오지 못했습니다.'), sheetButton('다시 시도', () => {
        const request = this.retryRequest;
        if (request) void this.load(request.lens, request.date);
      }));
    }
    if (!definition || !this.response) {
      if (!this.lensError) this.panel.append(this.note('분석 자료 불러오는 중'));
      return;
    }
    const { date, availableDates, countries } = this.response;
    const rankMeta = node('p', 'wl-panel-meta', `${definition.coverage}개국${definition.partial ? ' · ◐ 부분' : ''} · ${direction(definition)}`);
    if (definition.coverage) rankMeta.append(node('small', 'wl-data-date', `최근 자료 기준 ${this.latestObservation}`));
    const order = node('div', 'wl-order');
    for (const [key, name] of [['top', '상위'], ['bottom', '하위'], ['movers', '급변']] as const) {
      order.append(sheetButton(name, () => {
        this.order = key;
        const list = this.panel.querySelector('.wl-rank-list');
        if (list) list.scrollTop = 0;
        this.renderRanking();
        this.panel.querySelector<HTMLButtonElement>('.wl-order [aria-pressed="true"]')?.focus();
      }, this.order === key));
    }
    const measured = countries.filter(row => row.value !== undefined);
    const missing = countries.filter(row => row.value === undefined);
    const movers = lensMovers(measured, this.changes);
    const headline = node('div', 'wl-movers');
    headline.append(node('h3', '', `급변 · ${this.horizon}일`));
    if (!this.changes.size) {
      headline.append(this.note('비교 기준 없음'));
      if (!availableDates.includes(lensBaseline(date, this.horizon))) headline.append(this.note(collecting(availableDates.filter(day => day <= date).length)));
    }
    else if (!movers.length) headline.append(this.note('비교 가능한 지표의 변동 없음'));
    else if (this.order !== 'movers') headline.append(...movers.slice(0, 3).map(row => this.rankingRow(row, definition, true)));
    const kr = countries.find(row => row.country === 'KR');
    const pinned = node('div', 'wl-pinned');
    if (kr) pinned.append(this.rankingRow(kr, definition, false, true));
    const list = node('div', 'wl-rank-list');
    const comparable = this.isChangeMap ? measured.filter(row => this.changes.has(row.country)) : measured;
    const rows = this.order === 'movers' ? movers : this.isChangeMap
      ? comparable.sort((a, b) => (this.order === 'bottom' ? 1 : -1) * (this.changes.get(a.country)! - this.changes.get(b.country)!) || a.country.localeCompare(b.country))
      : this.order === 'bottom' ? [...measured].sort((a, b) => a.value! - b.value! || a.country.localeCompare(b.country)) : measured;
    list.append(...rows.map(row => this.rankingRow(row, definition, this.order === 'movers')));
    if (missing.length) {
      const disclosure = node('details', 'wl-missing');
      disclosure.open = this.includeMissing;
      const contents = node('div', 'wl-missing-rows');
      const syncContents = () => {
        if (!disclosure.open) contents.replaceChildren();
        else if (!contents.childElementCount) contents.append(...missing.map(row => this.rankingRow(row, definition)));
      };
      disclosure.addEventListener('toggle', () => {
        if (!disclosure.isConnected) return;
        this.includeMissing = disclosure.open;
        syncContents();
      });
      syncContents();
      disclosure.append(node('summary', '', `자료 없음 ${missing.length}개국`), contents);
      list.append(disclosure);
    }
    if (!date) list.prepend(this.note('아직 게시된 렌즈 스냅샷이 없습니다.'));
    this.panel.append(rankMeta, order, headline, pinned, list);
    list.scrollTop = this.rankScroll;
    if (active instanceof HTMLButtonElement && active.dataset.country) {
      [...list.querySelectorAll<HTMLButtonElement>('button[data-country]')]
        .find(button => button.dataset.country === active.dataset.country && button.dataset.action === active.dataset.action)?.focus({ preventScroll: true });
    }
  }

  private rankingRow(row: LensCountryValue, lens: LensDefinition, showMover = false, pinned = false) {
    const entry = node('div', 'wl-ranking-row');
    const button = sheetButton('', () => this.actions.selectCountry(row.country));
    button.dataset.country = row.country;
    button.title = `${countryLabel(row.country)} · ${rawValue(row, lens)}${row.asOf ? ` · ${observation(row, lens)}` : ''}`;
    button.append(node('span', 'wl-row-rank', pinned ? '★' : this.isChangeMap ? '—' : String(row.rank ?? '—')),
      node('span', 'wl-row-name', countryLabel(row.country)));
    const delta = this.changes.get(row.country);
    if (row.value === undefined) button.append(node('small', 'wl-muted', '자료 없음'));
    else {
      button.append(node('strong', 'wl-score', rawValue(row, lens)));
      if (lens.id === 'conflict' && row.value === 0) button.append(node('small', 'wl-muted', observation(row, lens)));
      if (delta !== undefined || this.isChangeMap) button.append(node('small', 'wl-delta', this.countryChange(row.country, lens)));
      else if (pinned && row.rank !== undefined) button.append(node('small', 'wl-muted', `#${row.rank}`));
    }
    if (showMover && delta) {
      const spark = node('span', 'wl-slope');
      spark.dataset.rising = String(delta > 0);
      spark.setAttribute('aria-hidden', 'true');
      button.append(spark);
    }
    const add = sheetButton(this.compare.includes(row.country) ? '✓' : '+', () => this.toggleCompare(row.country));
    add.dataset.country = row.country;
    add.dataset.action = 'compare';
    add.classList.add('wl-add');
    add.setAttribute('aria-label', `${countryLabel(row.country)} 비교${this.compare.includes(row.country) ? '에서 빼기' : '에 추가'}`);
    add.disabled = this.compare.length >= 3 && !this.compare.includes(row.country);
    entry.append(button, add);
    const highlight = (country: string | null) => {
      if (this.hovered === country) return;
      this.hovered = country;
      this.actions.onMapChange();
    };
    button.addEventListener('pointerenter', () => highlight(row.country));
    button.addEventListener('pointerleave', () => highlight(null));
    button.addEventListener('focus', () => highlight(row.country));
    button.addEventListener('blur', () => highlight(null));
    return entry;
  }

  private track(id: string, values: Array<number | undefined>, compare = false) {
    const track = node('span', 'wl-track');
    const theme = getCurrentTheme();
    const palette = lensPalette(id, theme);
    const center = lensScaleFor(id)?.kind === 'diverging' ? 50 : 0;
    if (center) track.append(node('i', 'wl-midpoint'));
    for (const [i, value] of values.entries()) {
      if (value === undefined) continue;
      const bar = node('i', compare ? 'wl-dot' : 'wl-bar', compare ? SLOT_LABELS[i] : undefined);
      bar.style.left = percent(compare ? value : Math.min(center, value));
      if (!compare) bar.style.width = percent(Math.abs(value - center));
      else bar.style.marginTop = `${[0, -11, 11][i] ?? 0}px`;
      bar.style.background = compare ? COMPARE_COLORS[theme][i]! : palette.steps[lensStep(value)]!;
      track.append(bar);
    }
    return track;
  }

  private note(message: string) { return node('p', 'wl-note', message); }

  private profiles(countries: readonly string[]) {
    const date = this.response?.date || this.date;
    const key = `${date}:${countries.join(',')}`;
    let result = this.profileData.get(key);
    if (!result) {
      result = loadCountryLensProfile(countries, date).catch(error => {
        this.profileData.delete(key);
        throw error;
      });
      this.profileData.set(key, result);
    }
    return result;
  }

  private async renderProfile(country: string): Promise<void> {
    const frame = ++this.profileFrame;
    const nav = node('nav', 'wl-profile-nav');
    const back = this.fromProfile === 'compare' ? '비교' : this.fromProfile === 'exposure' ? '노출 순위' : '순위';
    nav.append(sheetButton(`← ${back}로`, () => {
      this.actions.closeDetails();
      if (this.view === 'closed') this.setView('ranking');
      this.panel.querySelector<HTMLElement>('header button')?.focus();
    }), sheetButton(this.compare.includes(country) ? '비교 담김 ✓' : '+ 비교에 추가', () => this.toggleCompare(country)));
    const list = node('div', 'wl-profile-list');
    const title = node('h3', '', '전 렌즈 프로파일');
    this.profile.replaceChildren(nav, title, this.note('│ 성장률 0% · 경기선행지수 100'), list);
    list.append(this.note('국가 지표 불러오는 중'));
    try {
      const result = await this.profiles([country]);
      if (this.disposed || frame !== this.profileFrame) return;
      const byId = new Map(result.profiles[0]?.lenses.map(series => [series.lens, series]));
      list.replaceChildren(...result.catalog.map(lens => {
        const series = byId.get(lens.id);
        const row = series?.current;
        const button = sheetButton('', () => this.chooseLens(lens.id), lens.id === this.lens);
        button.classList.add('wl-profile-row');
        button.append(node('strong', '', `${lensLabel(lens)}${lens.partial ? ' ◐' : ''}`));
        if (!row || row.value === undefined) button.append(node('span', 'wl-muted', '자료 없음'));
        else {
          button.append(node('strong', 'wl-score', rawValue(row, lens)), this.track(lens.id, [row.display]));
          const delta = profileChange(series!, result.date, this.horizon);
          const source = SOURCE_LABELS[lens.id] ?? lens.sources[0]?.name;
          button.append(node('small', 'wl-profile-period', [observation(row, lens),
            lens.id === 'conflict' && row.value === 0 ? row.period : undefined,
            source, delta === undefined ? undefined : deltaText(delta)].filter(Boolean).join(' · ')));
          if (lens.id === this.lens) {
            const context = row.rank === undefined ? (lens.id === 'conflict' ? ` · ${observation(row, lens)}` : '')
              : ` · ${row.rank}위`;
            title.textContent = `${lensLabel(lens)} ${rawValue(row, lens)}${context}`;
          }
        }
        button.title = direction(lens);
        return button;
      }));
    } catch {
      if (frame === this.profileFrame && !this.disposed) list.replaceChildren(this.note('국가 지표를 불러오지 못했습니다.'),
        sheetButton('다시 시도', () => void this.renderProfile(country)));
    }
  }

  private async renderCompare(): Promise<void> {
    const selection = this.compare;
    const chips = node('div', 'wl-compare-chips');
    const theme = getCurrentTheme();
    for (const [i, code] of selection.entries()) {
      const chip = sheetButton(`${SLOT_LABELS[i]} ${countryLabel(code)} ×`, () => this.toggleCompare(code));
      chip.style.borderColor = COMPARE_COLORS[theme][i]!;
      chip.setAttribute('aria-label', `${countryLabel(code)} 비교에서 빼기`);
      chips.append(chip);
    }
    const picker = node('select', 'wl-country-picker');
    picker.setAttribute('aria-label', '비교 국가 추가');
    const addOption = (label: string, value: string) => {
      const option = node('option', '', label);
      option.value = value;
      picker.append(option);
    };
    addOption('+ 국가 추가', '');
    const countries = this.response?.countries ?? [];
    const options = countries.filter(row => !selection.includes(row.country))
      .map(row => [row.country, countryName(row.country, 'ko')] as const)
      .sort((a, b) => a[1].localeCompare(b[1], 'ko'));
    for (const [code, name] of options) addOption(`${name} ${code}`, code);
    picker.disabled = selection.length >= 3;
    picker.addEventListener('change', () => { if (picker.value) this.addCompare(picker.value); });
    if (!picker.disabled) chips.append(picker);
    const presets = node('div', 'wl-compare-chips');
    for (const [label, values] of [['한·미·일', ['KR', 'US', 'JP']], ['미·중·독', ['US', 'CN', 'DE']], ['초기화', ['KR']]] as const) {
      presets.append(sheetButton(label, () => { this.compare = [...values]; this.render(); this.updateMap(); }));
    }
    const scroll = node('div', 'wl-compare-scroll');
    this.panel.replaceChildren(this.header('국가 비교', sheetButton('← 순위', () => this.setView('ranking'))), chips, presets, scroll);
    if (selection.length < 2) { scroll.append(this.note('비교할 국가를 1~2개 더 선택하세요.')); return; }
    scroll.append(this.note('비교 자료 불러오는 중'));
    try {
      const result = await this.profiles(selection);
      if (this.disposed || !scroll.isConnected) return;
      const table = node('div', 'wl-matrix');
      const headings = node('div', 'wl-matrix-row');
      headings.append(node('span', '', '렌즈'), node('span', 'wl-muted', '고정 척도'),
        ...selection.map((code, i) => sheetButton(`${SLOT_LABELS[i]} ${code}`, () => this.actions.selectCountry(code))));
      table.append(headings);
      for (const lens of result.catalog) {
        const row = node('div', 'wl-matrix-row');
        const series = result.profiles.map(profile => profile.lenses.find(item => item.lens === lens.id));
        const title = sheetButton(lensLabel(lens), () => this.chooseLens(lens.id), lens.id === this.lens);
        title.title = direction(lens);
        row.append(title, this.track(lens.id, series.map(item => item?.current?.display), true));
        for (const item of series) {
          const one = item?.current;
          const cell = node('span', 'wl-matrix-cell', one?.value === undefined ? '—' : rawValue(one, lens));
          if (one?.value !== undefined && item) cell.append(node('small', '', deltaText(profileChange(item, result.date, this.horizon))));
          row.append(cell);
        }
        table.append(row);
      }
      table.style.setProperty('--wl-columns', String(selection.length));
      const related = this.actions.compareLinks(selection);
      const exposure = node('section', 'wl-compare-exposure');
      exposure.append(node('h3', '', '주요 해협 시나리오 추정'), this.note('노출 자료 불러오는 중'));
      scroll.replaceChildren(table, node('h3', '', '직접 영향선'), ...(related.length ? related : [this.note('포착된 직접 영향선 없음')]), exposure);
      const scenarios = await Promise.allSettled(COMPARE_SCENARIOS.map(templateId => this.fetchExposure({ templateId })));
      if (!scroll.isConnected || this.disposed) return;
      exposure.replaceChildren(node('h3', '', '주요 해협 시나리오 추정'));
      for (const [i, scenario] of scenarios.entries()) {
        const id = COMPARE_SCENARIOS[i]!;
        const row = node('div', 'wl-compare-exposure-row');
        row.append(node('strong', '', LENS_SCENARIO_LABELS[id]));
        for (const code of selection) {
          const reading = scenario.status === 'fulfilled' ? scenario.value.countries.find(item => item.country === code) : undefined;
          row.append(node('small', '', `${code} ${reading ? NUMBER.format(reading.value) : '—'}`));
        }
        exposure.append(row);
      }
    } catch {
      if (scroll.isConnected && !this.disposed) scroll.replaceChildren(this.note('비교 자료를 불러오지 못했습니다.'),
        sheetButton('다시 시도', () => void this.renderCompare()));
    }
  }

  private renderScenarios(): void {
    const options = node('div', 'wl-scenarios');
    for (const template of SCENARIO_TEMPLATES) {
      const label = LENS_SCENARIO_LABELS[template.id] ?? template.name;
      const button = sheetButton(label, () => this.showExposure({ templateId: template.id }, `시나리오 추정 · ${label}`));
      button.disabled = !compatible.includes(template);
      button.append(node('small', '', button.disabled ? '해협 노출 모형 적용 범위 밖'
        : `차단율 ${template.disruptionPct}% · ${template.durationDays}일 가정`));
      options.append(button);
    }
    this.panel.replaceChildren(this.header('시나리오'), options);
  }

  private renderSearch(): void {
    const query = node('input', 'wl-search-input');
    query.type = 'search';
    query.placeholder = '국가명 또는 코드';
    query.setAttribute('aria-label', '국가 검색');
    const results = node('div', 'wl-search-results');
    const countries = (this.response?.countries ?? []).map(({ country }) => ({
      country, name: countryLabel(country), en: countryName(country, 'en').toLocaleLowerCase(),
    }));
    const filter = () => {
      const term = query.value.trim().toLocaleLowerCase();
      const matches = term ? countries.filter(item => item.name.toLocaleLowerCase().includes(term) || item.en.includes(term))
        : countries.filter(item => item.country === 'KR');
      results.replaceChildren(...matches.slice(0, 24).map(({ country, name }) =>
        sheetButton(name, () => this.actions.selectCountry(country))));
      if (!matches.length) results.append(this.note('검색 결과 없음'));
    };
    query.addEventListener('input', filter);
    query.addEventListener('keydown', event => {
      if (event.key === 'Enter') results.querySelector('button')?.click();
      if (event.key === 'ArrowDown') { event.preventDefault(); results.querySelector('button')?.focus(); }
    });
    this.panel.replaceChildren(this.header('국가 검색'), query, results);
    filter();
  }

  private renderExposure(): void {
    const data = this.exposure;
    const list = node('div', 'wl-rank-list');
    const scenario = this.scenario;
    this.panel.replaceChildren(this.header('노출 순위', sheetButton('← 렌즈로', () => this.setView('ranking'))));
    if (!data) {
      this.panel.append(this.note(this.exposureError ? '노출 자료를 불러오지 못했습니다.' : '노출 자료 불러오는 중'));
      if (this.exposureError && this.exposureSelector) this.panel.append(sheetButton('다시 시도',
        () => this.showExposure(this.exposureSelector!, this.exposureTitle)));
      return;
    }
    const measured = data.countries.filter(row => row.value > 0).sort((a, b) => b.value - a.value);
    const summary = node('details', 'wl-exposure-method');
    summary.open = true;
    summary.append(node('summary', '', '노출 산정 기준'), this.note(scenario
      ? 'UN Comtrade 기반 수출입 경로 중첩 점수에 차단율을 적용하고 대상 품목과 요충지 중 최댓값을 표시합니다. 일부 국가는 경로 중첩만 사용합니다. 점선은 추정 노출 관계를 나타냅니다.'
      : '선택한 영향선의 관측 강도를 대상국에 표시합니다. 양자 영향선은 양쪽 국가에 같은 강도를 부여합니다.'),
    sourceLinks(data.sources));
    this.panel.append(node('p', 'wl-panel-meta', `양의 노출 ${measured.length}개국 · 근거 ${data.countriesWithEvidence}/${data.countriesRequested}개국`));
    if (scenario) {
      const disruption = this.exposureDisruption ?? scenario.disruptionPct;
      const cost = this.exposureScale === 1 ? ` · 운송비 충격 가정 ×${scenario.costShockMultiplier.toFixed(2)}` : '';
      this.panel.append(this.note(`차단율 ${disruption}% · ${scenario.durationDays}일 가정${cost}`));
    }
    this.panel.append(summary, list);
    for (const row of measured) {
      const detail = node('details', 'wl-exposure-row');
      const label = node('summary', '', `${countryLabel(row.country)} · ${NUMBER.format(row.value * this.exposureScale)}점${row.partial ? ' ◐' : ''}`);
      detail.append(label, this.note(`자료 기준 ${dataDay(row.asOf)}`));
      for (const component of row.components) {
        const basis = component.basis === 'country_route_fallback' ? '경로만' : scenario ? '교역량 가중' : '관측 영향선';
        detail.append(this.note(`${component.id} · ${NUMBER.format(component.value * this.exposureScale)}점 · ${basis}`));
      }
      detail.append(sheetButton('프로파일 보기', () => this.actions.selectCountry(row.country)));
      list.append(detail);
    }
    if (!measured.length) list.append(this.note('양의 노출 근거가 있는 국가가 없습니다.'));
  }
}
