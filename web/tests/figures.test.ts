import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { alternateTileSets, characterTileSets } from '../src/data/tilesets.ts';
import { TILES_PER_SET } from '../src/data/shapes.ts';
import { loadGameData } from '../src/data/load.ts';

describe('character and alternate figure tiles', () => {
  const images = findImages();
  const versions = loadGameData(images).versions;
  it('has a set of 64 for every version you have', () => {
    for (const sets of [characterTileSets(images), alternateTileSets(images)]) {
      expect(
        sets
          .filter((s) => !s.label.includes('enhanced'))
          .map((s) => s.version)
          .sort(),
      ).toEqual(versions.filter((v) => v !== 'c64' || images.cartridge).sort());
      for (const s of sets) expect(s.set.tiles.length).toBe(TILES_PER_SET);
    }
  });
});
