import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DUNGEON_TERRAIN_USED } from '../src/data/terrain.ts';

describe('terrain attributes', () => {
  const data = loadGameData(findImages());
  const same = (a: Uint8Array, b: Uint8Array, from: number, to: number) => {
    for (let i = from; i < to; i++) if (a[i] !== b[i]) return false;
    return true;
  };
  it('are read for 127 tiles from every version you have', () => {
    expect(Object.keys(data.terrainAttributes).sort()).toEqual([...data.versions].sort());
    for (const a of Object.values(data.terrainAttributes)) {
      expect(a.first.length).toBe(DUNGEON_TERRAIN_USED);
      expect(a.second.length).toBe(DUNGEON_TERRAIN_USED);
    }
  });
  it('are the same in DOS and C64, and in the Atari ST for the first 51 tiles', () => {
    const { dos, c64, 'atari-st': st } = data.terrainAttributes;
    if (dos && c64) {
      expect(same(dos.first, c64.first, 0, DUNGEON_TERRAIN_USED)).toBe(true);
      expect(same(dos.second, c64.second, 0, DUNGEON_TERRAIN_USED)).toBe(true);
    }
    if (dos && st) {
      expect(same(dos.first, st.first, 0, 51)).toBe(true);
      expect(same(dos.second, st.second, 0, 51)).toBe(true);
      expect(same(dos.first, st.first, 0, DUNGEON_TERRAIN_USED)).toBe(false);
    }
  });
});
