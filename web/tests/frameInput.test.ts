import { describe, expect, it } from 'vitest';
import { frameCoordinates, hitTest } from '../src/ui/frameInput.ts';
import { stageSize, STAGE_MODES } from '../src/ui/stage.ts';
import { COLUMN_RIGHT, COLUMN_X, ICON_X, ICON_Y, slotTop } from '../src/ui/outdoorFrame.ts';

const SLOTS = [
  { key: 'S', label: 'Search' },
  { key: 'C', label: 'Check' },
];

describe('frameCoordinates', () => {
  it('maps the corners of a stage to the corners of the frame', () => {
    const rect = { left: 100, top: 50, width: 960, height: 720 };
    expect(frameCoordinates(100, 50, rect)).toEqual({ x: 0, y: 0 });
    expect(frameCoordinates(1059, 769, rect)).toEqual({ x: 319, y: 199 });
  });

  it('scales by the stage size', () => {
    const rect = { left: 0, top: 0, width: 640, height: 480 };
    expect(frameCoordinates(320, 240, rect)).toEqual({ x: 160, y: 100 });
    expect(frameCoordinates(6, 4.8, rect)).toEqual({ x: 3, y: 2 });
  });

  it('rejects points outside the stage', () => {
    const rect = { left: 10, top: 10, width: 320, height: 200 };
    expect(frameCoordinates(9, 100, rect)).toBeUndefined();
    expect(frameCoordinates(100, 9, rect)).toBeUndefined();
    expect(frameCoordinates(330, 100, rect)).toBeUndefined();
    expect(frameCoordinates(100, 210, rect)).toBeUndefined();
  });

  it('rejects an empty or invalid stage', () => {
    expect(frameCoordinates(0, 0, { left: 0, top: 0, width: 0, height: 100 })).toBeUndefined();
    expect(frameCoordinates(0, 0, { left: 0, top: 0, width: 100, height: 0 })).toBeUndefined();
    expect(frameCoordinates(Number.NaN, 0, { left: 0, top: 0, width: 100, height: 100 })).toBeUndefined();
  });

  it('agrees with the stage size of every scaling mode', () => {
    for (const mode of STAGE_MODES) {
      const size = stageSize(mode, 1700, 1300);
      const rect = { left: 20, top: 30, width: size.width, height: size.height };
      expect(frameCoordinates(rect.left, rect.top, rect)).toEqual({ x: 0, y: 0 });
      expect(frameCoordinates(rect.left + size.width - 1, rect.top + size.height - 1, rect)).toEqual({ x: 319, y: 199 });
      const middle = frameCoordinates(rect.left + size.width / 2, rect.top + size.height / 2, rect);
      expect(middle).toEqual({ x: 160, y: 100 });
    }
  });
});

describe('hitTest', () => {
  it('finds each command button by its rows and columns', () => {
    SLOTS.forEach((slot, n) => {
      const top = slotTop(n);
      for (const y of [top, top + 5, top + 11]) {
        expect(hitTest({ x: COLUMN_X, y }, SLOTS)).toEqual({ kind: 'command', key: slot.key });
        expect(hitTest({ x: COLUMN_RIGHT, y }, SLOTS)).toEqual({ kind: 'command', key: slot.key });
      }
    });
  });

  it('misses the gaps between buttons and beyond the last one', () => {
    expect(hitTest({ x: COLUMN_X, y: slotTop(0) + 12 }, SLOTS)).toBeUndefined();
    expect(hitTest({ x: COLUMN_X, y: slotTop(0) - 1 }, SLOTS)).toBeUndefined();
    expect(hitTest({ x: COLUMN_X, y: slotTop(2) }, SLOTS)).toBeUndefined();
  });

  it('misses the column outside its columns', () => {
    expect(hitTest({ x: COLUMN_X - 1, y: slotTop(0) + 6 }, SLOTS)).toBeUndefined();
    expect(hitTest({ x: COLUMN_RIGHT + 1, y: slotTop(0) + 6 }, SLOTS)).toBeUndefined();
  });

  it('maps the direction pad as a rosette', () => {
    const cells: [number, number, number, number][] = [
      [0, 0, -1, -1],
      [1, 0, 0, -1],
      [2, 0, 1, -1],
      [0, 1, -1, 0],
      [2, 1, 1, 0],
      [0, 2, -1, 1],
      [1, 2, 0, 1],
      [2, 2, 1, 1],
    ];
    for (const [column, row, dx, dy] of cells) {
      const left = ICON_X + column * 11;
      const top = ICON_Y + row * 9;
      for (const [x, y] of [
        [left, top],
        [left + 9, top + 7],
      ])
        expect(hitTest({ x, y }, [])).toEqual({ kind: 'direction', dx, dy });
    }
  });

  it('leaves the centre inert and the gaps between icons empty', () => {
    expect(hitTest({ x: ICON_X + 11 + 5, y: ICON_Y + 9 + 4 }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X + 10, y: ICON_Y }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X, y: ICON_Y + 8 }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X - 1, y: ICON_Y }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X, y: ICON_Y - 1 }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X + 32, y: ICON_Y }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X + 33, y: ICON_Y }, [])).toBeUndefined();
    expect(hitTest({ x: ICON_X, y: ICON_Y + 27 }, [])).toBeUndefined();
  });

  it('misses the map window and the text area', () => {
    expect(hitTest({ x: 100, y: 100 }, SLOTS)).toBeUndefined();
    expect(hitTest({ x: 10, y: 190 }, SLOTS)).toBeUndefined();
  });
});
