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
  it('shades a flat tile the same in every row band and column band', () => {
    const flat: TileSet = {
      palette: [
        [0, 0, 0],
        [146, 109, 73],
      ],
      tiles: [new Uint8Array(TILE_SIZE * TILE_SIZE).fill(1)],
    };
    const out = enhanceTileSet(flat);
    const light = (x: number, y: number) => {
      const [r, g, b] = out.palette[out.tiles[0][y * TILE_SIZE + x]];
      return r + g + b;
    };
    const band = (fromX: number, toX: number, fromY: number, toY: number) => {
      let sum = 0;
      for (let y = fromY; y < toY; y++) for (let x = fromX; x < toX; x++) sum += light(x, y);
      return sum;
    };
    const quarter = TILE_SIZE / 4;
    for (let i = 1; i < 4; i++) {
      expect(band(0, TILE_SIZE, i * quarter, (i + 1) * quarter)).toBe(band(0, TILE_SIZE, 0, quarter));
      expect(band(i * quarter, (i + 1) * quarter, 0, TILE_SIZE)).toBe(band(0, quarter, 0, TILE_SIZE));
    }
  });
  it('gives a tile next to a copy of itself no extra step at the wrap', () => {
    const flat: TileSet = {
      palette: [
        [0, 0, 0],
        [146, 109, 73],
      ],
      tiles: [new Uint8Array(TILE_SIZE * TILE_SIZE).fill(1)],
    };
    const out = enhanceTileSet(flat);
    const light = (x: number, y: number) => {
      const [r, g, b] = out.palette[out.tiles[0][(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)]];
      return r + g + b;
    };
    const across = (column: number) => {
      let sum = 0;
      for (let y = 0; y < TILE_SIZE; y++) sum += Math.abs(light(column, y) - light(column + 1, y));
      return sum;
    };
    const down = (row: number) => {
      let sum = 0;
      for (let x = 0; x < TILE_SIZE; x++) sum += Math.abs(light(x, row) - light(x, row + 1));
      return sum;
    };
    expect(across(TILE_SIZE - 1)).toBe(across(3));
    expect(down(TILE_SIZE - 1)).toBe(down(3));
  });
  it('shades a shape that runs across the tile border like the same shape in the middle', () => {
    const shifted = (tile: Uint8Array): Uint8Array => {
      const out = new Uint8Array(tile.length);
      for (let y = 0; y < TILE_SIZE; y++)
        for (let x = 0; x < TILE_SIZE; x++) out[((y + 8) % TILE_SIZE) * TILE_SIZE + ((x + 8) % TILE_SIZE)] = tile[y * TILE_SIZE + x];
      return out;
    };
    const base = sample();
    const wrapped: TileSet = { palette: base.palette, tiles: [shifted(base.tiles[0])] };
    const middle = enhanceTileSet(base);
    const across = enhanceTileSet(wrapped);
    const colours = (set: TileSet) => [...set.tiles[0]].map((i) => set.palette[i].join(','));
    expect(colours(across)).toEqual(colours({ palette: middle.palette, tiles: [shifted(middle.tiles[0])] }));
  });
});
