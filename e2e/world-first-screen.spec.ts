import { expect, test, type Page } from '@playwright/test';
import type { StyleSpecification } from 'maplibre-gl';
import { lensDisplay } from '../shared/world-lens-scales';
import type { LensId } from '../shared/world-lenses';
import { seedAnonymousDashboard } from './bootstrap-request-budget-fixtures';

test.use({ launchOptions: { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] } });

test('mobile Workbench opens ranking, profile, time, and secondary tools in sheets', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openBattleFixture(page);
  const panel = page.locator('.wl-panel');
  await expect(panel).toBeHidden();
  const switcher = page.locator('.wl-switcher');
  await expect(switcher).toHaveAttribute('data-domain', 'economy');
  await expect(switcher).toHaveAttribute('data-lens', 'fx-pressure');
  await expect(switcher).toHaveAttribute('data-mode', 'change');
  await expect(switcher).toHaveAttribute('data-horizon', '30');
  await expect(switcher.getByRole('tab')).toHaveCount(4);
  await expect(switcher.locator('.wl-catalog')).toBeVisible();
  await page.locator('.wl-controls > button').first().click();
  await expect(panel).toHaveAttribute('data-view', 'ranking');
  await expect(panel.locator('.wl-movers')).toContainText('기준 데이터 누적 중: 2개 렌즈');
  const mover = panel.locator('[data-mover="growth:JP"]');
  await mover.click();
  await expect(switcher).toHaveAttribute('data-lens', 'growth');
  await expect(switcher).toHaveAttribute('data-horizon', '7');
  await expect(page.locator('.wfs-country-drawer:not(.bm-link-drawer)')).toHaveAttribute('data-state', 'open');
  await page.keyboard.press('Escape');
  await expect(mover).toBeFocused();
  await panel.getByRole('tab', { name: '순위' }).click();
  const map = await page.locator('#mapContainer').boundingBox();
  const sheet = await panel.boundingBox();
  expect((sheet!.y - map!.y) / 844).toBeGreaterThanOrEqual(0.59);
  await panel.locator('.wl-pinned button[data-country="KR"]').first().click();
  const profile = page.locator('.wfs-country-drawer:not(.bm-link-drawer)');
  await expect(profile).toHaveAttribute('data-state', 'open');
  await expect(profile.locator('.wl-domain-group')).toHaveCount(4);
  await expect(profile.locator('[data-section="korea-economy"]')).toBeAttached();
  await expect(profile).toHaveCSS('width', '390px');
  await page.keyboard.press('Escape');

  const more = page.locator('.bm-more-toggle');
  const tools = page.locator('.bm-more-popover');
  await expect(page.locator('.masthead-bar .wfs-ticker')).toHaveCount(0);
  await more.focus();
  await page.keyboard.press('Enter');
  await expect(tools).toBeVisible();
  await expect(tools.locator('.wfs-ticker')).toBeVisible();
  await expect(tools.locator('.wfs-ops-clocks')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(tools).toBeHidden();
  await expect(more).toBeFocused();

  await page.locator('.wl-controls > button').nth(3).click();
  await expect(panel).toHaveAttribute('data-view', 'time');
  await expect(panel.locator('.wl-slider')).toBeVisible();
});

async function openBattleFixture(page: Page, seam = false, basemap: StyleSpecification = {
  version: 8, sources: {}, layers: [{ id: 'background', type: 'background' }],
}, savedLens?: string): Promise<void> {
  await seedAnonymousDashboard(page, 'full');
  await page.addInitScript((lens) => {
    localStorage.setItem('worldmonitor-first-screen-mode', '"world"');
    localStorage.setItem('wm-locale-explicit', 'ko');
    localStorage.setItem('worldmonitor-theme', 'dark');
    if (lens && !localStorage.getItem('worldmonitor-workbench-lens')) localStorage.setItem('worldmonitor-workbench-lens', lens);
  }, savedLens ?? (seam ? 'pressure' : ''));
  const now = Date.now();
  const date = new Date(now).toISOString().slice(0, 10);
  const snapshot = {
    schemaVersion: 1, date, availableDates: [date], countries: { KR: { level: 'high' } },
    anchors: { KR: [128, 37], JP: [137, 36], UA: [31, 49], RU: [70, 58], CA: [-106, 56], US: [-100, 39], MX: [-102, 24] },
  };
  const link = (actor: string, target: string, kind: string, age: number, magnitude: number) => ({
    id: `${kind}:${actor}:${target}`, actor, target, kind, direction: 'pressure', magnitude,
    trend: age < 24 ? 'new' : 'steady', firstSeen: now - age * 3_600_000, lastSeen: now - age * 3_600_000,
    evidence: [{ source: 'Fixture authority', title: 'Verifiable original headline', url: 'https://example.com/evidence', publishedAt: now - age * 3_600_000 }],
  });
  const korea = link('JP', 'KR', 'sanctions', 8, 85);
  const headline = '일본이 한국에 수출 제한을 발표했다';
  const extra = link('CA', 'US', 'tension', 2, 30);
  const today = [
    ...(seam ? [link('US', 'JP', 'tariffs', 1, 94), link('MX', 'US', 'tension', 1, 93)] : []),
    link('CA', 'US', 'tariffs', 1, 92),
    { ...korea, headline, evidence: [{ ...korea.evidence[0]!, aiExtracted: true, aiSummary: headline, singleSource: true }] },
    extra,
  ];
  const conflict = link('RU', 'UA', 'conflict', 528, 100);
  const links = [...today, conflict, { ...link('CA', 'UA', 'support', 48, 80), direction: 'support', undirected: true }];
  await page.route('**/api/**', (route) => route.fulfill({ json: {} }));
  const prior = new Date(now - 86_400_000).toISOString().slice(0, 10);
  const catalog = [
    { id: 'conflict', domain: 'security', label: 'Conflict', coverage: 3, partial: false, sources: [] },
    { id: 'pressure', domain: 'security', label: 'Pressure', coverage: 2, partial: true, sources: [] },
    { id: 'fx-pressure', domain: 'economy', cadence: 'Daily', label: 'FX', coverage: 3, partial: false, sources: [] },
    { id: 'growth', domain: 'economy', cadence: 'Annual', label: 'Growth', coverage: 3, partial: false, sources: [] },
    { id: 'fixture', domain: 'economy', label: 'Additional fixture lens', coverage: 0, partial: true, sources: [] },
    { id: 'trade', domain: 'trade-energy', label: 'Trade', coverage: 0, partial: true, sources: [] },
    { id: 'displacement', domain: 'society', label: 'Refugees', coverage: 0, partial: true, sources: [] },
  ];
  const reading = (id: LensId, country: string, value?: number, rank?: number) =>
    ({ country, value, rank, display: value === undefined ? undefined : lensDisplay(id, value),
      period: '2025', components: {}, asOf: value === undefined ? 0 : now });
  const readings = (id: string) => {
    if (id === 'conflict') return [reading(id, 'JP', 1_000, 1), reading(id, 'DE', 0), reading(id, 'KR', 0)];
    if (id === 'pressure') return [reading(id, 'JP', 4, 1), reading(id, 'DE', 0), reading(id, 'KR')];
    if (id === 'fx-pressure') return [
      { ...reading(id, 'JP', 7, 1), change30d: 1 },
      { ...reading(id, 'KR', 0, 2), change30d: 0 },
      reading(id, 'DE', -2, 3),
    ];
    if (id === 'growth') return [
      { ...reading(id, 'JP', 4, 1), change7d: 2 },
      { ...reading(id, 'DE', 0, 2), change7d: 0 },
      reading(id, 'KR', -2, 3),
    ];
    return [];
  };
  await page.route('**/api/world-overview/v1/get-world-lenses?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const lens = query.get('lens') || 'pressure';
    return route.fulfill({ json: { date: query.get('date') || date, availableDates: [prior, date], lens, catalog,
      countries: readings(lens), movers7d: [], movers30d: [], lensesWithBaselines: 2,
      worldMovers: [{ lens: 'growth', country: 'JP', countries: ['JP'], horizon: 7, value: 4, change: 2, sharedSeries: '' }] } });
  });
  await page.route('**/api/world-overview/v1/get-country-lens-profile?*', route => {
    const query = new URL(route.request().url()).searchParams;
    const profiles = query.get('countries')!.split(',').map(country => ({
      country, lenses: catalog.map(({ id: lens }) => ({
        lens, current: readings(lens).find(row => row.country === country), history: [],
      })),
    }));
    return route.fulfill({ json: { date, availableDates: [prior, date], catalog, profiles } });
  });
  await page.route('**/api/world-overview/v1/get-event-exposure?*', route => route.fulfill({ json: {
    method: 'Fixture model', unit: 'points', countriesRequested: 3, countriesWithEvidence: 2, sources: [],
    countries: [{ country: 'JP', value: 80, partial: true, asOf: now,
      components: [{ id: '27:hormuz_strait', value: 80, basis: 'flow_weighted', asOf: now }] }],
  } }));
  await page.route(/\/api\/market\/v1\/list-(market|commodity)-quotes\?/, (route) => route.fulfill({ json: { quotes: [] } }));
  await page.route('**/country-boundary-overrides.geojson', (route) => route.fulfill({ json: { type: 'FeatureCollection', features: [] } }));
  await page.route('**/api/world-overview/v1/get-impact-links?*', (route) => route.fulfill({ json: {
    generatedAt: now, links, summary: { today, byCountry: {} },
    sources: [{ id: 'ucdp', status: 'delayed', dataAsOf: conflict.lastSeen }],
    countryEvents: [{ id: 'country:conflict:KR', country: 'KR', kind: 'conflict', eventCount: 7,
      magnitude: 48, lastSeen: conflict.lastSeen, evidence: conflict.evidence }],
  } }));
  await page.route('**/api/bootstrap?*', (route) => {
    const data = new URL(route.request().url()).searchParams.get('keys') === 'worldOverview' ? { worldOverview: snapshot } : {};
    return route.fulfill({ json: { data, missing: [] } });
  });
  await page.route('https://tiles.openfreemap.org/styles/**', (route) => route.fulfill({ json: basemap }));
  await page.goto('/dashboard');
}

test('Battle Map keeps the Full View weather radar off its atlas', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.addInitScript(() => {
    const getExtension = WebGL2RenderingContext.prototype.getExtension;
    WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
      return name === 'WEBGL_debug_renderer_info' ? null : Reflect.apply(getExtension, this, [name]);
    };
    localStorage.setItem('worldmonitor-layers', JSON.stringify({ weather: true, weatherRadar: true }));
    localStorage.setItem('wm-map-provider', 'openfreemap');
  });
  // Inspect the actual MapLibre style while changing modes through the dashboard.
  await page.route('**/src/components/MapContainer.ts*', async (route) => {
    const response = await route.fetch();
    await route.fulfill({ response, body: (await response.text()) + `
      const setMode = MapContainer.prototype.setWorldOverviewMode;
      MapContainer.prototype.setWorldOverviewMode = function (on) {
        window.__radarTestMap = this;
        return setMode.call(this, on);
      };
    ` });
  });
  let metadataRequests = 0;
  await page.route('https://api.rainviewer.com/public/weather-maps.json', (route) => {
    metadataRequests++;
    return route.fulfill({ json: { host: 'https://tilecache.rainviewer.com', radar: { past: [{ path: '/fixture' }] } } });
  });
  const tile = {
    contentType: 'image/png',
    body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGPwXvrwPwAF4QLRC9qFjAAAAABJRU5ErkJggg==', 'base64'),
  };
  await page.route('https://tilecache.rainviewer.com/fixture/**', (route) => route.fulfill(tile));
  const basemapTiles = 'https://tiles.openfreemap.org/radar-test-basemap';
  let releaseBasemap!: () => void;
  const basemapReady = new Promise<void>((resolve) => { releaseBasemap = resolve; });
  await page.route(`${basemapTiles}/**`, async (route) => {
    await basemapReady;
    await route.fulfill(tile);
  });

  const hasStyleLayer = (id: string) => page.evaluate((id) => {
    const { __radarTestMap: map } = window as unknown as {
      __radarTestMap?: { deckGLMap?: { maplibreMap?: { getLayer(id: string): unknown } } };
    };
    return Boolean(map?.deckGLMap?.maplibreMap?.getLayer(id));
  }, id);
  const hasRadar = () => hasStyleLayer('weather-radar-layer');
  const hasAtlas = () => hasStyleLayer('world-overview-ocean');
  await openBattleFixture(page, false, {
    version: 8,
    sources: { basemap: { type: 'raster', tiles: [`${basemapTiles}/{z}/{x}/{y}.png`], tileSize: 256 } },
    layers: [{ id: 'basemap', type: 'raster', source: 'basemap' }],
  });
  const map = page.locator('#mapContainer.deckgl-mode');
  await expect.poll(hasAtlas).toBe(true);
  expect(metadataRequests).toBe(0);
  expect(await hasRadar()).toBe(false);

  const weather = map.locator('.layer-toggle[data-layer="weather"] input');
  const firstTile = page.waitForResponse((response) => response.url().startsWith('https://tilecache.rainviewer.com/fixture/') && response.ok());
  await page.locator('.wfs-full-view').click();
  await expect(weather).toBeChecked();
  // Radar metadata can arrive while the restored basemap's tiles are still loading.
  await page.waitForFunction(() => Boolean((window as unknown as {
    __radarTestMap?: { deckGLMap?: { radarTileUrl: string } };
  }).__radarTestMap?.deckGLMap?.radarTileUrl));
  expect(await hasRadar()).toBe(false);
  releaseBasemap();
  await expect.poll(hasRadar).toBe(true);
  await firstTile;
  await page.locator('#worldViewBtn').click();
  await expect.poll(hasAtlas).toBe(true);
  expect(await hasRadar()).toBe(false);

  await page.locator('.wfs-full-view').click();
  await expect(weather).toBeChecked();
  await expect.poll(hasRadar).toBe(true);
});

test('Battle Map keeps producing frames during a drag and wheel zoom', async ({ page }) => {
  // The CI browser uses software GL. Keep the smoke on the mobile atlas;
  // battle-map-performance.mjs measures the desktop GPU separately.
  await page.setViewportSize({ width: 390, height: 844 });
  await openBattleFixture(page);
  await expect(page.locator('#mapContainer.svg-mode')).toBeVisible();
  await page.getByRole('tab', { name: '안보' }).click();
  await page.locator('[data-lens-id="pressure"]').click();
  const path = page.locator('.bm-arc-core[d]').first();
  await expect(path).toBeAttached();
  await page.evaluate(() => document.fonts.ready);
  const stage = (await page.locator('.bm-map-overlay').boundingBox())!;
  const x = stage.x + stage.width * 0.86;
  const y = stage.y + stage.height * 0.67;
  await page.mouse.move(x, y);
  const frames = await page.evaluateHandle(() => {
    const times: number[] = [];
    let last = performance.now();
    let frame = requestAnimationFrame(function step(now) {
      if (now > last) times.push(now - last);
      last = now;
      frame = requestAnimationFrame(step);
    });
    return { stop() { cancelAnimationFrame(frame); return times.sort((a, b) => a - b); } };
  });
  for (let pass = 0; pass < 3; pass++) {
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let step = 1; step <= 20; step++) {
      await page.mouse.move(x - stage.width * 0.67 * step / 20, y);
      await new Promise(resolve => setTimeout(resolve, 16));
    }
    await page.mouse.up();
    await page.mouse.wheel(0, pass === 1 ? 150 : -150);
  }
  const times = await frames.evaluate(({ stop }) => stop());
  expect(times.length).toBeGreaterThan(15);
  expect(times[Math.floor(times.length * 0.95)]).toBeLessThan(150);
  expect(times.at(-1)).toBeLessThan(1000);
  await expect(path).toBeAttached();
});

for (const renderer of ['svg', 'deckgl'] as const) {
  test(`Workbench switches and analyses lenses in ${renderer}`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (renderer === 'svg') {
      await page.addInitScript(() => {
        const getContext = HTMLCanvasElement.prototype.getContext;
        HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
          return type.startsWith('webgl') ? null : Reflect.apply(getContext, this, [type, options]);
        } as typeof getContext;
      });
    } else {
      await page.addInitScript(() => {
        // Allow headless software GL while keeping the real WebGL renderer.
        const getExtension = WebGL2RenderingContext.prototype.getExtension;
        WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
          return name === 'WEBGL_debug_renderer_info' ? null : Reflect.apply(getExtension, this, [name]);
        };
      });
    }
    await openBattleFixture(page);
    const map = page.locator(`#mapContainer.${renderer}-mode`);
    await expect(map).toHaveAttribute('data-world-legend', /\bfill\b/);
    if (renderer === 'svg') await expect(map.locator('.layer-toggles')).toBeHidden();
    const legend = page.locator('.wl-legend');
    await page.keyboard.press('1');
    await page.locator('.wl-catalog [data-lens-id="pressure"]').click();
    await expect(legend.locator('.wl-scale > span')).toHaveCount(6);
    await expect(legend.locator('.wl-scale > :nth-child(5)')).toHaveCSS('background-color', 'rgb(224, 40, 72)');
    await legend.locator('summary').click();
    await expect(legend.locator('.wl-legend-body')).toBeVisible();
    await legend.locator('summary').click();

    const more = page.locator('.bm-more-toggle');
    await expect(more).toHaveAttribute('title', /1\/1/);
    await more.click();
    await page.locator('.bm-impact-key summary').click();
    await expect(page.locator('.bm-line-key')).toHaveCount(4);
    await expect(page.locator('.bm-arc[data-undirected="true"] .bm-arc-arrow')).toHaveCount(0);
    await page.locator('.bm-list-toggle').click();
    const evidence = page.locator('.bm-link-drawer');
    const row = evidence.locator('[data-impact-id="sanctions:JP:KR"]');
    await row.click();
    await expect(evidence.getByRole('link', { name: 'Verifiable original headline' })).toHaveAttribute('href', 'https://example.com/evidence');
    await expect(evidence.locator('.bm-source-label')).toContainText(/AI/);
    await evidence.locator('.bm-endpoints button').last().click();

    const panel = page.locator('.wl-panel');
    await expect(panel).toHaveAttribute('data-view', 'exposure');
    await expect(panel.locator('.wl-exposure-row')).toContainText('80');
    await page.locator('.wl-exposure-banner > button').click();
    await expect(panel).toHaveAttribute('data-view', 'ranking');

    await page.locator('.wl-catalog [data-lens-id="conflict"]').click();
    await expect(page.locator('.wl-fallback')).toHaveText('비교 기준 없음 · 수준 표시');
    await expect(legend.locator('.wl-scale > span')).toHaveText(['0', '1–9', '10–99', '100–999', '1,000+', '자료 없음']);
    await expect(legend.locator('.wl-scale-unit')).toContainText('명');
    const zero = panel.locator('.wl-pinned button[data-country="KR"]').first();
    await expect(zero).toContainText(/0 명.*기록된 사망 없음/);
    await expect(zero).not.toContainText('#');
    await zero.click();
    await expect(page.locator('[data-section="lens-profile"] h3')).toHaveText('분쟁 0 명 · 기록된 사망 없음');
    await page.keyboard.press('Escape');

    await page.keyboard.press('2');
    const growth = page.locator('.wl-catalog [data-lens-id="growth"]');
    await growth.click();
    await expect(growth).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.wl-impact-controls')).toBeHidden();
    await expect(page.locator('.bm-arc')).toHaveCount(0);
    await expect(page.locator('.wl-catalog [data-lens-id="fixture"]')).toBeVisible();
    const mode = page.getByRole('group', { name: '지도 표시 방식' });
    await mode.getByRole('button', { name: '변화' }).click();
    await expect(legend).toContainText('7일 변화');
    await expect(legend.locator('.wl-scale > :nth-child(3)')).toHaveCSS('background-color', 'rgb(70, 83, 79)');
    await expect(panel.locator('.wl-movers')).toContainText(/\+2%p \(7일\)/);
    await expect(page.locator('.wl-fallback')).toHaveText('30일 기준 없음 · 7일 변화 표시');
    await expect(panel.locator('.wl-pinned')).toContainText('비교 기준 없음');
    await expect(panel.locator('.wl-rank-list button[data-country="DE"]').first()).toContainText('0 %p');
    await mode.getByRole('button', { name: '수준' }).click();
    const rank = panel.locator('.wl-rank-list button[data-country="JP"]').first();
    await expect(rank).toBeVisible();
    await rank.locator('..').locator('[data-action="compare"]').click();
    await expect(panel).toHaveAttribute('data-view', 'compare');
    await panel.locator('select').selectOption('DE');
    await expect(panel.locator('.wl-matrix-row')).toHaveCount(8);
    await expect(panel.locator('.wl-domain-group')).toHaveCount(4);
    await expect(panel.locator('.wl-compare-chips').first()).toContainText(/KR.*JP.*DE/);
    await expect(page.locator('.wl-map-marker')).not.toHaveCount(0);

    await page.locator('.wl-controls > button').nth(2).click();
    await page.locator('.wl-scenarios button').nth(3).click();
    await expect(panel).toHaveAttribute('data-view', 'exposure');
    await expect(page.locator('.wl-modeled-route[d]').first()).toBeAttached();
    await panel.locator('.wl-exposure-row summary').click();
    await panel.locator('.wl-exposure-row button').click();
    await expect(page.locator('[data-section="lens-profile"] .wl-profile-row')).toHaveCount(7);
    await page.keyboard.press('Escape');
    await expect(panel).toHaveAttribute('data-view', 'exposure');

    await page.locator('.wl-exposure-banner > button').click();
    await page.locator('.wl-time > button').nth(1).click();
    await expect(page.locator('.wl-dock')).toHaveAttribute('data-archive', 'true');
    await expect(page.locator('.wl-controls > button').nth(1)).toBeDisabled();
    await page.reload();
    await expect(page.locator('.wl-catalog [data-lens-id="growth"]')).toHaveAttribute('aria-checked', 'true');
    await expect(page.locator('.wl-impact-controls')).toBeHidden();
  });
}

for (const renderer of ['svg', 'deckgl'] as const) {
  for (const viewport of [{ width: 1600, height: 900 }, { width: 390, height: 844 }]) {
    test(`Workbench repeats the atlas across the seam in ${renderer} at ${viewport.width}px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.addInitScript((renderer) => {
        if (renderer === 'svg') {
          const getContext = HTMLCanvasElement.prototype.getContext;
          HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, options?: unknown) {
            return type.startsWith('webgl') ? null : Reflect.apply(getContext, this, [type, options]);
          } as typeof getContext;
        } else {
          const getExtension = WebGL2RenderingContext.prototype.getExtension;
          WebGL2RenderingContext.prototype.getExtension = function (this: WebGL2RenderingContext, name: string) {
            return name === 'WEBGL_debug_renderer_info' ? null : Reflect.apply(getExtension, this, [name]);
          };
        }
      }, renderer);
      await page.route('**/src/components/MapContainer.ts*', async (route) => {
        const response = await route.fetch();
        await route.fulfill({ response, body: (await response.text()).replace('this.isMobile = isMobileDevice();', renderer === 'deckgl' ? 'this.isMobile = false;' : '$&') + `
          const setMode = MapContainer.prototype.setWorldOverviewMode;
          MapContainer.prototype.setWorldOverviewMode = function (on) {
            window.__seamMap = this;
            return setMode.call(this, on);
          };
        ` });
      });
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      page.on('console', (message) => { if (message.type() === 'error') errors.push(message.text()); });
      await openBattleFixture(page, true);
      const map = page.locator(`#mapContainer.${renderer}-mode`);
      await expect(map).toHaveAttribute('data-world-legend', /\bfill\b/);
      if (viewport.width > 700) await page.locator('.wl-panel header button').last().click();
      const mexico = page.locator('.bm-arc[data-link-id="tension:MX:US"][tabindex="0"]');
      await expect(mexico.locator('.bm-arc-core')).toHaveAttribute('d', /^M.*Q/);
      await expect.poll(() => mexico.locator('.bm-arc-core').evaluate((path: SVGPathElement) => path.getTotalLength())).toBeGreaterThanOrEqual(75);
      await expect.poll(() => mexico.locator('.bm-arc-arrow').evaluate((arrow) => {
        const a = arrow.getBoundingClientRect();
        return [...document.querySelectorAll(':is(.bm-story-label, .bm-country-label)[visibility=visible] rect')]
          .filter((label) => {
            const b = label.getBoundingClientRect();
            return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
          }).length;
      })).toBe(0);
      if (process.env.WM_SEAM_SCREENSHOTS) {
        await page.screenshot({ path: `${process.env.WM_SEAM_SCREENSHOTS}-overview-${renderer}-${viewport.width}.png` });
      }
      const jump = async (lon: number, zoom: number) => page.evaluate(({ lon, zoom }) => {
        const { __seamMap: map } = window as unknown as {
          __seamMap: {
            deckGLMap?: {
              maplibreMap: { jumpTo(options: { center: [number, number]; zoom: number }): void };
              deckOverlay: { pickObject(options: { x: number; y: number; layerIds: string[] }): { object?: { properties: Record<string, string> } } | null };
            };
            setCenter(lat: number, lon: number, zoom: number, options: { instant: boolean }): number;
            worldProjector(): (lat: number, lon: number) => { x: number; y: number };
          };
        };
        const deck = map.deckGLMap;
        if (deck) deck.maplibreMap.jumpTo({ center: [lon, 44], zoom });
        else map.setCenter(44, lon, zoom, { instant: true });
        return new Promise<[{ x: number; y: number; hit: string }[], number]>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => {
          const project = map.worldProjector();
          const rect = document.querySelector('#mapContainer')!.getBoundingClientRect();
          const period = Math.abs(project(0, 180).x - project(0, -180).x);
          const points = [[65, 167], [64, -153]].map(([lat, lng]) => {
            const { x, y } = project(lat!, lng!);
            const visibleX = x + Math.round((rect.width / 2 - x) / period) * period;
            const client = { x: rect.left + visibleX, y: rect.top + y };
            const hit = deck
              ? deck.deckOverlay.pickObject({ x: visibleX, y, layerIds: ['world-overview-fill'] })?.object?.properties['ISO3166-1-Alpha-2'] ?? ''
              : document.elementFromPoint(client.x, client.y)?.matches('.country, .map-atlas-copy') ? 'land' : '';
            return { ...client, hit };
          });
          resolve([points, period]);
        })));
      }, { lon, zoom });
      const expected = renderer === 'deckgl' ? ['RU', 'US'] : ['land', 'land'];
      const pacificArc = page.locator('.bm-arc[data-link-id="tariffs:US:JP"][tabindex="0"] .bm-arc-core');
      await expect(pacificArc).toHaveAttribute('d', /^M.*Q/);
      for (const lon of [178, -178, 898, -898]) {
        for (const zoom of [1, 2]) {
          const [points, period] = await jump(lon, zoom);
          expect(points.map(({ hit }) => hit), `longitude ${lon}, zoom ${zoom}`).toEqual(expected);
          const span = await pacificArc.evaluate((path: SVGPathElement) =>
            Math.abs(path.getPointAtLength(0).x - path.getPointAtLength(path.getTotalLength()).x));
          expect(span).toBeCloseTo(period * 123 / 360, 1);
          if (zoom === 1 && Math.abs(lon) === 178 && process.env.WM_SEAM_SCREENSHOTS) {
            await page.screenshot({ path: `${process.env.WM_SEAM_SCREENSHOTS}-${renderer}-${viewport.width}-${lon}.png` });
          }
        }
      }

      if (renderer === 'deckgl' && viewport.width === 1600) {
        // At this zoom the same markers and arrows must be visible in several worlds at once.
        await jump(178, 0);
        await page.locator('.bm-more-toggle').click();
        await page.locator('.bm-domestic-toggle').click();
        await page.locator('.bm-more-toggle').click();
        const repeated = page.locator('.bm-arc[data-link-id="tariffs:US:JP"]');
        await expect.poll(() => repeated.locator('.bm-arc-arrow').count()).toBeGreaterThan(1);
        await expect.poll(() => page.locator('.bm-country-event').count()).toBeGreaterThan(1);
        await expect.poll(() => page.locator('.bm-country-label[data-country="JP"][visibility="visible"]').count()).toBeGreaterThan(1);
        await expect.poll(() => page.locator('.bm-story-label[data-story-for="tariffs:US:JP"][visibility="visible"]').count()).toBeGreaterThan(1);
      }

      for (const [lon, index, country] of [[178, 1, 'US'], [-178, 0, 'RU']] as const) {
        const [points] = await jump(lon, 2);
        const { x, y } = points[index]!;
        await page.mouse.move(x, y);
        if (renderer === 'deckgl') {
          // MapLibre's hit-test tiles can finish loading after the atlas draw.
          await expect.poll(async () => {
            await page.mouse.move(x + 1, y);
            await page.mouse.move(x, y);
            return page.evaluate(() => (window as unknown as {
              __seamMap: { deckGLMap: { hoveredCountryIso2: string | null } };
            }).__seamMap.deckGLMap.hoveredCountryIso2);
          }).toBe(country);
        } else {
          await expect(map.locator(`.country[data-country-id="${country === 'US' ? '840' : '643'}"]`)).toHaveCSS('stroke-width', '1.5px');
        }
        await page.mouse.click(x, y);
        const drawer = page.locator('.wfs-country-drawer:not(.bm-link-drawer)[data-state="open"]');
        await expect(drawer.locator('.wfs-country-drawer__iso')).toHaveText(country);
        await drawer.locator('[data-action="close"]').click();
      }
      expect(errors).toEqual([]);

      await page.locator('.wfs-full-view').click();
      await expect(map).not.toHaveAttribute('data-world-legend', /\bfill\b/);
      await expect(map.locator('.map-atlas-copy')).toHaveCount(0);
      if (renderer === 'deckgl') {
        expect(await page.evaluate(() => (window as unknown as {
          __seamMap: { deckGLMap: { maplibreMap: { getRenderWorldCopies(): boolean } } };
        }).__seamMap.deckGLMap.maplibreMap.getRenderWorldCopies())).toBe(false);
      }
    });
  }
}
