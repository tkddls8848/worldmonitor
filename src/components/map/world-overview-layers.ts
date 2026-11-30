import { GeoJsonLayer, PathLayer, ScatterplotLayer, TextLayer } from '@deck.gl/layers';
import type { Layer } from '@deck.gl/core';
import type { FeatureCollection, Geometry } from 'geojson';
import type { MapHotspot, WorldMapView, WorldLineView, ThemeName } from '@/types/world-overview';
import { PRESSURE_FILL, PRESSURE_RIM, PRESSURE_RIM_WIDTH } from '@/config/battle-map';
import { COMPARE_COLORS, LENS_BORDER, LENS_NO_DATA, lensPalette, rgba } from '@/config/world-lens-palette';
import {
  ALLIANCE_EXTRA_WIDTH, WORLD_ARC_CASING, WORLD_BLOC_COLORS, WORLD_DIM_OPACITY,
  WORLD_FILL_COLORS, WORLD_LAND_STROKE, WORLD_LAND_STROKE_WIDTH, WORLD_RELATION_COLORS,
  WORLD_RELATION_DASH, WORLD_RELATION_END, WORLD_TREND_STROKE, WORLD_UNREST_OUTLINE,
  WORLD_HOTSPOT_COLORS, WORLD_TARGET_COLOR, WORLD_LAND_SELECTED_STROKE, WORLD_LAND_HOVER_STROKE,
} from '@/config/world-overview-palette';

type CountryFeature = GeoJSON.Feature<Geometry, Record<string, unknown>>;
type LinePath = { line: WorldLineView; path: [number, number][] };
type EndMark = { line: WorldLineView; position: [number, number]; end: string };
const END_GLYPH: Record<string, string> = { arrow: '›', bar: '⊣', dots: '●', 'double-arrow': '↔', diamond: '◆' };
const ISO_KEYS = ['ISO3166-1-Alpha-2', 'ISO_A2', 'iso_a2'] as const;
const iso2 = (feature: CountryFeature): string => {
  for (const key of ISO_KEYS) {
    const value = feature.properties?.[key];
    if (typeof value === 'string' && value && value !== '-99') return value.toUpperCase();
  }
  return '';
};

/** Control point that bows the line sideways by 18% of its length (always to the same side of from→to). */
function curveControl(line: WorldLineView): [number, number] {
  const [x0, y0] = line.fromCoord; const [x1, y1] = line.toCoord;
  const dx = x1 - x0; const dy = y1 - y0;
  const bow = 0.18;
  return [(x0 + x1) / 2 - dy * bow, (y0 + y1) / 2 + dx * bow];
}

/** Point at t on the quadratic curve from → control → to. */
function curveAt(line: WorldLineView, control: [number, number], t: number): [number, number] {
  const u = 1 - t;
  return [
    u * u * line.fromCoord[0] + 2 * u * t * control[0] + t * t * line.toCoord[0],
    u * u * line.fromCoord[1] + 2 * u * t * control[1] + t * t * line.toCoord[1],
  ];
}

/** Midpoint of the drawn curve (where the trend tag sits). */
export function curveMidpoint(line: WorldLineView): [number, number] {
  return curveAt(line, curveControl(line), 0.5);
}

const CURVE_STEPS = 32;
/** Dashed lines need finer sampling so each dash spans several vertices. */
const DASHED_CURVE_STEPS = 192;

function segmentedPath(line: WorldLineView): [number, number][][] {
  const control = curveControl(line);
  const points: [number, number][] = [];
  const dash = WORLD_RELATION_DASH[line.kind];
  const steps = dash ? DASHED_CURVE_STEPS : CURVE_STEPS;
  for (let i = 0; i <= steps; i++) points.push(curveAt(line, control, i / steps));
  if (!dash) return [points];
  // Pixel-pattern dashes are approximated by stable geographic segments along
  // the curve. At world zoom this keeps the distinction without a shader extension.
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
  if (!total) return [points];
  const periods = Math.max(2, Math.min(24, Math.ceil(total * 3)));
  const period = total / periods;
  const patternLength = dash.reduce((sum, part) => sum + part, 0);
  // Even pattern entries are "on" (drawn), odd entries are gaps.
  const isOn = (walked: number): boolean => {
    let at = ((walked % period) / period) * patternLength;
    for (let index = 0; index < dash.length; index++) {
      if (at <= dash[index]!) return index % 2 === 0;
      at -= dash[index]!;
    }
    return false;
  };
  const paths: [number, number][][] = [];
  let current: [number, number][] = [];
  let walked = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) walked += Math.hypot(points[i]![0] - points[i - 1]![0], points[i]![1] - points[i - 1]![1]);
    if (isOn(walked)) current.push(points[i]!);
    else if (current.length) {
      if (current.length > 1) paths.push(current);
      current = [];
    }
  }
  if (current.length > 1) paths.push(current);
  return paths.length ? paths : [points];
}

function lineTone(line: WorldLineView) {
  return line.worsening ? WORLD_TREND_STROKE.worsening : line.easing ? WORLD_TREND_STROKE.easing : WORLD_TREND_STROKE.steady;
}

function countryCenter(feature: CountryFeature): [number, number] | null {
  const geometry = feature.geometry;
  if (geometry.type !== 'Polygon' && geometry.type !== 'MultiPolygon') return null;
  const ring = geometry.type === 'Polygon' ? geometry.coordinates[0] : geometry.coordinates[0]?.[0];
  if (!ring?.length) return null;
  let longitude = 0;
  let latitude = 0;
  for (const point of ring) {
    longitude += point[0] ?? 0;
    latitude += point[1] ?? 0;
  }
  return [longitude / ring.length, latitude / ring.length];
}

function targetBracketPaths(center: [number, number]): [number, number][][] {
  // Geographic corner strokes keep the mark compact at the world overview zoom.
  const lon = 1.7 / Math.max(0.25, Math.cos(center[1] * Math.PI / 180));
  const lat = 1.5;
  const armX = lon * 0.36;
  const armY = lat * 0.36;
  return [
    [[center[0] - lon, center[1] + lat], [center[0] - lon + armX, center[1] + lat], [center[0] - lon, center[1] + lat - armY]],
    [[center[0] + lon, center[1] + lat], [center[0] + lon - armX, center[1] + lat], [center[0] + lon, center[1] + lat - armY]],
    [[center[0] - lon, center[1] - lat], [center[0] - lon + armX, center[1] - lat], [center[0] - lon, center[1] - lat + armY]],
    [[center[0] + lon, center[1] - lat], [center[0] + lon - armX, center[1] - lat], [center[0] + lon, center[1] - lat + armY]],
  ];
}

/** Hotspot rings; `pulse` (0–1) only changes the layer opacity uniform, so the pulse tick can swap this one layer cheaply. */
export function buildWorldHotspotLayer(view: WorldMapView, theme: ThemeName, pulse: number): Layer | null {
  if (!view.hotspots.length) return null;
  const opacity = 0.25 + 0.45 * (0.5 + 0.5 * Math.sin(pulse * Math.PI * 2));
  return new ScatterplotLayer({
    id: 'world-overview-hotspots', data: view.hotspots,
    getPosition: (hotspot: MapHotspot) => hotspot.coord,
    getRadius: (hotspot: MapHotspot) => hotspot.level >= 4 ? 22 : hotspot.level === 3 ? 16 : 12,
    radiusUnits: 'pixels', stroked: true, filled: false,
    getLineColor: WORLD_HOTSPOT_COLORS[theme],
    getLineWidth: 2, lineWidthUnits: 'pixels', pickable: true, opacity,
    onClick: (info) => {
      const hotspot = info.object as { iso2?: string } | undefined;
      if (hotspot?.iso2) window.dispatchEvent(new CustomEvent('wm:world:country-click', { detail: { code: hotspot.iso2 } }));
    },
    updateTriggers: { getLineColor: [theme] },
  });
}

export function buildWorldOverviewLayers(
  view: WorldMapView,
  countries: FeatureCollection,
  theme: ThemeName,
  hoverIso2: string | null,
  pulse = 0,
  /** Hotspots and target marks are deferred until idle to keep shader compilation off the first draw. */
  tactical = true,
): Layer[] {
  if (!countries.features.length) return [];
  const features = countries.features as CountryFeature[];
  const related = new Set(view.relatedIso2);
  const selected = view.selectedIso2;
  const lens = view.lens;
  const lensColors = lens ? lensPalette(lens.id, theme).steps.map(color => rgba(color)) : [];
  const missing = rgba(LENS_NO_DATA[theme]);
  const hovered = lens?.hovered ?? hoverIso2;
  const compareIndex = (code: string) => lens?.compare.indexOf(code) ?? -1;
  const layers: Layer[] = [new GeoJsonLayer<Record<string, unknown>>({
    id: 'world-overview-fill', data: countries,
    filled: true, stroked: true, pickable: true,
    getFillColor: (feature) => {
      const code = iso2(feature);
      const country = view.countries[code];
      if (lens) {
        const color = country?.level == null ? missing : lensColors[country.level]!;
        return lens.compare.length > 1 && compareIndex(code) < 0 ? [color[0], color[1], color[2], 128] : color;
      }
      const level = country?.level ?? 0;
      const dim = selected && iso2(feature) !== selected && !related.has(iso2(feature)) ? WORLD_DIM_OPACITY : 1;
      const color = (view.pressure ? PRESSURE_FILL : WORLD_FILL_COLORS)[theme][level]!;
      return [color[0], color[1], color[2], Math.round(color[3] * dim)];
    },
    getLineColor: (feature) => {
      const code = iso2(feature);
      if (lens) {
        const comparison = COMPARE_COLORS[theme][compareIndex(code)];
        if (comparison) return rgba(comparison);
        if (code === selected) return WORLD_LAND_SELECTED_STROKE[theme];
        if (code === hovered) return WORLD_LAND_HOVER_STROKE[theme];
        return rgba(LENS_BORDER[theme]);
      }
      if (code === selected || code === hoverIso2) return WORLD_TARGET_COLOR[theme];
      return view.pressure ? PRESSURE_RIM[theme][view.countries[code]?.level ?? 0]! : WORLD_LAND_STROKE[theme];
    },
    getLineWidth: (feature) => compareIndex(iso2(feature)) >= 0 ? 2.4 : iso2(feature) === selected ? WORLD_LAND_STROKE_WIDTH.selected : iso2(feature) === hovered ? WORLD_LAND_STROKE_WIDTH.hover
      : view.pressure ? PRESSURE_RIM_WIDTH[view.countries[iso2(feature)]?.level ?? 0]! : WORLD_LAND_STROKE_WIDTH.base,
    lineWidthUnits: 'pixels', lineWidthMinPixels: 0.5,
    updateTriggers: {
      getFillColor: lens ? [view.countries, lens.id, lens.compare, theme] : [view, theme],
      getLineColor: [view.countries, view.pressure, lens?.compare, theme, selected, hovered],
      getLineWidth: [view.countries, view.pressure, lens?.compare, selected, hovered],
    },
  })];

  if (tactical && view.hotspots.length) {
    const hotspotLayer = buildWorldHotspotLayer(view, theme, pulse);
    if (hotspotLayer) layers.push(hotspotLayer);
    layers.push(new TextLayer({
      id: 'world-overview-hotspot-labels', data: view.hotspots,
      getPosition: (hotspot: (typeof view.hotspots)[number]) => hotspot.coord,
      getText: (hotspot: (typeof view.hotspots)[number]) => hotspot.iso2,
      getColor: WORLD_TARGET_COLOR[theme], getSize: 8, sizeUnits: 'pixels',
      getTextAnchor: 'start', getAlignmentBaseline: 'center', characterSet: 'auto',
      getPixelOffset: [8, 0], pickable: false,
    }));
  }

  if (tactical && selected && !lens) {
    const selectedFeature = features.find((feature) => iso2(feature) === selected);
    const center = selectedFeature && countryCenter(selectedFeature);
    if (center) {
      layers.push(new PathLayer({
        id: 'world-overview-target', data: targetBracketPaths(center),
        getPath: (path) => path, getColor: WORLD_TARGET_COLOR[theme], getWidth: 2,
        widthUnits: 'pixels', capRounded: false, jointRounded: false, pickable: false,
      }));
      layers.push(new TextLayer({
        id: 'world-overview-target-label', data: [{ position: center, iso2: selected }],
        getPosition: (item: { position: [number, number] }) => [item.position[0], item.position[1] - 2.1],
        getText: (item: { iso2: string }) => `TARGET // ${item.iso2}`,
        getColor: WORLD_TARGET_COLOR[theme], getSize: 9, sizeUnits: 'pixels',
        getTextAnchor: 'middle', getAlignmentBaseline: 'top', characterSet: 'auto', pickable: false,
      }));
    }
  }

  const unrest = features.filter((feature) => view.countries[iso2(feature)]?.unrestOutline);
  if (unrest.length) layers.push(new GeoJsonLayer<Record<string, unknown>>({
    id: 'world-overview-unrest-outline', data: { type: 'FeatureCollection', features: unrest },
    filled: false, stroked: true, getLineColor: WORLD_UNREST_OUTLINE[theme], getLineWidth: 1.8,
    lineWidthUnits: 'pixels', pickable: false,
  }));

  for (const bloc of view.blocOutlines) {
    const members = new Set(bloc.members);
    const blocFeatures = features.filter((feature) => members.has(iso2(feature)));
    if (!blocFeatures.length) continue;
    const colors = WORLD_BLOC_COLORS[theme];
    layers.push(new GeoJsonLayer<Record<string, unknown>>({
      id: `world-overview-bloc-${bloc.blocId}`, data: { type: 'FeatureCollection', features: blocFeatures },
      filled: false, stroked: true, getLineColor: colors[bloc.colorIndex % colors.length], getLineWidth: 1.65,
      lineWidthUnits: 'pixels', pickable: false,
    }));
  }

  const lineData = view.lines.flatMap((line) => segmentedPath(line).map((path) => ({ line, path })));
  if (lineData.length) {
    layers.push(new PathLayer<LinePath>({
      id: 'world-overview-line-casing', data: lineData,
      getPath: (item) => item.path, getColor: WORLD_ARC_CASING[theme],
      getWidth: (item) => lineTone(item.line).width + (item.line.kind === 'alliance' ? ALLIANCE_EXTRA_WIDTH : 0) + 2.4,
      widthUnits: 'pixels', capRounded: true, jointRounded: true, pickable: false,
    }));
    layers.push(new PathLayer<LinePath>({
      id: 'world-overview-lines', data: lineData,
      getPath: (item) => item.path, getColor: (item) => {
        const color = WORLD_RELATION_COLORS[theme][item.line.kind];
        return [color[0], color[1], color[2], Math.round(color[3] * lineTone(item.line).opacity)];
      },
      getWidth: (item) => lineTone(item.line).width + (item.line.kind === 'alliance' ? ALLIANCE_EXTRA_WIDTH : 0),
      widthUnits: 'pixels', capRounded: true, jointRounded: true, pickable: true,
      onClick: (info) => {
        const line = (info.object as { line?: WorldLineView } | undefined)?.line;
        if (line) window.dispatchEvent(new CustomEvent('wm:world-line-click', { detail: { lineId: line.id } }));
      },
      updateTriggers: { getColor: [theme], getWidth: [view] },
    }));
    const endpoints = view.lines.flatMap((line): EndMark[] => {
      const end = WORLD_RELATION_END[line.kind];
      // Alliance and economic marks sit on both ends (●—●, ◆—◆); the others mark the target.
      const both = end === 'dots' || end === 'diamond';
      return both
        ? [{ line, position: line.fromCoord, end }, { line, position: line.toCoord, end }]
        : [{ line, position: line.toCoord, end }];
    });
    if (endpoints.length) layers.push(new TextLayer<EndMark>({
      id: 'world-overview-line-ends', data: endpoints,
      getPosition: (item) => item.position,
      getText: (item) => END_GLYPH[item.end] ?? '',
      getColor: (item) => WORLD_RELATION_COLORS[theme][item.line.kind],
      getSize: (item) => (item.end === 'dots' || item.end === 'diamond' ? 9 : 15),
      sizeUnits: 'pixels', getTextAnchor: 'middle', getAlignmentBaseline: 'center',
      characterSet: 'auto',
      pickable: false,
    }));
    const eligibleTags = view.lines.filter((line) => line.showTag && (line.worsening || line.easing));
    const tags = view.selectedIso2 ? eligibleTags : eligibleTags.slice(0, 6);
    if (tags.length) layers.push(new TextLayer<WorldLineView>({
      id: 'world-overview-line-tags', data: tags,
      getPosition: (line) => curveMidpoint(line),
      getText: (line) => line.worsening ? '▲ 악화' : '▼ 완화',
      getColor: (line) => WORLD_RELATION_COLORS[theme][line.kind], getSize: 11,
      sizeUnits: 'pixels', getTextAnchor: 'middle', getAlignmentBaseline: 'center',
      background: true, getBackgroundColor: theme === 'light' ? [255, 255, 255, 220] : [20, 22, 21, 220],
      backgroundPadding: [3, 2], characterSet: 'auto', pickable: false,
    }));
  }
  return layers;
}
