import { describe, expect, it } from 'vitest';
import { GRID_CELLS, GRID_SIZE, MAP_COUNT, type MapData } from '../src/game/model.ts';
import { fromWorld, isBlocked, regionOf, step, tileAt, toWorld, WORLD_HEIGHT, WORLD_WIDTH } from '../src/game/world.ts';

function maps(fill = 24): MapData[] {
  return Array.from({ length: MAP_COUNT }, () => ({ tiles: new Uint8Array(GRID_CELLS).fill(fill), marked: new Uint8Array(GRID_CELLS) }));
}

describe('which tiles stop the party', () => {
  it('blocks the wall pieces below 8 except the gate, and tiles 43 and 59', () => {
    for (const tile of [0, 1, 2, 3, 4, 6, 7, 43, 59]) expect(isBlocked(tile)).toBe(true);
    for (const tile of [5, 8, 24, 42, 44, 58, 60, 104]) expect(isBlocked(tile)).toBe(false);
  });
});

describe('the world grid', () => {
  it('numbers the six outdoor maps two across and three down from 1', () => {
    expect(regionOf(0, 0)).toBe(1);
    expect(regionOf(29, 29)).toBe(1);
    expect(regionOf(30, 0)).toBe(2);
    expect(regionOf(0, 30)).toBe(3);
    expect(regionOf(59, 89)).toBe(6);
  });
  it('turns a map position into a world position and back', () => {
    expect(toWorld({ map: 4, x: 3, y: 7 })).toEqual({ x: 33, y: 37 });
    expect(fromWorld(33, 37)).toEqual({ map: 4, x: 3, y: 7 });
    expect(() => fromWorld(WORLD_WIDTH, 0)).toThrow();
    expect(() => fromWorld(0, WORLD_HEIGHT)).toThrow();
    expect(() => toWorld({ map: 0, x: 1, y: 1 })).toThrow();
  });
  it('refuses a square outside a map', () => {
    expect(() => tileAt(maps(), { map: 1, x: GRID_SIZE, y: 0 })).toThrow();
    expect(() => tileAt(maps(), { map: MAP_COUNT, x: 0, y: 0 })).toThrow();
  });
});

describe('a step', () => {
  it('moves onto open ground', () => {
    expect(step(maps(), { map: 1, x: 5, y: 5 }, 1, 0)).toEqual({ kind: 'moved', position: { map: 1, x: 6, y: 5 } });
  });
  it('stops at a wall and says which tile', () => {
    const all = maps();
    all[1].tiles[5 * GRID_SIZE + 6] = 4;
    expect(step(all, { map: 1, x: 5, y: 5 }, 1, 0)).toEqual({ kind: 'blocked', position: { map: 1, x: 5, y: 5 }, tile: 4 });
  });
  it('passes through a gate', () => {
    const all = maps();
    all[1].tiles[5 * GRID_SIZE + 6] = 5;
    expect(step(all, { map: 1, x: 5, y: 5 }, 1, 0).kind).toBe('moved');
  });
  it('crosses from one outdoor map to the next', () => {
    expect(step(maps(), { map: 1, x: 29, y: 4 }, 1, 0)).toEqual({ kind: 'moved', position: { map: 2, x: 0, y: 4 } });
    expect(step(maps(), { map: 2, x: 4, y: 29 }, 0, 1)).toEqual({ kind: 'moved', position: { map: 4, x: 4, y: 0 } });
  });
  it('stops at the edge of the world and of the walled city', () => {
    expect(step(maps(), { map: 1, x: 0, y: 0 }, -1, 0).kind).toBe('edge');
    expect(step(maps(), { map: 6, x: 29, y: 29 }, 0, 1).kind).toBe('edge');
    expect(step(maps(), { map: 0, x: 0, y: 29 }, 0, 1).kind).toBe('edge');
  });
  it('checks the map it steps into, not the one it leaves', () => {
    const all = maps();
    all[2].tiles[4 * GRID_SIZE] = 6;
    expect(step(all, { map: 1, x: 29, y: 4 }, 1, 0).kind).toBe('blocked');
  });
});

describe('the gate of the walled city', () => {
  it('leads from the city gate to the square below the gate on map 1', () => {
    expect(step(maps(), { map: 0, x: 14, y: 28 }, 0, 1)).toEqual({ kind: 'moved', position: { map: 1, x: 23, y: 1 } });
  });
  it('leads from the gate on map 1 into the city, just inside its gate', () => {
    expect(step(maps(), { map: 1, x: 23, y: 1 }, 0, -1)).toEqual({ kind: 'moved', position: { map: 0, x: 14, y: 28 } });
  });
});
