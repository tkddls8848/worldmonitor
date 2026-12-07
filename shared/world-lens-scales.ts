import type { LensId } from './world-lenses';

type LensScale =
  | { kind: 'count'; knots: readonly [number, number, number, number, number] }
  | { kind: 'ordinal'; knots: readonly [number, number, number, number] }
  | { kind: 'linear'; knots: readonly [number, number, number, number, number, number] }
  | { kind: 'diverging'; knots: readonly [number, number, number, number, number, number, number] };

// In raw units. The first and last positive knots set the display limits.
export const WORLD_LENS_SCALES: Readonly<Record<LensId, LensScale>> = {
  conflict: { kind: 'count', knots: [1, 10, 100, 1_000, 10_000] },
  displacement: { kind: 'count', knots: [1, 100, 1_000, 100_000, 1_000_000] },
  pressure: { kind: 'count', knots: [1, 5, 8, 15, 50] },
  growth: { kind: 'diverging', knots: [-6, -2, -0.5, 0, 2, 5, 10] },
  cycle: { kind: 'diverging', knots: [97, 99, 99.75, 100, 100.25, 101, 103] },
  inflation: { kind: 'linear', knots: [-3, 0, 2, 4, 8, 20] },
  debt: { kind: 'linear', knots: [0, 30, 50, 70, 100, 150] },
  trade: { kind: 'linear', knots: [0, 45, 65, 90, 125, 200] },
  'fuel-imports': { kind: 'linear', knots: [0, 5, 10, 15, 25, 40] },
  gpr: { kind: 'linear', knots: [0, 0.05, 0.12, 0.25, 0.5, 1.5] },
  'fx-pressure': { kind: 'diverging', knots: [-12, -4, -1, 0, 1, 4, 12] },
  stocks: { kind: 'diverging', knots: [-20, -7, -2, 0, 2, 7, 20] },
  'news-tension': { kind: 'diverging', knots: [-15, -5, -1, 0, 1, 5, 15] },
  industrial: { kind: 'diverging', knots: [-50, -20, -5, 0, 5, 20, 50] },
  advisories: { kind: 'ordinal', knots: [1, 2, 3, 4] },
  earthquakes: { kind: 'count', knots: [1, 2, 3, 5, 10] },
  outbreaks: { kind: 'count', knots: [1, 2, 3, 5, 10] },
  'designation-stock': { kind: 'count', knots: [1, 10, 100, 1_000, 10_000] },
};

// Inner and outer thresholds, symmetric about zero, in each lens's raw units.
const CHANGE_THRESHOLDS: Readonly<Record<LensId, readonly [number, number]>> = {
  conflict: [10, 100], growth: [0.25, 1], inflation: [0.25, 1], debt: [1, 5],
  trade: [1, 5], 'fuel-imports': [0.5, 2], displacement: [100, 1_000],
  pressure: [1, 5], cycle: [0.1, 0.5], gpr: [0.05, 0.25],
  'fx-pressure': [1, 4], stocks: [2, 7], 'news-tension': [1, 5], industrial: [2, 10],
  advisories: [1, 2], earthquakes: [1, 4], outbreaks: [1, 3], 'designation-stock': [1, 10],
};

// Lenses whose change is the series' own return over the horizon: a month moves further than a week.
const HORIZON_CHANGE_THRESHOLDS: Readonly<Partial<Record<string, Record<7 | 30, readonly [number, number]>>>> = {
  'fx-pressure': { 7: [0.5, 2], 30: [1, 4] },
  stocks: { 7: [1, 4], 30: [2, 7] },
};

export function lensChangeThresholds(id: string, horizon: 7 | 30 = 30): readonly [number, number] {
  const own = HORIZON_CHANGE_THRESHOLDS[id];
  if (own) return own[horizon];
  return Object.prototype.hasOwnProperty.call(CHANGE_THRESHOLDS, id) ? CHANGE_THRESHOLDS[id as LensId] : [1, 5];
}

export function lensChangeClass(id: string, delta: number, horizon: 7 | 30 = 30): 0 | 1 | 2 | 3 | 4 {
  const [inner, outer] = lensChangeThresholds(id, horizon);
  if (delta <= -outer) return 0;
  if (delta <= -inner) return 1;
  if (delta >= outer) return 4;
  if (delta >= inner) return 3;
  return 2;
}

/** Direction of a change, independent of whether a higher lens value is good or bad: red fell, teal rose. */
export type LensChangeTone = 'down' | 'flat' | 'up';

export function lensChangeTone(id: string, delta: number, horizon: 7 | 30 = 30): LensChangeTone {
  const cls = lensChangeClass(id, delta, horizon);
  return cls <= 1 ? 'down' : cls >= 3 ? 'up' : 'flat';
}

export const lensScaleFor = (id: string): LensScale | undefined =>
  Object.prototype.hasOwnProperty.call(WORLD_LENS_SCALES, id) ? WORLD_LENS_SCALES[id as LensId] : undefined;

export function lensClassCuts(scale: LensScale): readonly number[] {
  if (scale.kind === 'count') return scale.knots.slice(1, 4);
  if (scale.kind === 'ordinal') return scale.knots.slice(1);
  return scale.kind === 'diverging'
    ? [scale.knots[1], scale.knots[2], scale.knots[4], scale.knots[5]]
    : scale.knots.slice(1, 5);
}

const SCORES = {
  count: [20, 40, 60, 80, 100],
  linear: [0, 20, 40, 60, 80, 100],
  diverging: [0, 20, 40, 50, 60, 80, 100],
  ordinal: [0, 20, 40, 60],
} as const;

export function lensDisplay(lens: LensId, value: number): number {
  const { kind, knots } = WORLD_LENS_SCALES[lens];
  if (kind === 'count' && value === 0) return 0;
  const scores = SCORES[kind];
  for (const [index, upper] of knots.entries()) {
    if (value > upper) continue;
    if (index === 0) return scores[0];
    const lower = knots[index - 1]!;
    const fraction = kind === 'count'
      ? Math.log(value / lower) / Math.log(upper / lower)
      : (value - lower) / (upper - lower);
    const from = scores[index - 1]!;
    return from + (scores[index]! - from) * fraction;
  }
  return scores[scores.length - 1]!;
}

export function lensDisplayClass(score: number): 0 | 1 | 2 | 3 | 4 {
  return Math.max(0, Math.min(4, Math.floor(score / 20))) as 0 | 1 | 2 | 3 | 4;
}

export function describeLensScale(lens: LensId, unit: string): string {
  const scale = WORLD_LENS_SCALES[lens];
  if (scale.kind === 'ordinal') return 'The four published tiers are four discrete classes. Equal tiers share a rank.';
  const method = scale.kind === 'count'
    ? 'Zero scores 0. Positive values interpolate logarithmically between successive goalposts.'
    : 'Values interpolate linearly between successive goalposts.';
  return `${method} Goalposts (${unit}): ${scale.knots.join(', ')} map to ${SCORES[scale.kind].join(', ')}. Values beyond the goalposts are clamped. Ranks use raw values${scale.kind === 'count' ? ' and exclude zeros' : ''}. Equal ranked values share a rank.`;
}
