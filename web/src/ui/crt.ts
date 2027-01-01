export interface FilterChoice {
  id: string;
  label: string;
}

export const FILTERS: readonly FilterChoice[] = [
  { id: 'crt', label: 'CRT' },
  { id: 'hyllian', label: 'CRT (Hyllian)' },
  { id: 'none', label: 'None (plain pixels)' },
];
export const DEFAULT_FILTER = 'crt';
export const FILTER_KEY = 'wizards-crown-filter';

export interface FilterStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function parseFilter(value: string | null): string {
  return FILTERS.find((filter) => filter.id === value)?.id ?? DEFAULT_FILTER;
}

export function loadFilter(storage: FilterStorage | undefined): string {
  try {
    return parseFilter(storage?.getItem(FILTER_KEY) ?? null);
  } catch {
    return DEFAULT_FILTER;
  }
}

export function storeFilter(storage: FilterStorage | undefined, id: string): void {
  try {
    storage?.setItem(FILTER_KEY, id);
  } catch {
    return;
  }
}

export interface CrtParams {
  scanlines: number;
  mask: number;
  curvature: number;
  vignette: number;
  brightness: number;
  sharpness: number;
  bloom: number;
}

export const CRT_DEFAULTS: Readonly<CrtParams> = {
  scanlines: 0.35,
  mask: 0.25,
  curvature: 0.03,
  vignette: 0.25,
  brightness: 1.1,
  sharpness: 0.6,
  bloom: 0.12,
};

const CRT_LIMITS: Readonly<Record<keyof CrtParams, readonly [number, number]>> = {
  scanlines: [0, 1],
  mask: [0, 1],
  curvature: [0, 0.2],
  vignette: [0, 1],
  brightness: [0.5, 2],
  sharpness: [0, 0.95],
  bloom: [0, 0.5],
};

export function clampParams(input: Partial<Record<keyof CrtParams, number>>): CrtParams {
  const out: CrtParams = { ...CRT_DEFAULTS };
  for (const key of Object.keys(CRT_LIMITS) as (keyof CrtParams)[]) {
    const value = input[key];
    if (typeof value !== 'number' || !Number.isFinite(value)) continue;
    const [low, high] = CRT_LIMITS[key];
    out[key] = Math.min(high, Math.max(low, value));
  }
  return out;
}

export function scanlineWeight(fraction: number, strength: number): number {
  const distance = Math.abs(fraction - Math.floor(fraction) - 0.5) * 2;
  return 1 - strength * distance * distance;
}

export function maskWeights(pixelX: number, strength: number): [number, number, number] {
  const phase = ((Math.floor(pixelX) % 3) + 3) % 3;
  const weight = (channel: number) => 1 + (phase === channel ? 3 : 0) * strength - strength;
  return [weight(0), weight(1), weight(2)];
}

export interface Curved {
  x: number;
  y: number;
  inside: boolean;
}

export function curve(x: number, y: number, amount: number): Curved {
  const cx = x * 2 - 1;
  const cy = y * 2 - 1;
  const bx = cx * (1 + amount * cy * cy);
  const by = cy * (1 + amount * cx * cx);
  return { x: bx * 0.5 + 0.5, y: by * 0.5 + 0.5, inside: Math.abs(bx) <= 1 && Math.abs(by) <= 1 };
}

export function vignetteWeight(x: number, y: number, strength: number): number {
  const cx = x * 2 - 1;
  const cy = y * 2 - 1;
  return Math.max(0, 1 - strength * (cx * cx + cy * cy) * 0.5);
}

export function neighbourWeight(fraction: number, sharpness: number): number {
  const distance = Math.abs(fraction - Math.floor(fraction) - 0.5);
  const scaled = (distance * 2 - sharpness) / (1 - sharpness + 0.0001);
  return 0.5 * Math.min(1, Math.max(0, scaled));
}

export type SourceFit = 'fill' | 'contain';

export interface UnitRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export function sourceRect(sourceWidth: number, sourceHeight: number, outputWidth: number, outputHeight: number, fit: SourceFit): UnitRect {
  const full = { x: 0, y: 0, width: 1, height: 1 };
  if (fit === 'fill') return full;
  if (!(sourceWidth > 0 && sourceHeight > 0 && outputWidth > 0 && outputHeight > 0)) return full;
  const sourceAspect = sourceWidth / sourceHeight;
  const outputAspect = outputWidth / outputHeight;
  if (sourceAspect > outputAspect) {
    const height = outputAspect / sourceAspect;
    return { x: 0, y: (1 - height) / 2, width: 1, height };
  }
  const width = sourceAspect / outputAspect;
  return { x: (1 - width) / 2, y: 0, width, height: 1 };
}

export function toSource(x: number, y: number, rect: UnitRect): { x: number; y: number; inside: boolean } {
  const sx = (x - rect.x) / rect.width;
  const sy = (y - rect.y) / rect.height;
  return { x: sx, y: sy, inside: sx >= 0 && sx <= 1 && sy >= 0 && sy <= 1 };
}

export interface SourceState {
  hidden: boolean;
  width: number;
  height: number;
}

export function topVisible(sources: readonly SourceState[]): number {
  for (let n = sources.length - 1; n >= 0; n--) {
    const source = sources[n];
    if (source && !source.hidden && source.width > 0 && source.height > 0) return n;
  }
  return -1;
}
