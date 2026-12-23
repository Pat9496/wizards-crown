import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { dungeonTileSets } from '../src/data/tilesets.ts';
import { DUNGEON_COUNT, GRID_CELLS } from '../src/game/model.ts';
import { dosMap } from '../src/data/grids.ts';

const images = findImages();
const data = loadGameData(images);

describe('dungeon maps', () => {
  it('reads twelve 30 by 30 maps from every version', () => {
    expect(data.dungeons.length).toBe(DUNGEON_COUNT);
    for (const d of data.dungeons) {
      expect(d.map.tiles.length).toBe(GRID_CELLS);
      expect(Object.keys(d.variants).sort()).toEqual([...data.versions].sort());
    }
  });
  it('finds dungeons D to K identical in every version', () => {
    if (data.versions.length < 3) return;
    for (const d of data.dungeons.slice(3, 11)) {
      const all = Object.values(d.variants);
      for (const v of all) expect([...v.tiles]).toEqual([...all[0].tiles]);
    }
  });
  it('has a tile set for each version, with tile numbers below the dungeon terrain table size', () => {
    expect(dungeonTileSets(images).filter((s) => !s.label.includes('enhanced')).length).toBe(data.versions.length);
    for (const d of data.dungeons) for (const t of d.map.tiles) expect(t).toBeLessThan(128);
  });
});

describe('dosMap', () => {
  it('accepts any last byte', () => {
    const bytes = new Uint8Array(901);
    bytes[900] = 5;
    expect(dosMap(bytes).tiles.length).toBe(GRID_CELLS);
  });
});
