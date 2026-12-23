import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { outdoorTileSets, plainTiles } from '../src/data/tilesets.ts';
import { GRID_CELLS, type MapData } from '../src/game/model.ts';
import { MAP_PIXELS, renderMap, renderSheet, SHEET_PIXELS } from '../src/ui/render.ts';

function map(tile: number, markedCell?: number): MapData {
  const marked = new Uint8Array(GRID_CELLS);
  if (markedCell !== undefined) marked[markedCell] = 1;
  return { tiles: new Uint8Array(GRID_CELLS).fill(tile), marked };
}

describe('renderMap', () => {
  const tiles = plainTiles();
  const pixel = (rgba: Uint8ClampedArray, x: number, y: number) => [
    ...rgba.subarray((y * MAP_PIXELS + x) * 4, (y * MAP_PIXELS + x) * 4 + 4),
  ];
  it('paints each square in its tile, opaque', () => {
    const rgba = renderMap(map(5), tiles);
    expect(rgba.length).toBe(MAP_PIXELS * MAP_PIXELS * 4);
    expect(pixel(rgba, 3, 3)).toEqual([...tiles.set.palette[5], 255]);
  });
  it('tints encounter zones but not squares with none', () => {
    const encounters = new Uint8Array(GRID_CELLS).fill(255);
    encounters[0] = 7;
    const plain = renderMap(map(5), tiles);
    const tinted = renderMap(map(5), tiles, { encounters });
    expect(pixel(tinted, 4, 4)).not.toEqual(pixel(plain, 4, 4));
    expect(pixel(tinted, 20, 4)).toEqual(pixel(plain, 20, 4));
  });
  it('outlines a marked square in white only when asked', () => {
    const marked = map(5, 0);
    expect(pixel(renderMap(marked, tiles, { marks: true }), 0, 0)).toEqual([255, 255, 255, 255]);
    expect(pixel(renderMap(marked, tiles), 0, 0)).toEqual([...tiles.set.palette[5], 255]);
    expect(pixel(renderMap(marked, tiles, { marks: true }), 8, 8)).toEqual([...tiles.set.palette[5], 255]);
  });
});

describe('outdoorTileSets', () => {
  const images = findImages();
  const sets = outdoorTileSets(images);
  it('offers a look for each version that has tile pictures, richest colour first', () => {
    expect(sets.filter((s) => !s.label.includes('enhanced')).map((s) => s.version)).toEqual(
      ['atari-st', 'c64', 'dos'].filter((v) => sets.some((s) => s.version === v)) as ('atari-st' | 'c64' | 'dos')[],
    );
    expect(sets.length).toBeGreaterThan(0);
  });
  it('draws every map with every look', () => {
    for (const look of sets) {
      expect(look.set.tiles.length).toBe(64);
      for (let t = 0; t < 82; t++) expect(look.shapes[t]).toBeLessThan(64);
    }
  });
});

describe('renderSheet', () => {
  it('lays the 64 tiles of a set out 8 across, opaque', () => {
    const { set } = plainTiles();
    const rgba = renderSheet(set);
    expect(rgba.length).toBe(SHEET_PIXELS * SHEET_PIXELS * 4);
    const at = (x: number, y: number) => [...rgba.subarray((y * SHEET_PIXELS + x) * 4, (y * SHEET_PIXELS + x) * 4 + 4)];
    expect(at(1, 1)).toEqual([...set.palette[0], 255]);
    expect(at(17, 1)).toEqual([...set.palette[1], 255]);
    expect(at(1, 17)).toEqual([...set.palette[8], 255]);
  });
});
