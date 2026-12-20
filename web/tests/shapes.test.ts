import { describe, expect, it } from 'vitest';
import { atariTileSet, c64TileSet, dosTileSet, TILE_SIZE, TILES_PER_SET } from '../src/data/shapes.ts';

describe('tile sets', () => {
  it('decode a DOS tile of 2 bits a pixel, high pair first', () => {
    const raw = new Uint8Array(TILES_PER_SET * 64 + 1);
    raw[TILES_PER_SET * 64] = 0x1a;
    raw.set([0b00011011, 0xff, 0, 0], 64);
    const set = dosTileSet(raw);
    expect(set.tiles.length).toBe(TILES_PER_SET);
    expect([...set.tiles[1].subarray(0, 8)]).toEqual([0, 1, 2, 3, 3, 3, 3, 3]);
    expect(set.tiles[0].every((v) => v === 0)).toBe(true);
  });
  it('decode an Atari ST tile of four bit planes and a 3-bit palette', () => {
    const raw = new Uint8Array(36 + TILES_PER_SET * 128);
    raw.set([0x07, 0x00], 2 + 3 * 2);
    raw.set([0x80, 0x00, 0x80, 0x00, 0x00, 0x00, 0x00, 0x00], 36);
    const set = atariTileSet(raw);
    expect(set.palette[3]).toEqual([255, 0, 0]);
    expect(set.tiles[0][0]).toBe(3);
    expect(set.tiles[0][1]).toBe(0);
    expect(set.tiles[0].length).toBe(TILE_SIZE * TILE_SIZE);
  });
  it('decode a C64 tile with its bottom quarters taken from the second 256 glyphs', () => {
    const glyphs = new Uint8Array(2 + 512 * 8 - 1);
    glyphs.fill(0xff, 2 + 5 * 8, 2 + 5 * 8 + 1);
    glyphs.fill(0x80, 2 + (256 + 5) * 8, 2 + (256 + 5) * 8 + 1);
    const shapes = new Uint8Array(2 + TILES_PER_SET * 8);
    shapes.set([5, 0, 5, 0, 1, 0, 1, 0], 2);
    const set = c64TileSet(glyphs, shapes);
    expect(set.tiles[0][0]).toBe(1);
    expect(set.tiles[0][7]).toBe(1);
    expect(set.tiles[0][8 * TILE_SIZE]).toBe(1);
    expect(set.tiles[0][8 * TILE_SIZE + 1]).toBe(0);
  });
  it('refuse files of the wrong size or without the end mark', () => {
    expect(() => dosTileSet(new Uint8Array(4097))).toThrow();
    expect(() => atariTileSet(new Uint8Array(100))).toThrow();
  });
});
