import { describe, expect, it } from 'vitest';
import {
  DEFAULT_STAGE_MODE,
  STAGE_KEY,
  loadStageMode,
  parseStageMode,
  stageSize,
  storeStageMode,
  type StageStorage,
} from '../src/ui/stage.ts';

const memory = (initial?: string): StageStorage & { value: string | undefined } => {
  const box = { value: initial } as StageStorage & { value: string | undefined };
  box.getItem = (key) => (key === STAGE_KEY ? (box.value ?? null) : null);
  box.setItem = (key, value) => {
    if (key === STAGE_KEY) box.value = value;
  };
  return box;
};

describe('stageSize', () => {
  it('stretches a whole-number width to 4:3', () => {
    expect(stageSize('stretch', 1000, 800)).toEqual({ width: 960, height: 720, factor: 3 });
  });

  it('is limited by the height when the window is wide', () => {
    expect(stageSize('stretch', 3000, 500)).toEqual({ width: 640, height: 480, factor: 2 });
  });

  it('is limited by the width when the window is tall', () => {
    expect(stageSize('stretch', 700, 3000)).toEqual({ width: 640, height: 480, factor: 2 });
  });

  it('takes a single whole step when that is all that fits', () => {
    expect(stageSize('stretch', 330, 250)).toEqual({ width: 320, height: 240, factor: 1 });
  });

  it('falls back to a fitted size when one whole step does not fit', () => {
    expect(stageSize('stretch', 300, 1000)).toEqual({ width: 300, height: 225, factor: 0 });
  });

  it('takes 5 by 6 pixel steps in the exact mode', () => {
    expect(stageSize('exact', 1700, 1300)).toEqual({ width: 1600, height: 1200, factor: 5 });
    expect(stageSize('exact', 3300, 2500)).toEqual({ width: 3200, height: 2400, factor: 10 });
  });

  it('is limited by the smaller side in the exact mode', () => {
    expect(stageSize('exact', 3300, 1300)).toEqual({ width: 1600, height: 1200, factor: 5 });
  });

  it('fits the window when the exact mode does not fit', () => {
    expect(stageSize('exact', 1500, 1100)).toEqual({ width: 1466, height: 1099, factor: 0 });
  });

  it('fits the largest 4:3 size', () => {
    expect(stageSize('fit', 1000, 600)).toEqual({ width: 800, height: 600, factor: 0 });
    expect(stageSize('fit', 600, 1000)).toEqual({ width: 600, height: 450, factor: 0 });
  });

  it('never exceeds the space it is given', () => {
    for (const mode of ['exact', 'stretch', 'fit'] as const) {
      for (const [width, height] of [
        [333, 777],
        [1024, 768],
        [1919, 1079],
        [50, 50],
        [4000, 3000],
      ]) {
        const size = stageSize(mode, width, height);
        expect(size.width).toBeLessThanOrEqual(width);
        expect(size.height).toBeLessThanOrEqual(height);
      }
    }
  });

  it('gives an empty stage for no space or bad numbers', () => {
    expect(stageSize('stretch', 0, 500)).toEqual({ width: 0, height: 0, factor: 0 });
    expect(stageSize('fit', -5, 500)).toEqual({ width: 0, height: 0, factor: 0 });
    expect(stageSize('exact', Number.NaN, 500)).toEqual({ width: 0, height: 0, factor: 0 });
    expect(stageSize('stretch', Number.POSITIVE_INFINITY, 500)).toEqual({ width: 0, height: 0, factor: 0 });
  });
});

describe('stage mode storage', () => {
  it('defaults to the stretched mode', () => {
    expect(DEFAULT_STAGE_MODE).toBe('stretch');
    expect(loadStageMode(memory())).toBe('stretch');
    expect(loadStageMode(undefined)).toBe('stretch');
  });

  it('round-trips each mode', () => {
    for (const mode of ['exact', 'stretch', 'fit'] as const) {
      const box = memory();
      storeStageMode(box, mode);
      expect(loadStageMode(box)).toBe(mode);
    }
  });

  it('falls back to the default for any other stored value', () => {
    for (const value of ['', 'Exact', 'wide', '5', 'null', 'stretch ']) expect(loadStageMode(memory(value))).toBe('stretch');
    expect(parseStageMode(null)).toBe('stretch');
  });

  it('survives storage that throws', () => {
    const broken: StageStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('full');
      },
    };
    expect(loadStageMode(broken)).toBe('stretch');
    expect(() => storeStageMode(broken, 'fit')).not.toThrow();
  });

  it('writes under its own key', () => {
    const seen: string[] = [];
    storeStageMode({ getItem: () => null, setItem: (key) => seen.push(key) }, 'fit');
    expect(seen).toEqual(['wizards-crown-display']);
  });
});
