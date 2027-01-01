export type StageMode = 'exact' | 'stretch' | 'fit';

export const STAGE_MODES: readonly StageMode[] = ['exact', 'stretch', 'fit'];
export const DEFAULT_STAGE_MODE: StageMode = 'stretch';
export const STAGE_KEY = 'wizards-crown-display';

export const FRAME_WIDTH = 320;
export const FRAME_HEIGHT = 200;

const PIXEL_HEIGHT_NUMERATOR = 6;
const PIXEL_HEIGHT_DENOMINATOR = 5;
const STRETCHED_HEIGHT = (FRAME_HEIGHT * PIXEL_HEIGHT_NUMERATOR) / PIXEL_HEIGHT_DENOMINATOR;
const EXACT_STEP = PIXEL_HEIGHT_DENOMINATOR;

export interface StageSize {
  width: number;
  height: number;
  factor: number;
}

export interface StageStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

const usable = (value: number): number => (Number.isFinite(value) && value > 0 ? value : 0);

function fitSize(availableWidth: number, availableHeight: number): StageSize {
  const width = Math.floor(Math.min(availableWidth, (availableHeight * 4) / 3));
  return { width, height: Math.floor((width * 3) / 4), factor: 0 };
}

export function stageSize(mode: StageMode, availableWidth: number, availableHeight: number): StageSize {
  const wide = usable(availableWidth);
  const tall = usable(availableHeight);
  if (mode === 'exact') {
    const steps = Math.floor(Math.min(wide / (FRAME_WIDTH * EXACT_STEP), tall / (STRETCHED_HEIGHT * EXACT_STEP)));
    if (steps >= 1) {
      return {
        width: FRAME_WIDTH * EXACT_STEP * steps,
        height: STRETCHED_HEIGHT * EXACT_STEP * steps,
        factor: EXACT_STEP * steps,
      };
    }
    return fitSize(wide, tall);
  }
  if (mode === 'stretch') {
    const factor = Math.floor(Math.min(wide / FRAME_WIDTH, tall / STRETCHED_HEIGHT));
    if (factor >= 1) return { width: FRAME_WIDTH * factor, height: STRETCHED_HEIGHT * factor, factor };
    return fitSize(wide, tall);
  }
  return fitSize(wide, tall);
}

export function parseStageMode(value: string | null): StageMode {
  return STAGE_MODES.find((mode) => mode === value) ?? DEFAULT_STAGE_MODE;
}

export function loadStageMode(storage: StageStorage | undefined): StageMode {
  try {
    return parseStageMode(storage?.getItem(STAGE_KEY) ?? null);
  } catch {
    return DEFAULT_STAGE_MODE;
  }
}

export function storeStageMode(storage: StageStorage | undefined, mode: StageMode): void {
  try {
    storage?.setItem(STAGE_KEY, mode);
  } catch {
    return;
  }
}
