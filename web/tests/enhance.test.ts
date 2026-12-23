import { describe, expect, it } from 'vitest';
import { enhanceTileSet } from '../src/data/enhance.ts';
import { TILE_SIZE, type TileSet } from '../src/data/shapes.ts';

function sample(): TileSet {
  const tile = new Uint8Array(TILE_SIZE * TILE_SIZE);
  for (let y = 4; y < 12; y++) for (let x = 4; x < 12; x++) tile[y * TILE_SIZE + x] = 1;
  return {
    palette: [
      [0, 0, 0],
      [146, 109, 73],
    ],
    tiles: [tile],
  };
}

describe('enhanceTileSet', () => {
  const result = enhanceTileSet(sample());
  it('keeps the size and the pixel grid of every tile', () => {
    expect(result.tiles).toHaveLength(1);
    expect(result.tiles[0]).toHaveLength(TILE_SIZE * TILE_SIZE);
  });
  it('leaves black as it is', () => {
    expect(result.palette[result.tiles[0][0]]).toEqual([0, 0, 0]);
  });
  it('lights the upper left edge and darkens the lower right edge of a shape', () => {
    const light = result.palette[result.tiles[0][5 * TILE_SIZE + 4]];
    const dark = result.palette[result.tiles[0][10 * TILE_SIZE + 11]];
    const sum = (rgb: number[]) => rgb[0] + rgb[1] + rgb[2];
    expect(sum(light)).toBeGreaterThan(sum(dark));
  });
  it('uses more colours than the source and fits an index byte', () => {
    expect(new Set(result.tiles[0]).size).toBeGreaterThan(2);
    expect(result.palette.length).toBeLessThanOrEqual(256);
  });
});
