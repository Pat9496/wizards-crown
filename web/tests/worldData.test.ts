import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CITY_MAP, isBlocked, tileAt } from '../src/game/world.ts';

const data = loadGameData(findImages());

describe('the passability rule on the real maps', () => {
  it('lets the party start in the walled city at (15, 28) on open ground', () => {
    expect(isBlocked(tileAt(data.maps, { map: CITY_MAP, x: 15, y: 28 }))).toBe(false);
  });
  it('shows the south gate of the city at (14, 29) as a gate', () => {
    expect(tileAt(data.maps, { map: CITY_MAP, x: 14, y: 29 })).toBe(5);
  });
  it('shows the matching gate on map 1 at (23, 0) as a gate', () => {
    expect(tileAt(data.maps, { map: 1, x: 23, y: 0 })).toBe(5);
  });
  it('walls the city in along its south side except at the gates', () => {
    const row = Array.from({ length: 30 }, (_, x) => tileAt(data.maps, { map: CITY_MAP, x, y: 29 }));
    expect(row.filter((t) => !isBlocked(t)).length).toBe(row.filter((t) => t === 5).length);
  });
});
