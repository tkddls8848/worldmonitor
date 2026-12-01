import type { FillLevel, ThemeName } from '@/types/world-overview';

const palettes = {
  dark: {
    pressure: ['#F59E0B', '#25332E', '#5C4D27', '#945D24', '#C44D29', '#E02848'],
    conflict: ['#F43F5E', '#25312D', '#5F4334', '#994D33', '#CE3B3B', '#F43F5E'],
    macro: ['#2DD4BF', '#C85A32', '#8F5A38', '#4A5954', '#257A78', '#2DD4BF'],
    inflation: ['#F6B02C', '#26332D', '#524B24', '#886921', '#C47B1B', '#F6B02C'],
    energy: ['#A3E635', '#213235', '#2C5452', '#4A7C59', '#84A93E', '#CBE34A'],
    financial: ['#A78BFA', '#232B35', '#3D3C63', '#614E94', '#8C66C4', '#BE8BF5'],
    displacement: ['#38BDF8', '#202F36', '#254D68', '#2B709E', '#3998D1', '#67C5F9'],
    gpr: ['#F472B6', '#2A2830', '#543952', '#864974', '#BC5A92', '#F478B4'],
    exposure: ['#FBBF24', '#232B2E', '#5E3852', '#9E4658', '#DA6842', '#FBBF24'],
    change: ['#E5A468', '#3699DF', '#335E80', '#46534F', '#A46038', '#FFAC53'],
  },
  light: {
    pressure: ['#B45309', '#F3F4ED', '#F4DFA0', '#E9AC63', '#D5673E', '#B11F3A'],
    conflict: ['#BE123C', '#F4F4EE', '#F2D5C2', '#E59876', '#C94B3E', '#8F122A'],
    macro: ['#0F766E', '#B5451E', '#E19C6B', '#ECEFE9', '#74BEB8', '#0F766E'],
    inflation: ['#B45309', '#F4F5EC', '#F5E8B3', '#ECC265', '#D48423', '#9A490D'],
    energy: ['#3F6212', '#F2F5EF', '#CDE1C6', '#8BB982', '#4B834D', '#21522B'],
    financial: ['#6D28D9', '#F3F3F7', '#DCD8F0', '#B3A3DE', '#8063C2', '#522D99'],
    displacement: ['#0369A1', '#F1F5F7', '#CBE1F2', '#8ABCE2', '#3B86C4', '#15518E'],
    gpr: ['#BE185D', '#F6F2F4', '#EDD1DF', '#D996B7', '#B64E83', '#7E1952'],
    exposure: ['#B45309', '#F4F3F1', '#EED5BF', '#E39C71', '#C6583E', '#7C1D42'],
    change: ['#A74C15', '#165A95', '#82B9E0', '#EFF1EB', '#F2BD82', '#B94D15'],
  },
} as const;

const paletteByLens: Record<string, keyof typeof palettes.dark> = {
  pressure: 'pressure', conflict: 'conflict', growth: 'macro', cycle: 'macro',
  inflation: 'inflation', debt: 'financial', trade: 'displacement', 'fuel-imports': 'energy',
  displacement: 'displacement', gpr: 'gpr', exposure: 'exposure',
  'fx-pressure': 'change', stocks: 'macro', 'news-tension': 'change', industrial: 'macro',
  advisories: 'pressure', earthquakes: 'energy', outbreaks: 'gpr', 'designation-stock': 'financial',
  change: 'change',
};

export const LENS_NO_DATA = { dark: '#161B19', light: '#E2E6E3' };
export const LENS_BORDER = { dark: '#28332E', light: '#B2BFBB' };
export const COMPARE_COLORS = {
  dark: ['#F3C159', '#38BDF8', '#F472B6'],
  light: ['#1D4ED8', '#0F766E', '#BE185D'],
} as const;

export function lensPalette(id: string, theme: ThemeName) {
  const [accent, ...steps] = palettes[theme][paletteByLens[id] ?? 'financial'];
  if (id === 'advisories') steps.splice(2, 1);
  return { accent, steps };
}

export function lensStep(score: number): FillLevel {
  return Math.max(0, Math.min(4, Math.floor(score / 20))) as FillLevel;
}

export function lensFill(id: string, theme: ThemeName, level: FillLevel | null | undefined): string {
  return level == null ? LENS_NO_DATA[theme] : lensPalette(id, theme).steps[level]!;
}

export function rgba(color: string): [number, number, number, number] {
  const value = Number.parseInt(color.slice(1), 16);
  return [value >> 16, (value >> 8) & 255, value & 255, 255];
}

export function swatchText(color: string): string {
  const [red, green, blue] = rgba(color).map(component => {
    const channel = component / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  const luminance = 0.2126 * red! + 0.7152 * green! + 0.0722 * blue!;
  return luminance > 0.179 ? '#000' : '#fff';
}
