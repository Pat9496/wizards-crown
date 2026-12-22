import { describe, expect, it } from 'vitest';
import { enterSquare, squareRoutine } from '../src/game/dungeonSquares.ts';
import { GRID_CELLS, type DungeonExtras } from '../src/game/model.ts';

function extras(): DungeonExtras {
  return { layers: [new Uint8Array(GRID_CELLS), new Uint8Array(GRID_CELLS)], records: new Uint8Array(320).fill(255) };
}

describe('the routine of a square', () => {
  it('follows the type, the settings table and the kind table', () => {
    const e = extras();
    const settings = new Uint8Array(288);
    e.layers[0][31] = 5;
    settings[160 + 5] = 7;
    e.records[32 * 8 + 7] = 8;
    expect(squareRoutine(e, settings, 1, 1, false)).toBe(7);
  });
  it('calls a kind 9 routine only with the flag', () => {
    const e = extras();
    const settings = new Uint8Array(288);
    e.layers[0][0] = 3;
    settings[163] = 4;
    e.records[32 * 8 + 4] = 9;
    expect(squareRoutine(e, settings, 0, 0, false)).toBeUndefined();
    expect(squareRoutine(e, settings, 0, 0, true)).toBe(4);
  });
  it('ignores other kinds', () => {
    const e = extras();
    const settings = new Uint8Array(288);
    e.layers[0][0] = 3;
    settings[163] = 4;
    e.records[32 * 8 + 4] = 5;
    expect(squareRoutine(e, settings, 0, 0, true)).toBeUndefined();
  });
});

describe('entering a square', () => {
  const build = () => {
    const e = extras();
    e.layers[1][5 * 30 + 5] = 1;
    e.layers[1][10 * 30 + 10] = 2;
    e.records.set([2, 255], 8);
    return { e, map: new Uint8Array(GRID_CELLS).fill(0x40), settings: new Uint8Array(288) };
  };
  it('uncovers the squares of the listed areas and their neighbours', () => {
    const { e, map, settings } = build();
    expect(enterSquare(map, e, settings, 5, 5)).toBe(true);
    expect(map[10 * 30 + 10] & 0x40).toBe(0);
    expect(map[9 * 30 + 9] & 0x40).toBe(0);
    expect(map[11 * 30 + 11] & 0x40).toBe(0);
    expect(map[12 * 30 + 12] & 0x40).toBe(0x40);
    expect(settings[1]).toBe(0x80);
    expect(settings[2]).toBe(1);
  });
  it('does nothing the second time', () => {
    const { e, map, settings } = build();
    enterSquare(map, e, settings, 5, 5);
    map.fill(0x40);
    expect(enterSquare(map, e, settings, 5, 5)).toBe(false);
    expect(map[10 * 30 + 10]).toBe(0x40);
  });
  it('does nothing on a square without an area', () => {
    const { e, map, settings } = build();
    expect(enterSquare(map, e, settings, 0, 0)).toBe(false);
  });
  it('stays on the grid at the edge', () => {
    const e = extras();
    e.layers[1][0] = 1;
    e.layers[1][29] = 2;
    e.records.set([2, 255], 8);
    const map = new Uint8Array(GRID_CELLS).fill(0x40);
    enterSquare(map, e, new Uint8Array(288), 0, 0);
    expect(map[29] & 0x40).toBe(0);
    expect(map[28] & 0x40).toBe(0);
    expect(map[30 + 29] & 0x40).toBe(0);
  });
});
