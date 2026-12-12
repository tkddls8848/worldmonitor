import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import Ajv2020 from 'ajv/dist/2020.js';

import { WEBMCP_DECLARATIVE_TOOL_NAMES, WEBMCP_HOMEPAGE_TOOL_NAMES, WEBMCP_PROCUREMENT_TOOL_NAME, WEBMCP_SPA_TOOL_NAMES, WEBMCP_TOOL_BUDGETS, WEBMCP_VARIANT_INVENTORIES } from '../src/config/webmcp.ts';
import { SITE_VARIANTS } from '../src/config/variant.ts';
import {
  VARIANT_DEFAULTS,
  getEffectivePanelConfig,
} from '../src/config/panels.ts';
import { buildWebMcpTools as buildProductionWebMcpTools } from '../src/services/webmcp.ts';

function buildWebMcpTools(
  app: Parameters<typeof buildProductionWebMcpTools>[0],
  track: Parameters<typeof buildProductionWebMcpTools>[1],
) {
  return buildProductionWebMcpTools(app, track).map((tool) => ({
    ...tool,
    execute(input: Record<string, unknown>) {
      return tool.execute(input, { signal: new AbortController().signal });
    },
  }));
}

function createBindings(overrides: Record<string, unknown> = {}) {
  return {
    openCountryBriefByCode: async () => true,
    resolveCountryName: (code: string) => `Country ${code}`,
    openSearch: async () => true,
    getDashboardContext: async () => ({
      variant: 'full',
      map: {
        view: 'global',
        center: { lat: 0, lon: 0 },
        zoom: 2,
        timeRange: '7d',
        enabledLayers: ['weather'],
      },
      panels: { mounted: ['map'], enabled: ['map'] },
    }),
    listMapLayerCatalog: async () => ({
      variant: 'full',
      rendererKind: 'deck',
      enabledLayers: ['weather'],
      liveLayerKeys: ['conflicts', 'weather', 'hotspots', 'resilienceScore'],
      hasPremium: false,
      deckGlActive: true,
    }),
    listDashboardPanels: async () => ({
      variant: 'full',
      total: 1,
      hasMore: false,
      nextCursor: null,
      panels: [{
        id: 'map',
        label: 'Map',
        category: 'core',
        variants: ['full'],
        enabled: true,
        mounted: true,
        entitled: true,
        available: true,
      }],
    }),
    switchMonitor: async (monitor) => ({
      ok: true,
      status: 'applied' as const,
      destination: monitor,
      navigation: 'none' as const,
      message: 'Already on that monitor.',
      context: {
        variant: monitor,
        map: {
          view: 'global',
          center: { lat: 0, lon: 0 },
          zoom: 2,
          timeRange: '7d',
          enabledLayers: ['weather'],
        },
        panels: { mounted: ['map'], enabled: ['map'] },
      },
    }),
    openSettings: async () => ({
      ok: true,
      status: 'applied' as const,
      destination: 'settings' as const,
      overlay: 'open' as const,
      tab: 'settings',
      message: 'Opened settings.',
      context: {
        variant: 'full',
        map: {
          view: 'global',
          center: { lat: 0, lon: 0 },
          zoom: 2,
          timeRange: '7d',
          enabledLayers: ['weather'],
        },
        panels: { mounted: ['map'], enabled: ['map'] },
      },
    }),
    openAlerts: async () => ({
      ok: true,
      status: 'applied' as const,
      destination: 'alerts' as const,
      overlay: 'open' as const,
      tab: 'notifications',
      message: 'Opened alerts.',
      context: {
        variant: 'full',
        map: {
          view: 'global',
          center: { lat: 0, lon: 0 },
          zoom: 2,
          timeRange: '7d',
          enabledLayers: ['weather'],
        },
        panels: { mounted: ['map'], enabled: ['map'] },
      },
    }),
    applyDashboardAction: async (action: {
      type: 'open_panel' | 'set_view' | 'set_layers' | 'set_time_range' | 'focus_country' | 'set_map_mode';
    }) => ({
      ok: true,
      status: 'applied' as const,
      actionType: action.type,
      message: 'Applied.',
      targets: [],
    }),
    searchDashboard: async (query: string) => ({
      queryLength: query.length,
      results: [{
        key: `sr_${'a'.repeat(32)}`,
        type: 'country',
        title: 'Germany',
        executable: true,
      }],
      resultCount: 1,
      truncated: false,
    }),
    openSearchResult: async () => ({ ok: true, status: 'opened' as const, type: 'country' }),
    setPanelEnabled: async () => ({
      ok: true,
      status: 'applied' as const,
      panelId: 'giving',
      requestedEnabled: true,
      effectiveEnabled: true,
      changed: true,
      message: 'Panel enabled.',
    }),
    listMissionPresets: async () => ({
      ok: true as const,
      variant: 'full',
      activePresetId: null,
      presets: [{
        id: 'supply-chain-risk' as const,
        label: 'Supply-Chain Risk',
        view: 'global' as const,
        timeRange: '7d' as const,
        panelCount: 2,
        layerCount: 1,
        active: false,
        monitorCompatible: true,
        entitled: true,
        available: true,
      }],
      count: 1,
    }),
    applyMissionPreset: async () => ({
      ok: true,
      status: 'applied' as const,
      presetId: 'supply-chain-risk',
      label: 'Supply-Chain Risk',
      changed: true,
      monitor: 'full',
      map: {
        view: 'global',
        zoom: 2.3,
        timeRange: '7d',
        enabledLayers: ['tradeRoutes'],
      },
      panels: { enabled: ['map', 'supply-chain'] },
      message: 'Mission preset applied: Supply-Chain Risk.',
    }),
    openMissionPicker: async () => ({
      ok: true,
      status: 'applied' as const,
      destination: 'mission_picker' as const,
      overlay: 'open' as const,
      message: 'Opened mission presets.',
      context: {
        variant: 'full',
        map: {
          view: 'global',
          center: { lat: 0, lon: 0 },
          zoom: 2,
          timeRange: '7d',
          enabledLayers: ['weather'],
        },
        panels: { mounted: ['map'], enabled: ['map'] },
      },
    }),
    listFollowedCountries: async () => ({
      ok: true as const,
      enabled: true,
      countries: ['DE'],
      count: 1,
      access: 'free' as const,
      limit: 3,
    }),
    setCountryFollowed: async (iso2: unknown, followed: unknown) => ({
      ok: true as const,
      status: 'accepted' as const,
      iso2: typeof iso2 === 'string' ? iso2 : undefined,
      followed: typeof followed === 'boolean' ? followed : undefined,
      message: 'Followed-country state accepted.',
    }),
    applyDashboardTabAction: async (action: { type: string; tabId?: string; name?: string }) => (
      action.type === 'list'
        ? {
            activeTabId: 'tab-main01-abc123',
            tabs: [{ id: 'tab-main01-abc123', name: 'Main', active: true, canDelete: false }],
            tabCount: 1,
            tabsTruncated: false,
            canCreate: true,
            cap: null,
          }
        : {
            ok: true,
            status: 'applied' as const,
            actionType: action.type,
            message: 'Applied dashboard tab action.',
            tabId: action.tabId ?? 'tab-main01-abc123',
            name: action.name ?? 'Main',
            activeTabId: action.tabId ?? 'tab-main01-abc123',
          }
    ),

    getPanelLayout: async () => ({
      regions: {
        sidebar: { available: true, panelCount: 1 },
        bottom: { available: false, panelCount: 0 },
      },
      panels: [{
        id: 'giving',
        region: 'sidebar' as const,
        index: 0,
        collapsed: false,
        fullscreen: false,
        collapsible: false,
        fullscreenCapable: false,
        fixed: false,
      }],
      panelCount: 1,
    }),
    setPanelCollapsed: async () => ({
      ok: true,
      status: 'applied' as const,
      actionType: 'set_collapsed' as const,
      panelId: 'live-news',
      requestedCollapsed: true,
      effectiveCollapsed: true,
      changed: true,
      message: 'Panel collapsed.',
      persisted: true,
    }),
    movePanel: async () => ({
      ok: true,
      status: 'applied' as const,
      actionType: 'move' as const,
      panelId: 'giving',
      region: 'sidebar',
      index: 0,
      changed: true,
      message: 'Moved panel.',
      persisted: true,
    }),
    setPanelFullscreen: async () => ({
      ok: true,
      status: 'applied' as const,
      actionType: 'set_fullscreen' as const,
      panelId: 'live-news',
      requestedFullscreen: true,
      effectiveFullscreen: true,
      changed: true,
      message: 'Panel entered fullscreen.',
    }),
    getAccessContext: async () => ({
      accountState: 'signed_out' as const,
      clerk: 'unavailable' as const,
      productTier: 'anonymous' as const,
      capabilities: {
        premiumAccess: false,
        apiAccess: false,
        mcpAccess: false,
        dataExport: false,
      },
      limits: {
        enabledPanels: { used: 1, cap: 40 },
        dashboardTabs: { used: 1, cap: 3, canCreate: true },
      },
    }),
    openSignIn: async () => ({ ok: false as const, status: 'denied' as const, reason: 'clerk_unavailable' as const }),
    ...overrides,
  };
}

const VALID_INPUTS: Record<string, Record<string, unknown>> = {
  openCountryBrief: { iso2: 'DE' },
  openSearch: {},
  get_dashboard_context: {},
  list_map_layers: {},
  list_dashboard_panels: {},
  switch_monitor: { monitor: 'finance' },
  open_settings: {},
  open_alerts: {},
  open_dashboard_panel: { panelId: 'markets' },
  set_panel_enabled: { panelId: 'giving', enabled: true },
  get_panel_layout: {},
  set_panel_collapsed: { panelId: 'live-news', collapsed: true },
  move_panel: { panelId: 'giving', region: 'sidebar', index: 0 },
  set_panel_fullscreen: { panelId: 'live-news', fullscreen: true },
  set_map_view: { view: 'eu', zoom: 4 },
  set_map_layers: { layers: { weather: true } },
  set_time_range: { timeRange: '24h' },
  focus_country: { iso2: 'DE' },
  set_map_mode: { mode: '2d' },
  search_dashboard: { query: 'germany' },
  open_search_result: { resultKey: `sr_${'a'.repeat(32)}` },
  list_dashboard_tabs: {},
  select_dashboard_tab: { tabId: 'tab-main01-abc123' },
  create_dashboard_tab: { name: 'Markets' },
  rename_dashboard_tab: { tabId: 'tab-main01-abc123', name: 'Workspace' },
  delete_dashboard_tab: { tabId: 'tab-main01-abc123', confirm: true },
  list_mission_presets: {},
  apply_mission_preset: { presetId: 'supply-chain-risk' },
  open_mission_picker: {},
  list_followed_countries: {},
  set_country_followed: { iso2: 'DE', followed: true },
  get_access_context: {},
  open_sign_in: {},
};

describe('WebMCP canonical inventories', () => {
  it('locks exact SPA and declarative namespaces, disjoint from the homepage names', () => {
    assert.deepEqual(
      buildWebMcpTools(createBindings(), () => {}).map(({ name }) => name),
      WEBMCP_SPA_TOOL_NAMES,
    );
    assert.deepEqual(WEBMCP_DECLARATIVE_TOOL_NAMES, ['search_procurement']);
    assert.equal(WEBMCP_PROCUREMENT_TOOL_NAME, 'search_procurement');

    const namespaceSets = [
      new Set(WEBMCP_HOMEPAGE_TOOL_NAMES),
      new Set(WEBMCP_SPA_TOOL_NAMES),
      new Set(WEBMCP_DECLARATIVE_TOOL_NAMES),
    ];
    for (let left = 0; left < namespaceSets.length; left += 1) {
      for (let right = left + 1; right < namespaceSets.length; right += 1) {
        assert.deepEqual(
          [...namespaceSets[left]!].filter((name) => namespaceSets[right]!.has(name as never)),
          [],
          `WebMCP namespaces ${left} and ${right} overlap`,
        );
      }
    }
  });

  it('snapshots all six fresh-default variant inventories', () => {
    assert.deepEqual(Object.keys(WEBMCP_VARIANT_INVENTORIES), SITE_VARIANTS);
    const expectedConditional = {
      full: ['search_procurement'],
      finance: ['search_procurement'],
      commodity: [],
      energy: [],
    };

    for (const variant of SITE_VARIANTS) {
      const inventory = WEBMCP_VARIANT_INVENTORIES[variant];
      assert.deepEqual(inventory.spa, WEBMCP_SPA_TOOL_NAMES, variant);
      assert.deepEqual(inventory.conditionalDeclarative, expectedConditional[variant], variant);

      const procurementIsFreshDefault = (VARIANT_DEFAULTS[variant] ?? [])
        .includes('global-procurement')
        && getEffectivePanelConfig('global-procurement', variant).enabled === true;
      assert.equal(
        inventory.conditionalDeclarative.includes(WEBMCP_PROCUREMENT_TOOL_NAME),
        procurementIsFreshDefault,
        `${variant} inventory drifted from the real fresh panel defaults`,
      );

      const combined = [
        ...WEBMCP_HOMEPAGE_TOOL_NAMES,
        ...inventory.spa,
        ...inventory.conditionalDeclarative,
      ];
      assert.equal(new Set(combined).size, combined.length, `${variant} combined inventory has duplicates`);
    }
  });
});

describe('WebMCP imperative schema and budget contract', () => {
  it('compiles every input schema under JSON Schema 2020-12 and accepts its canonical input', () => {
    const ajv = new Ajv2020({ allErrors: true, strict: true });
    const tools = buildWebMcpTools(createBindings(), () => {});
    for (const tool of tools) {
      const validate = ajv.compile(tool.inputSchema ?? {});
      assert.equal(
        validate(VALID_INPUTS[tool.name]),
        true,
        `${tool.name}: ${ajv.errorsText(validate.errors)}`,
      );
    }
    const open = tools.find((tool) => tool.name === 'open_dashboard_panel');
    const validateOpen = ajv.compile(open?.inputSchema ?? {});
    assert.equal(validateOpen({ panelId: 'regionalStartups' }), true, ajv.errorsText(validateOpen.errors));
    assert.equal(validateOpen({ panelId: 'gccNews' }), true, ajv.errorsText(validateOpen.errors));
  });

  it('applies uniform metadata, schema, output, and error budgets to all dashboard tools', async () => {
    const tools = buildWebMcpTools(createBindings(), () => {});
    for (const tool of tools) {
      assert.ok(tool.name.length <= WEBMCP_TOOL_BUDGETS.nameChars, `${tool.name}: name`);
      assert.ok((tool.title?.length ?? 0) > 0, `${tool.name}: title is required`);
      assert.ok((tool.title?.length ?? 0) <= WEBMCP_TOOL_BUDGETS.titleChars, `${tool.name}: title`);
      assert.ok(tool.description.length <= WEBMCP_TOOL_BUDGETS.descriptionChars, `${tool.name}: description`);
      assert.ok(
        JSON.stringify(tool.inputSchema).length <= WEBMCP_TOOL_BUDGETS.inputSchemaJsonChars,
        `${tool.name}: input schema`,
      );
      for (const property of Object.values(tool.inputSchema?.properties ?? {})) {
        if (property && typeof property === 'object' && 'description' in property) {
          assert.ok(
            String(property.description).length <= WEBMCP_TOOL_BUDGETS.propertyDescriptionChars,
            `${tool.name}: property description`,
          );
        }
      }

      const output = await tool.execute(VALID_INPUTS[tool.name]!);
      const serialized = JSON.stringify(output);
      assert.equal(typeof serialized, 'string', `${tool.name}: output must be JSON serializable`);
      assert.ok(serialized.length <= WEBMCP_TOOL_BUDGETS.outputJsonChars, `${tool.name}: output`);
    }

    const privateError = new Error(`PRIVATE_INTERNAL_${'x'.repeat(2_000)}`);
    const failing = buildWebMcpTools(createBindings({
      openCountryBriefByCode: async () => { throw privateError; },
      openSearch: async () => { throw privateError; },
      getDashboardContext: async () => { throw privateError; },
      listMapLayerCatalog: async () => { throw privateError; },
      listDashboardPanels: async () => { throw privateError; },
      switchMonitor: async () => { throw privateError; },
      openSettings: async () => { throw privateError; },
      openAlerts: async () => { throw privateError; },
      applyDashboardAction: async () => { throw privateError; },
      searchDashboard: async () => { throw privateError; },
      openSearchResult: async () => { throw privateError; },
      applyDashboardTabAction: async () => { throw privateError; },
      setPanelEnabled: async () => { throw privateError; },
      listMissionPresets: async () => { throw privateError; },
      applyMissionPreset: async () => { throw privateError; },
      openMissionPicker: async () => { throw privateError; },
      listFollowedCountries: async () => { throw privateError; },
      setCountryFollowed: async () => { throw privateError; },
      getPanelLayout: async () => { throw privateError; },
      setPanelCollapsed: async () => { throw privateError; },
      movePanel: async () => { throw privateError; },
      setPanelFullscreen: async () => { throw privateError; },
      getAccessContext: async () => { throw privateError; },
      openSignIn: async () => { throw privateError; },
    }), () => {});
    for (const tool of failing) {
      await assert.rejects(tool.execute(VALID_INPUTS[tool.name]!), (error: Error) => (
        error.name === 'WebMcpToolError'
        && error.message.length <= WEBMCP_TOOL_BUDGETS.errorMessageChars
        && !error.message.includes('PRIVATE_INTERNAL')
      ));
    }
  });

  it('bounds hostile country names before UI dispatch and output serialization', async () => {
    const calls: Array<{ code: string; country: string }> = [];
    const tool = buildWebMcpTools(createBindings({
      resolveCountryName: () => `HOSTILE_${'x'.repeat(5_000)}`,
      openCountryBriefByCode: async (code: string, country: string) => {
        calls.push({ code, country });
        return true;
      },
    }), () => {}).find(({ name }) => name === 'openCountryBrief')!;

    const output = await tool.execute({ iso2: 'DE' });
    assert.equal(calls[0]?.country.length, 160);
    assert.ok(String(output).length <= WEBMCP_TOOL_BUDGETS.outputJsonChars);
    assert.equal(String(output).includes('x'.repeat(161)), false);
  });
});
