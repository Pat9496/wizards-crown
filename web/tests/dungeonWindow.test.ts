import { describe, expect, it } from 'vitest';
import type { MapTiles } from '../src/data/tilesets.ts';
import { TILE_SIZE, type TileSet } from '../src/data/shapes.ts';
import { COLUMN_BYTE, FACING_BYTE, IN_USE_BYTE, ROW_BYTE } from '../src/game/dungeon/movement.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { findImages } from '../src/data/files.ts';
import { installDungeonTexts } from '../src/game/dungeon/texts.ts';
import type { MovementState } from '../src/game/dungeon/movement.ts';
import { GRID_CELLS } from '../src/game/model.ts';
import { directionKey, dungeonStatusLines } from '../src/ui/dungeonCommands.ts';
import { COVERED, TILE_BYTE, partyFigures, pickFigures, renderDungeonWindow, type WindowFigure } from '../src/ui/dungeonWindow.ts';
import {
  COLUMN_X,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  INK,
  WINDOW_HEIGHT,
  WINDOW_WIDTH,
  composeFrame,
  dungeonSlotTop,
  type DungeonSlot,
} from '../src/ui/outdoorFrame.ts';

const SQUARE = TILE_SIZE * TILE_SIZE;

function flat(index: number): Uint8Array {
  return new Uint8Array(SQUARE).fill(index);
}

const terrain: MapTiles = {
  version: 'atari-st',
  label: 'Atari ST',
  set: {
    palette: [
      [0, 0, 0],
      [200, 10, 20],
      [10, 200, 30],
    ],
    tiles: [flat(0), flat(1), flat(2), Uint8Array.from({ length: SQUARE }, (_, at) => (at === 3 ? 1 : 2))],
  },
  shapes: Uint8Array.from({ length: 128 }, (_, tile) => (tile === 5 ? 1 : tile === 6 ? 2 : tile === 40 ? 2 : tile === 41 ? 3 : 0)),
};

const figureSet: TileSet = {
  palette: [
    [0, 0, 0],
    [1, 2, 3],
    [40, 50, 60],
  ],
  tiles: [flat(0), Uint8Array.from({ length: SQUARE }, (_, at) => (at === 0 ? 2 : at === 17 ? 1 : 0))],
};

function raw(fill: number): Uint8Array {
  return new Uint8Array(GRID_SIZE * GRID_SIZE).fill(fill);
}

const pixel = (rgba: Uint8ClampedArray, x: number, y: number): number[] => {
  const at = (y * WINDOW_WIDTH + x) * 4;
  return [rgba[at], rgba[at + 1], rgba[at + 2], rgba[at + 3]];
};

describe('renderDungeonWindow', () => {
  it('draws each square through the terrain shape of its low six bits', () => {
    const map = raw(5);
    map[2 * GRID_SIZE + 3] = 6;
    const rgba = renderDungeonWindow(map, terrain, { x: 1, y: 1 }, [], undefined, GRID_SIZE);
    expect(rgba.length).toBe(WINDOW_WIDTH * WINDOW_HEIGHT * 4);
    expect(pixel(rgba, 0, 0)).toEqual([200, 10, 20, 255]);
    expect(pixel(rgba, 2 * TILE_SIZE + 3, 1 * TILE_SIZE + 5)).toEqual([10, 200, 30, 255]);
    expect(pixel(rgba, 2 * TILE_SIZE - 1, TILE_SIZE + 15)).toEqual([200, 10, 20, 255]);
  });

  it('uses all six low bits of the tile number and keeps the pixel rows and columns apart', () => {
    const map = raw(5);
    map[0] = 40;
    map[1] = 41;
    const rgba = renderDungeonWindow(map, terrain, { x: 0, y: 0 }, [], undefined, GRID_SIZE);
    expect(pixel(rgba, 3, 3)).toEqual([10, 200, 30, 255]);
    expect(pixel(rgba, TILE_SIZE + 3, 0)).toEqual([200, 10, 20, 255]);
    expect(pixel(rgba, TILE_SIZE, 3)).toEqual([10, 200, 30, 255]);
    expect(pixel(rgba, TILE_SIZE + 3, 1)).toEqual([10, 200, 30, 255]);
  });

  it('draws figures on the first and last square of the window', () => {
    const corners = [figure({ x: 2, y: 1 }), figure({ x: 19, y: 10 })];
    const rgba = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, corners, figureSet, GRID_SIZE);
    expect(pixel(rgba, 0, 0)).toEqual([40, 50, 60, 255]);
    expect(pixel(rgba, WINDOW_WIDTH - TILE_SIZE, WINDOW_HEIGHT - TILE_SIZE)).toEqual([40, 50, 60, 255]);
  });

  it('ignores the mark bit and draws covered squares black whatever their tile', () => {
    const map = raw(5);
    map[0] = 5 | 0x80;
    map[1] = 5 | COVERED;
    map[2] = 6 | COVERED | 0x80;
    const rgba = renderDungeonWindow(map, terrain, { x: 0, y: 0 }, [], undefined, GRID_SIZE);
    expect(pixel(rgba, 3, 3)).toEqual([200, 10, 20, 255]);
    expect(pixel(rgba, TILE_SIZE + 3, 3)).toEqual([0, 0, 0, 255]);
    expect(pixel(rgba, 2 * TILE_SIZE + 3, 3)).toEqual([0, 0, 0, 255]);
  });

  it('draws black for a tile whose shape lies outside the set and beyond the map edge', () => {
    const map = raw(5);
    map[0] = 100;
    const edge = renderDungeonWindow(map, terrain, { x: 0, y: 0 }, [], undefined, GRID_SIZE);
    expect(pixel(edge, 3, 3)).toEqual([0, 0, 0, 255]);
    const beyond = renderDungeonWindow(map, terrain, { x: GRID_SIZE - 2, y: 0 }, [], undefined, GRID_SIZE);
    expect(pixel(beyond, 2 * TILE_SIZE, 3)).toEqual([0, 0, 0, 255]);
    expect(pixel(beyond, 3 * TILE_SIZE, 3)).toEqual([0, 0, 0, 255]);
    expect(pixel(beyond, TILE_SIZE, 3)).toEqual([200, 10, 20, 255]);
    expect(pixel(beyond, 0, 3)).toEqual([200, 10, 20, 255]);
  });

  const figure = (over: Partial<WindowFigure> = {}): WindowFigure => ({ x: 4, y: 3, tile: 1, active: false, ...over });

  it('draws a figure at its square and leaves its background pixels to the terrain', () => {
    const rgba = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [figure()], figureSet, GRID_SIZE);
    const left = 2 * TILE_SIZE;
    const top = 2 * TILE_SIZE;
    expect(pixel(rgba, left, top)).toEqual([40, 50, 60, 255]);
    expect(pixel(rgba, left + 1, top + 1)).toEqual([1, 2, 3, 255]);
    expect(pixel(rgba, left + 5, top + 5)).toEqual([200, 10, 20, 255]);
    expect(pixel(rgba, left - 1, top)).toEqual([200, 10, 20, 255]);
    expect(pixel(rgba, left + TILE_SIZE, top)).toEqual([200, 10, 20, 255]);
  });

  it('fills the background of the active figure white', () => {
    const rgba = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [figure({ active: true })], figureSet, GRID_SIZE);
    const left = 2 * TILE_SIZE;
    const top = 2 * TILE_SIZE;
    expect(pixel(rgba, left + 5, top + 5)).toEqual([255, 255, 255, 255]);
    expect(pixel(rgba, left, top)).toEqual([40, 50, 60, 255]);
    expect(pixel(rgba, left + TILE_SIZE - 1, top + TILE_SIZE - 1)).toEqual([255, 255, 255, 255]);
    expect(pixel(rgba, left + TILE_SIZE, top)).toEqual([200, 10, 20, 255]);
  });

  it('skips figures outside the window, with an unknown tile, or without a figure set', () => {
    const plain = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [], figureSet, GRID_SIZE);
    for (const lost of [figure({ x: 1 }), figure({ y: 0 }), figure({ x: 20 }), figure({ y: 11 }), figure({ tile: 9 })])
      expect(renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [lost], figureSet, GRID_SIZE)).toEqual(plain);
    expect(renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [figure()], undefined, GRID_SIZE)).toEqual(plain);
  });

  it('draws the figures in order so that later ones lie on top', () => {
    const second: TileSet = {
      palette: figureSet.palette,
      tiles: [...figureSet.tiles, Uint8Array.from({ length: SQUARE }, (_, at) => (at === 0 ? 1 : 0))],
    };
    const first = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [figure({ tile: 1 }), figure({ tile: 2 })], second, GRID_SIZE);
    const swapped = renderDungeonWindow(raw(5), terrain, { x: 2, y: 1 }, [figure({ tile: 2 }), figure({ tile: 1 })], second, GRID_SIZE);
    expect(pixel(first, 2 * TILE_SIZE, 2 * TILE_SIZE)).toEqual([1, 2, 3, 255]);
    expect(pixel(swapped, 2 * TILE_SIZE, 2 * TILE_SIZE)).toEqual([40, 50, 60, 255]);
  });
});

describe('partyFigures', () => {
  const record = (inUse: number, column: number, row: number, tile: number): Uint8Array => {
    const bytes = new Uint8Array(0x60);
    bytes[IN_USE_BYTE] = inUse;
    bytes[COLUMN_BYTE] = column;
    bytes[ROW_BYTE] = row;
    bytes[FACING_BYTE] = 2;
    bytes[TILE_BYTE] = tile;
    return bytes;
  };

  it('lists the characters in use with the tile of record byte 43 and the active one last', () => {
    const figures = partyFigures([record(1, 5, 6, 4), record(0, 1, 1, 9), record(2, 7, 8, 20), record(1, 9, 3, 2)], 0);
    expect(figures).toEqual([
      { x: 7, y: 8, tile: 20, active: false },
      { x: 9, y: 3, tile: 2, active: false },
      { x: 5, y: 6, tile: 4, active: true },
    ]);
    expect(TILE_BYTE).toBe(43);
  });

  it('marks nobody active when the active character is not in use, and skips short records', () => {
    expect(partyFigures([record(0, 1, 1, 9), record(1, 2, 2, 3)], 0).map((figure) => figure.active)).toEqual([false]);
    expect(partyFigures([new Uint8Array(10).fill(1)], 0)).toEqual([]);
  });
});

describe('pickFigures', () => {
  const a: TileSet = { palette: [], tiles: [] };
  const b: TileSet = { palette: [], tiles: [] };
  const c: TileSet = { palette: [], tiles: [] };
  const sets = [
    { version: 'dos', label: 'DOS', set: a },
    { version: 'atari-st', label: 'Atari ST (enhanced)', set: b },
    { version: 'atari-st', label: 'Atari ST', set: c },
  ];

  it('prefers the set with the look label, then the look version', () => {
    expect(pickFigures(sets, { version: 'atari-st', label: 'Atari ST' })).toBe(c);
    expect(pickFigures(sets, { version: 'atari-st', label: 'Atari ST (enhanced)' })).toBe(b);
    expect(pickFigures(sets, { version: 'atari-st', label: 'Other' })).toBe(b);
    expect(pickFigures(sets, { version: 'dos', label: 'DOS' })).toBe(a);
    expect(pickFigures(sets, { version: 'c64', label: 'C64' })).toBeUndefined();
  });
});

describe('directionKey', () => {
  it('maps the eight directions to the digit keys of the keypad', () => {
    const all: [number, number, string][] = [
      [-1, -1, '7'],
      [0, -1, '8'],
      [1, -1, '9'],
      [-1, 0, '4'],
      [1, 0, '6'],
      [-1, 1, '1'],
      [0, 1, '2'],
      [1, 1, '3'],
    ];
    for (const [dx, dy, key] of all) expect(directionKey(dx, dy)).toBe(key);
    expect(directionKey(0, 0)).toBeUndefined();
    expect(directionKey(2, 0)).toBeUndefined();
  });
});

describe('composeFrame with the dungeon column', () => {
  const slots: DungeonSlot[] = [
    { key: 'a', label: 'ALTER', enabled: true },
    { key: 'f', label: 'FIGHT', enabled: false },
  ];
  const window = new Uint8ClampedArray(WINDOW_WIDTH * WINDOW_HEIGHT * 4);
  const lit = (rgba: Uint8ClampedArray, x: number, y: number): boolean => rgba[(y * FRAME_WIDTH + x) * 4] !== 0;

  it('puts the first slot at the dungeon top and the window behind it', () => {
    const rgba = composeFrame(window, ['Line one', 'Line two'], [0, 0, 0], INK, { dungeon: slots });
    expect(rgba.length).toBe(FRAME_WIDTH * FRAME_HEIGHT * 4);
    const top = dungeonSlotTop(0);
    expect(lit(rgba, COLUMN_X + 1, top + 11)).toBe(true);
    const outdoor = composeFrame(window, ['Line one', 'Line two'], [0, 0, 0], INK, { commands: slots });
    expect(outdoor).not.toEqual(rgba);
  });

  it('draws a disabled slot as a checkerboard', () => {
    const rgba = composeFrame(window, [], [0, 0, 0], INK, { dungeon: slots });
    const top = dungeonSlotTop(1) + 11;
    expect(lit(rgba, COLUMN_X + 1, top) !== lit(rgba, COLUMN_X + 2, top)).toBe(true);
  });

  it('prefers the dungeon column over the outdoor commands', () => {
    const both = composeFrame(window, [], [0, 0, 0], INK, { dungeon: slots, commands: [{ key: 'z', label: 'ZED' }] });
    expect(both).toEqual(composeFrame(window, [], [0, 0, 0], INK, { dungeon: slots }));
  });
});

describe('dungeonStatusLines', () => {
  const dos = findImages().dos;
  const record = new Uint8Array(0x60);
  record[IN_USE_BYTE] = 1;
  record.set(Buffer.from('ALVSS MAINWARING'), 0);
  const state: MovementState = {
    world: {
      dungeon: 0,
      tiles: new Uint8Array(GRID_CELLS),
      extras: { layers: [new Uint8Array(GRID_CELLS)], records: new Uint8Array(0x400) },
      settings: new Uint8Array(0x400),
    },
    records: [record],
    active: 0,
    trail: new Uint8Array(GRID_CELLS),
  };

  it.skipIf(!dos?.exists('wc.exe'))('gives the active name and the visibility on two lines', () => {
    installDungeonTexts(dos!.read('wc.exe'));
    const lines = dungeonStatusLines(state);
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain('ALVSS');
    expect(lines[1]).toMatch(/^visibility:\s*good$/i);
  });
});
