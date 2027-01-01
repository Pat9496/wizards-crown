import { describe, expect, it } from 'vitest';
import type { MapTiles } from '../src/data/tilesets.ts';
import { TILE_SIZE } from '../src/data/shapes.ts';
import { GRID_CELLS, GRID_SIZE } from '../src/game/model.ts';
import {
  BUTTON,
  COLUMN_RIGHT,
  COLUMN_X,
  FRAME_HEIGHT,
  ICON_X,
  ICON_Y,
  INK,
  LABEL,
  MESSAGE_COLUMNS,
  MESSAGE_ROWS,
  PAD,
  STATUS_ROW,
  FRAME_WIDTH,
  TEXT_COLUMNS,
  WINDOW_COLUMNS,
  WINDOW_HEIGHT,
  WINDOW_ROWS,
  WINDOW_WIDTH,
  WINDOW_X,
  WINDOW_Y,
  commandSlots,
  composeFrame,
  drawCommand,
  drawIcons,
  drawStatus,
  drawText,
  slotTop,
  renderWindow,
  textPosition,
  wrapMessages,
  windowOrigin,
  type Colour,
} from '../src/ui/outdoorFrame.ts';

const BACKGROUND: Colour = [9, 8, 7];
const TEXT: Colour = [250, 240, 230];

function tiles(): MapTiles {
  const plain = new Uint8Array(TILE_SIZE * TILE_SIZE).fill(1);
  const marker = new Uint8Array(TILE_SIZE * TILE_SIZE).fill(1);
  marker[0] = 2;
  return {
    version: 'atari-st',
    label: 'test',
    set: {
      palette: [
        [0, 0, 0],
        [10, 20, 30],
        [200, 100, 50],
      ],
      tiles: [plain, marker],
    },
    shapes: Uint8Array.from([0, 1]),
  };
}

function map(marked: [number, number][]) {
  const cells = new Uint8Array(GRID_CELLS);
  for (const [x, y] of marked) cells[y * GRID_SIZE + x] = 1;
  return { tiles: cells, marked: new Uint8Array(GRID_CELLS) };
}

const pixel = (rgba: Uint8ClampedArray, width: number, x: number, y: number): number[] => {
  const at = (y * width + x) * 4;
  return [rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]];
};

describe('windowOrigin', () => {
  it('centres the view on the position', () => {
    expect(windowOrigin(15, WINDOW_COLUMNS, 29)).toBe(6);
    expect(windowOrigin(15, WINDOW_ROWS, 29)).toBe(10);
  });

  it('stops at the first column', () => {
    expect(windowOrigin(0, WINDOW_COLUMNS, 29)).toBe(0);
    expect(windowOrigin(8, WINDOW_COLUMNS, 29)).toBe(0);
  });

  it('stops so the window ends on the last column', () => {
    expect(windowOrigin(29, WINDOW_COLUMNS, 29)).toBe(12);
    expect(windowOrigin(29, WINDOW_ROWS, 29)).toBe(20);
  });
});

describe('renderWindow', () => {
  it('is 288 by 160 pixels', () => {
    expect(WINDOW_WIDTH).toBe(288);
    expect(WINDOW_HEIGHT).toBe(160);
    expect(renderWindow(map([]), tiles(), { x: 0, y: 0 }, undefined, GRID_SIZE)).toHaveLength(288 * 160 * 4);
  });

  it('places a tile at its window pixels from the origin', () => {
    const rgba = renderWindow(map([[8, 7]]), tiles(), { x: 6, y: 4 }, undefined, GRID_SIZE);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16, 3 * 16)).toEqual([200, 100, 50, 255]);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16 + 1, 3 * 16)).toEqual([10, 20, 30, 255]);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16, 3 * 16 + 1)).toEqual([10, 20, 30, 255]);
  });

  it('leaves tiles outside the window out', () => {
    const rgba = renderWindow(map([[5, 4]]), tiles(), { x: 6, y: 4 }, undefined, GRID_SIZE);
    for (let x = 0; x < WINDOW_WIDTH; x += 16) expect(pixel(rgba, WINDOW_WIDTH, x, 0)).toEqual([10, 20, 30, 255]);
  });

  it('outlines the party square in yellow', () => {
    const rgba = renderWindow(map([]), tiles(), { x: 6, y: 4 }, { x: 8, y: 5 }, GRID_SIZE);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16, 16)).toEqual([255, 255, 0, 255]);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16 + 15, 16 + 15)).toEqual([255, 255, 0, 255]);
    expect(pixel(rgba, WINDOW_WIDTH, 2 * 16 + 8, 16 + 8)).toEqual([10, 20, 30, 255]);
  });
});

describe('composeFrame', () => {
  const window = renderWindow(map([[6, 4]]), tiles(), { x: 6, y: 4 }, undefined, GRID_SIZE);
  const frame = composeFrame(window, [], BACKGROUND, TEXT);

  it('is 320 by 200', () => {
    expect(frame).toHaveLength(FRAME_WIDTH * FRAME_HEIGHT * 4);
  });

  it('puts the map window at x 0, y 11', () => {
    expect(WINDOW_X).toBe(0);
    expect(WINDOW_Y).toBe(11);
    expect(pixel(frame, FRAME_WIDTH, 0, 11)).toEqual([200, 100, 50, 255]);
    expect(pixel(frame, FRAME_WIDTH, 0, 10)).toEqual([9, 8, 7, 255]);
    expect(pixel(frame, FRAME_WIDTH, 287, 170)).toEqual([10, 20, 30, 255]);
    expect(pixel(frame, FRAME_WIDTH, 287, 171)).toEqual([9, 8, 7, 255]);
    expect(pixel(frame, FRAME_WIDTH, 288, 11)).toEqual([9, 8, 7, 255]);
  });

  it('leaves the top lines, the right strip and the rest blank', () => {
    const blank = (x: number, y: number) => expect(pixel(frame, FRAME_WIDTH, x, y)).toEqual([9, 8, 7, 255]);
    for (let x = 0; x < FRAME_WIDTH; x++) for (let y = 0; y < WINDOW_Y; y++) blank(x, y);
    for (let x = 288; x < FRAME_WIDTH; x++) for (let y = WINDOW_Y; y < WINDOW_Y + WINDOW_HEIGHT; y++) blank(x, y);
    for (let x = 0; x < 288; x++) for (let y = 171; y < FRAME_HEIGHT; y++) blank(x, y);
    for (let x = 288; x < FRAME_WIDTH; x++) for (let y = 171; y < ICON_Y; y++) blank(x, y);
  });

  it('draws the last three message lines in rows 20 to 22 and leaves row 23 for the status', () => {
    expect(MESSAGE_ROWS).toBe(3);
    expect(STATUS_ROW).toBe(23);
    const lines = composeFrame(window, ['one', 'two', 'three', 'four', 'five'], BACKGROUND, TEXT);
    const inked = (row: number) => {
      const { y } = textPosition(0, row);
      let count = 0;
      for (let dy = 0; dy < 6; dy++)
        for (let x = 0; x < 288; x++) if (pixel(lines, FRAME_WIDTH, x, y + dy).join() === [...TEXT, 255].join()) count++;
      return count;
    };
    for (const row of [20, 21, 22]) expect(inked(row)).toBeGreaterThan(0);
    expect(inked(19)).toBe(0);
    expect(inked(23)).toBe(0);
  });

  it('keeps the messages left of the right column', () => {
    expect(MESSAGE_COLUMNS).toBe(47);
    const long = composeFrame(window, ['w'.repeat(300)], BACKGROUND, TEXT);
    let widest = 0;
    for (let y = 172; y < 174; y++)
      for (let x = 0; x < FRAME_WIDTH; x++) if (pixel(long, FRAME_WIDTH, x, y).join() === [...TEXT, 255].join()) widest = x;
    expect(widest).toBeGreaterThan(200);
    expect(widest).toBeLessThan(288);
    for (let y = 171; y < ICON_Y; y++)
      for (let x = 288; x < FRAME_WIDTH; x++) expect(pixel(long, FRAME_WIDTH, x, y)).toEqual([9, 8, 7, 255]);
  });

  it('draws the commands, the icons and the status only when given', () => {
    const plain = composeFrame(window, [], BACKGROUND, TEXT);
    const full = composeFrame(window, [], BACKGROUND, TEXT, {
      commands: [{ key: 'S', label: 'Search' }],
      status: { place: 'I' },
    });
    expect(pixel(plain, FRAME_WIDTH, 294, 109)).toEqual([9, 8, 7, 255]);
    expect(pixel(full, FRAME_WIDTH, 294, 109)).toEqual([...BUTTON, 255]);
    expect(pixel(plain, FRAME_WIDTH, 3, 193)).toEqual([9, 8, 7, 255]);
    expect(pixel(full, FRAME_WIDTH, 3, 193)).toEqual([...TEXT, 255]);
    expect(pixel(plain, FRAME_WIDTH, ICON_X + 9, ICON_Y)).toEqual([...PAD, 255]);
  });
});

describe('text cells', () => {
  it('sits at x = 6 * column + 2 and the glyph top at y = 7 * row + 32', () => {
    expect(textPosition(0, 0)).toEqual({ x: 2, y: 32 });
    expect(textPosition(52, 23)).toEqual({ x: 314, y: 193 });
    expect(textPosition(3, 20)).toEqual({ x: 20, y: 172 });
  });

  it('puts the bottom row of a capital on the baseline 7 * row + 36', () => {
    const rgba = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
    drawText(rgba, 'H,', 0, 20, TEXT);
    const on = (x: number, y: number) => pixel(rgba, FRAME_WIDTH, x, y)[0] === TEXT[0];
    expect(on(2, 172)).toBe(true);
    expect(on(2, 176)).toBe(true);
    expect(on(2, 177)).toBe(false);
    expect(on(2, 171)).toBe(false);
    expect(on(6 + 3, 177)).toBe(true);
  });

  it('draws a glyph inside its cell', () => {
    const rgba = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
    drawText(rgba, 'I', 2, 21, TEXT);
    const on = (x: number, y: number) => pixel(rgba, FRAME_WIDTH, x, y)[0] === TEXT[0];
    expect(on(15, 179)).toBe(true);
    expect(on(17, 179)).toBe(true);
    expect(on(14, 179)).toBe(false);
    expect(on(18, 179)).toBe(false);
    expect(on(16, 180)).toBe(true);
    expect(on(16, 183)).toBe(true);
    expect(on(16, 184)).toBe(false);
  });

  it('puts the next character one cell to the right', () => {
    const rgba = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
    drawText(rgba, 'II', 0, 20, TEXT);
    expect(pixel(rgba, FRAME_WIDTH, 3, 172)[0]).toBe(TEXT[0]);
    expect(pixel(rgba, FRAME_WIDTH, 9, 172)[0]).toBe(TEXT[0]);
    expect(pixel(rgba, FRAME_WIDTH, 8, 172)[0]).toBe(0);
  });

  it('stops at column 52', () => {
    const rgba = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
    drawText(rgba, 'IIII', 51, 20, TEXT);
    expect(TEXT_COLUMNS).toBe(53);
    expect(pixel(rgba, FRAME_WIDTH, 2 + 6 * 52 + 1, 172)[0]).toBe(TEXT[0]);
    expect(pixel(rgba, FRAME_WIDTH, 2 + 6 * 53 - 7, 172)[0]).toBe(0);
  });
});

describe('wrapMessages', () => {
  it('keeps short messages whole and takes the last four lines', () => {
    expect(wrapMessages(['a', 'b', 'c', 'd', 'e'], 53, 4)).toEqual(['b', 'c', 'd', 'e']);
  });

  it('wraps at 53 columns on a space', () => {
    const words = Array.from({ length: 20 }, () => 'word').join(' ');
    const lines = wrapMessages([words], 53, 4);
    expect(lines.length).toBe(2);
    for (const line of lines) expect(line.length).toBeLessThanOrEqual(53);
    expect(lines.join(' ')).toBe(words);
  });

  it('breaks a word longer than the line', () => {
    const lines = wrapMessages(['x'.repeat(120)], 53, 4);
    expect(lines.map((line) => line.length)).toEqual([53, 53, 14]);
  });

  it('collapses blanks and skips empty messages', () => {
    expect(wrapMessages(['  a   b  ', '', '   '], 53, 4)).toEqual(['a b']);
  });

  it('takes the last lines of a long message', () => {
    const lines = wrapMessages(['y'.repeat(300)], 53, 4);
    expect(lines).toHaveLength(4);
    expect(lines.map((line) => line.length)).toEqual([53, 53, 53, 35]);
  });
});

const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
const set = (rgba: Uint8ClampedArray, x: number, y: number) => pixel(rgba, FRAME_WIDTH, x, y)[3] === 255;
const colourAt = (rgba: Uint8ClampedArray, x: number, y: number) => pixel(rgba, FRAME_WIDTH, x, y).slice(0, 3);

describe('command column', () => {
  it('has slots 14 rows apart, the first at y 104', () => {
    expect(slotTop(0)).toBe(104);
    expect(slotTop(1)).toBe(118);
    expect(slotTop(2)).toBe(132);
  });

  it('puts the hotkey letter at x 288 and the button below it', () => {
    const rgba = blank();
    drawCommand(rgba, { key: 'I', label: 'X' }, 0, INK);
    expect(colourAt(rgba, 290, 104)).toEqual([...INK]);
    expect(colourAt(rgba, 290, 108)).toEqual([...INK]);
    expect(set(rgba, 294, 109)).toBe(true);
    expect(colourAt(rgba, 319, 110)).toEqual([0, 0, 0]);
    expect(set(rgba, COLUMN_X + 1, 103)).toBe(false);
  });

  it('notches the top-left of the button and keeps the bottom row whole', () => {
    const rgba = blank();
    drawCommand(rgba, { key: 'S', label: 'X' }, 0, INK);
    for (let x = 288; x < 294; x++) expect(set(rgba, x, 109)).toBe(false);
    for (let x = 294; x <= COLUMN_RIGHT; x++) expect(colourAt(rgba, x, 109)).toEqual([...BUTTON]);
    for (let x = 288; x <= COLUMN_RIGHT; x++) expect(colourAt(rgba, x, 115)).toEqual([...BUTTON]);
    expect(set(rgba, 288, 116)).toBe(false);
    expect(set(rgba, 288, 108)).toBe(true);
    expect(set(rgba, 294, 108)).toBe(false);
  });

  it('writes the label in black on the button from x 292 at a pitch of 6 and clips it at x 318', () => {
    const rgba = blank();
    drawCommand(rgba, { key: 'S', label: 'IIIIIII' }, 0, INK);
    expect(colourAt(rgba, 293, 110)).toEqual([...LABEL]);
    expect(colourAt(rgba, 299, 110)).toEqual([...LABEL]);
    expect(colourAt(rgba, 292, 110)).toEqual([...BUTTON]);
    for (let y = 104; y < 117; y++) expect(set(rgba, 319, y)).toBe(false);
    expect(set(rgba, COLUMN_RIGHT, 111)).toBe(true);
  });

  it('draws the second command 14 rows lower', () => {
    const rgba = blank();
    drawCommand(rgba, { key: 'S', label: 'X' }, 1, INK);
    expect(set(rgba, 294, 123)).toBe(true);
    expect(set(rgba, 294, 109)).toBe(false);
  });

  it('builds slots from the walk commands without the key hint', () => {
    expect(commandSlots([{ label: 'Search (S)', key: 'S' }, { label: 'Other' }])).toEqual([{ key: 'S', label: 'Search' }]);
  });
});

describe('icon cluster', () => {
  const rgba = blank();
  drawIcons(rgba, INK);

  it('is a 3 by 3 grid of 10 by 8 icons at x 288, 299, 310 and y 174, 183, 192', () => {
    for (const [cx, x] of [288, 299, 310].entries())
      for (const [cy, y] of [174, 183, 192].entries()) {
        const centre = cx === 1 && cy === 1;
        expect(set(rgba, x, y + 7)).toBe(true);
        expect(set(rgba, x + 9, y + 7)).toBe(true);
        expect(set(rgba, x + 10, y)).toBe(x === 310 ? false : false);
        expect(set(rgba, x, y + 8)).toBe(false);
        if (centre) expect(colourAt(rgba, x, y + 7)).toEqual([...BUTTON]);
      }
    expect(set(rgba, 319, 199)).toBe(true);
    expect(set(rgba, ICON_X - 1, ICON_Y)).toBe(false);
  });

  it('is blue with a red centre and white arrows', () => {
    expect(colourAt(rgba, 288, 174 + 7)).toEqual([...PAD]);
    expect(colourAt(rgba, 299, 183 + 7)).toEqual([...BUTTON]);
    expect(colourAt(rgba, 299 + 4, 174 + 0)).toEqual([...INK]);
    expect(colourAt(rgba, 288 + 1, 183 + 3)).toEqual([...INK]);
    for (let y = 0; y < 8; y++) for (let x = 0; x < 10; x++) expect(colourAt(rgba, 299 + x, 183 + y)).toEqual([...BUTTON]);
  });

  it('points north up and south down, west left and east right', () => {
    const white = (cell: number, x: number, y: number) =>
      colourAt(rgba, 288 + (cell % 3) * 11 + x, 174 + Math.floor(cell / 3) * 9 + y).join() === [...INK].join();
    for (let y = 0; y < 8; y++)
      for (let x = 0; x < 10; x++) {
        expect(white(7, x, y)).toBe(white(1, x, 7 - y));
        expect(white(5, x, y)).toBe(white(3, 9 - x, y));
        expect(white(8, x, y)).toBe(white(0, 9 - x, 7 - y));
        expect(white(2, x, y)).toBe(white(0, 9 - x, y));
        expect(white(6, x, y)).toBe(white(0, x, 7 - y));
      }
    expect(white(1, 4, 0)).toBe(true);
    expect(white(7, 4, 7)).toBe(true);
    expect(white(3, 1, 3)).toBe(true);
    expect(white(5, 8, 3)).toBe(true);
  });
});

describe('status line', () => {
  const ink = (rgba: Uint8ClampedArray, x: number) => pixel(rgba, FRAME_WIDTH, x, 193)[0] === INK[0];

  it('puts the place at column 0, the number at column 24 and the time at column 29', () => {
    const rgba = blank();
    drawStatus(rgba, { place: 'I', number: 'I', time: 'I' }, INK);
    expect(ink(rgba, 3)).toBe(true);
    expect(ink(rgba, 6 * 24 + 2 + 1)).toBe(true);
    expect(ink(rgba, 6 * 29 + 2 + 1)).toBe(true);
    expect(ink(rgba, 6 * 30 + 2 + 1)).toBe(false);
  });

  it('moves the time to column 30 after a two-digit number', () => {
    const rgba = blank();
    drawStatus(rgba, { number: 'IIIII', time: 'I' }, INK);
    expect(ink(rgba, 6 * 30 + 2 + 1)).toBe(true);
    expect(ink(rgba, 6 * 29 + 2 + 1)).toBe(false);
  });

  it('stops the status text before the icon cluster', () => {
    const rgba = blank();
    drawStatus(rgba, { place: 'I'.repeat(60), number: 'I'.repeat(60), time: 'I'.repeat(60) }, INK);
    for (let x = 288; x < FRAME_WIDTH; x++) for (let y = 193; y < 198; y++) expect(set(rgba, x, y)).toBe(false);
  });

  it('draws nothing for an empty status', () => {
    const rgba = blank();
    drawStatus(rgba, {}, INK);
    expect(rgba.every((value) => value === 0)).toBe(true);
  });
});
