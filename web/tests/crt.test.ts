import { describe, expect, it } from 'vitest';
import {
  CRT_DEFAULTS,
  DEFAULT_FILTER,
  FILTERS,
  FILTER_KEY,
  clampParams,
  curve,
  loadFilter,
  maskWeights,
  neighbourWeight,
  parseFilter,
  scanlineWeight,
  sourceRect,
  storeFilter,
  toSource,
  topVisible,
  vignetteWeight,
  type FilterStorage,
} from '../src/ui/crt.ts';

const memory = (initial?: string): FilterStorage & { value: string | undefined } => {
  const box = { value: initial } as FilterStorage & { value: string | undefined };
  box.getItem = (key) => (key === FILTER_KEY ? (box.value ?? null) : null);
  box.setItem = (key, value) => {
    if (key === FILTER_KEY) box.value = value;
  };
  return box;
};

describe('filter choice', () => {
  it('defaults to the CRT filter and lists more than one choice', () => {
    expect(DEFAULT_FILTER).toBe('crt');
    expect(FILTERS.map((filter) => filter.id)).toEqual(['crt', 'hyllian', 'none']);
  });

  it('parses known values and falls back on anything else', () => {
    expect(parseFilter('none')).toBe('none');
    expect(parseFilter('crt')).toBe('crt');
    expect(parseFilter('sepia')).toBe('crt');
    expect(parseFilter(null)).toBe('crt');
    expect(parseFilter('')).toBe('crt');
  });

  it('round trips through storage under its own key', () => {
    const storage = memory();
    storeFilter(storage, 'none');
    expect(storage.value).toBe('none');
    expect(loadFilter(storage)).toBe('none');
    expect(FILTER_KEY).toBe('wizards-crown-filter');
  });

  it('falls back on a bad stored value or missing storage', () => {
    expect(loadFilter(memory('garbage'))).toBe('crt');
    expect(loadFilter(undefined)).toBe('crt');
  });

  it('survives storage that throws', () => {
    const broken: FilterStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
    };
    expect(loadFilter(broken)).toBe('crt');
    expect(() => storeFilter(broken, 'none')).not.toThrow();
    expect(() => storeFilter(undefined, 'none')).not.toThrow();
  });
});

describe('clampParams', () => {
  it('returns the defaults for no input', () => {
    expect(clampParams({})).toEqual(CRT_DEFAULTS);
  });

  it('keeps values inside their limits', () => {
    const clamped = clampParams({ scanlines: 5, mask: -1, curvature: 9, vignette: 2, brightness: 0, sharpness: 1, bloom: 3 });
    expect(clamped).toEqual({ scanlines: 1, mask: 0, curvature: 0.2, vignette: 1, brightness: 0.5, sharpness: 0.95, bloom: 0.5 });
  });

  it('ignores values that are not finite numbers', () => {
    const clamped = clampParams({ scanlines: Number.NaN, mask: Number.POSITIVE_INFINITY });
    expect(clamped.scanlines).toBe(CRT_DEFAULTS.scanlines);
    expect(clamped.mask).toBe(CRT_DEFAULTS.mask);
  });

  it('clamps brightness at both ends', () => {
    expect(clampParams({ brightness: 9 }).brightness).toBe(2);
    expect(clampParams({ brightness: 0.1 }).brightness).toBe(0.5);
  });

  it('keeps the defaults subtle', () => {
    expect(CRT_DEFAULTS).toEqual({
      scanlines: 0.35,
      mask: 0.25,
      curvature: 0.03,
      vignette: 0.25,
      brightness: 1.1,
      sharpness: 0.6,
      bloom: 0.12,
    });
  });

  it('passes an in-range value through', () => {
    expect(clampParams({ bloom: 0.3 }).bloom).toBe(0.3);
  });
});

describe('scanlineWeight', () => {
  it('is brightest at the centre of a source row and darkest at the gap', () => {
    const centre = scanlineWeight(0.5, 0.4);
    const edge = scanlineWeight(0, 0.4);
    expect(centre).toBe(1);
    expect(edge).toBeCloseTo(0.6, 10);
    expect(scanlineWeight(0.25, 0.4)).toBeLessThan(centre);
    expect(scanlineWeight(0.25, 0.4)).toBeGreaterThan(edge);
  });

  it('is periodic over whole source rows', () => {
    expect(scanlineWeight(3.25, 0.4)).toBeCloseTo(scanlineWeight(0.25, 0.4), 10);
  });

  it('does nothing at zero strength and reaches black at full strength in the gap', () => {
    expect(scanlineWeight(0.1, 0)).toBe(1);
    expect(scanlineWeight(0, 1)).toBe(0);
  });
});

describe('maskWeights', () => {
  it('lights one channel per output pixel in a period of three', () => {
    expect(maskWeights(0, 1)).toEqual([3, 0, 0]);
    expect(maskWeights(1, 1)).toEqual([0, 3, 0]);
    expect(maskWeights(2, 1)).toEqual([0, 0, 3]);
    expect(maskWeights(3, 1)).toEqual(maskWeights(0, 1));
  });

  it('keeps the average brightness at one for any strength', () => {
    for (const strength of [0, 0.25, 0.6, 1]) {
      const [r, g, b] = maskWeights(1, strength);
      expect((r + g + b) / 3).toBeCloseTo(1, 10);
    }
  });

  it('is flat at zero strength', () => {
    expect(maskWeights(1, 0)).toEqual([1, 1, 1]);
  });

  it('works for negative pixel positions', () => {
    expect(maskWeights(-1, 1)).toEqual([0, 0, 3]);
  });
});

describe('curve', () => {
  it('maps the centre to the centre', () => {
    const centre = curve(0.5, 0.5, 0.05);
    expect(centre.x).toBeCloseTo(0.5, 10);
    expect(centre.y).toBeCloseTo(0.5, 10);
    expect(centre.inside).toBe(true);
  });

  it('pushes the edges outward and cuts the corners', () => {
    const near = curve(0.9, 0.9, 0.05);
    expect(Math.abs(near.x - 0.5)).toBeGreaterThan(0.4);
    expect(curve(1, 1, 0.05).inside).toBe(false);
    expect(curve(0, 0, 0.05).inside).toBe(false);
  });

  it('keeps the middle of each edge inside', () => {
    expect(curve(1, 0.5, 0.05).inside).toBe(true);
    expect(curve(0.5, 0, 0.05).inside).toBe(true);
  });

  it('is the identity at zero strength', () => {
    const same = curve(0.2, 0.7, 0);
    expect(same.x).toBeCloseTo(0.2, 10);
    expect(same.y).toBeCloseTo(0.7, 10);
    expect(same.inside).toBe(true);
  });
});

describe('vignetteWeight', () => {
  it('is one in the centre and darkest in the corners', () => {
    expect(vignetteWeight(0.5, 0.5, 0.4)).toBe(1);
    expect(vignetteWeight(0, 0, 0.4)).toBeCloseTo(0.6, 10);
    expect(vignetteWeight(0.25, 0.5, 0.4)).toBeLessThan(1);
  });

  it('never goes negative', () => {
    expect(vignetteWeight(0, 0, 5)).toBe(0);
  });
});

describe('neighbourWeight', () => {
  it('keeps pixel centres sharp and blends toward the boundary', () => {
    expect(neighbourWeight(0.5, 0.6)).toBe(0);
    expect(neighbourWeight(0.7, 0.6)).toBe(0);
    expect(neighbourWeight(0.9, 0.6)).toBeGreaterThan(0);
    expect(neighbourWeight(1, 0.6)).toBeCloseTo(0.5, 3);
    expect(neighbourWeight(0, 0.6)).toBeCloseTo(0.5, 3);
  });

  it('is symmetric about the centre', () => {
    expect(neighbourWeight(0.3, 0.2)).toBeCloseTo(neighbourWeight(0.7, 0.2), 10);
  });

  it('blends more when sharpness is lower', () => {
    expect(neighbourWeight(0.8, 0)).toBeGreaterThan(neighbourWeight(0.8, 0.8));
  });
});

describe('sourceRect and toSource', () => {
  it('fills the whole output for a fill source', () => {
    expect(sourceRect(320, 200, 960, 720, 'fill')).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('letterboxes a wide source inside a 4:3 output', () => {
    const rect = sourceRect(640, 200, 960, 720, 'contain');
    expect(rect.width).toBe(1);
    expect(rect.height).toBeCloseTo(4 / 3 / (640 / 200), 10);
    expect(rect.y).toBeCloseTo((1 - rect.height) / 2, 10);
  });

  it('pillarboxes a square source inside a 4:3 output', () => {
    const rect = sourceRect(360, 360, 960, 720, 'contain');
    expect(rect.height).toBe(1);
    expect(rect.width).toBeCloseTo(0.75, 10);
    expect(rect.x).toBeCloseTo(0.125, 10);
  });

  it('fills when the source has the output aspect', () => {
    const rect = sourceRect(320, 240, 960, 720, 'contain');
    expect(rect.width).toBeCloseTo(1, 10);
    expect(rect.height).toBeCloseTo(1, 10);
  });

  it('falls back to the full rectangle for unusable sizes', () => {
    expect(sourceRect(0, 200, 960, 720, 'contain')).toEqual({ x: 0, y: 0, width: 1, height: 1 });
    expect(sourceRect(320, 200, 0, 720, 'contain')).toEqual({ x: 0, y: 0, width: 1, height: 1 });
  });

  it('maps output coordinates to source coordinates and flags the outside', () => {
    const rect = { x: 0.125, y: 0, width: 0.75, height: 1 };
    expect(toSource(0.5, 0.5, rect)).toEqual({ x: 0.5, y: 0.5, inside: true });
    expect(toSource(0.05, 0.5, rect).inside).toBe(false);
    expect(toSource(0.95, 0.5, rect).inside).toBe(false);
    expect(toSource(0.125, 0, rect)).toEqual({ x: 0, y: 0, inside: true });
    expect(toSource(0.875, 1, rect)).toEqual({ x: 1, y: 1, inside: true });
  });
});

describe('topVisible', () => {
  const shown = { hidden: false, width: 320, height: 200 };

  it('picks the last visible source', () => {
    expect(topVisible([shown, shown, { ...shown, hidden: true }])).toBe(1);
    expect(topVisible([shown, shown, shown])).toBe(2);
  });

  it('skips hidden sources and empty canvases', () => {
    expect(topVisible([shown, { ...shown, hidden: true }, { ...shown, width: 0 }, { ...shown, height: 0 }])).toBe(0);
  });

  it('puts the dungeon view above the map and below the battle', () => {
    const [frame, map, dungeon, battle] = [shown, shown, shown, { ...shown, hidden: true }];
    expect(topVisible([frame, map, dungeon, battle])).toBe(2);
    expect(topVisible([frame, map, dungeon, { ...battle, hidden: false }])).toBe(3);
  });

  it('reports no source when none can be shown', () => {
    expect(topVisible([])).toBe(-1);
    expect(
      topVisible([
        { ...shown, hidden: true },
        { ...shown, width: 0 },
      ]),
    ).toBe(-1);
  });
});
