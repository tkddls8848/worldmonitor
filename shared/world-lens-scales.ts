import type { LensId } from './world-lenses';

type LensScale =
  | { kind: 'count'; knots: readonly [number, number, number, number, number] }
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
};

export const lensScaleFor = (id: string): LensScale | undefined =>
  Object.prototype.hasOwnProperty.call(WORLD_LENS_SCALES, id) ? WORLD_LENS_SCALES[id as LensId] : undefined;

export function lensClassCuts(scale: LensScale): readonly number[] {
  if (scale.kind === 'count') return scale.knots.slice(1, 4);
  return scale.kind === 'diverging'
    ? [scale.knots[1], scale.knots[2], scale.knots[4], scale.knots[5]]
    : scale.knots.slice(1, 5);
}

const SCORES = {
  count: [20, 40, 60, 80, 100],
  linear: [0, 20, 40, 60, 80, 100],
  diverging: [0, 20, 40, 50, 60, 80, 100],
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
  return 100;
}

export function describeLensScale(lens: LensId, unit: string): string {
  const scale = WORLD_LENS_SCALES[lens];
  const method = scale.kind === 'count'
    ? 'Zero scores 0. Positive values interpolate logarithmically between successive goalposts.'
    : 'Values interpolate linearly between successive goalposts.';
  return `${method} Goalposts (${unit}): ${scale.knots.join(', ')} map to ${SCORES[scale.kind].join(', ')}. Values beyond the goalposts are clamped. Ranks use raw values${scale.kind === 'count' ? ' and exclude zeros' : ''}. Equal ranked values share a rank.`;
}
