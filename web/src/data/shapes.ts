export const TILE_SIZE = 16;
export const TILES_PER_SET = 64;

export type Rgb = [number, number, number];

export interface TileSet {
  palette: Rgb[];
  tiles: Uint8Array[];
}

const DOS_END_OF_FILE = 0x1a;
const ATARI_HEADER = 36;
const ATARI_PALETTE_AT = 2;
const ATARI_COLOURS = 16;
const ATARI_TILE_BYTES = 128;
const DOS_TILE_BYTES = 64;

export const CGA_PALETTE: Rgb[] = [
  [0, 0, 0],
  [85, 255, 255],
  [255, 85, 255],
  [255, 255, 255],
];

export function atariTileSet(raw: Uint8Array): TileSet {
  if (raw.length !== ATARI_HEADER + TILES_PER_SET * ATARI_TILE_BYTES) throw new Error('An Atari ST shape file is 8,228 bytes');
  const palette: Rgb[] = [];
  for (let i = 0; i < ATARI_COLOURS; i++) {
    const word = (raw[ATARI_PALETTE_AT + i * 2] << 8) | raw[ATARI_PALETTE_AT + i * 2 + 1];
    palette.push([0, 1, 2].map((c) => Math.round((((word >> (8 - c * 4)) & 7) * 255) / 7)) as Rgb);
  }
  const tiles: Uint8Array[] = [];
  for (let n = 0; n < TILES_PER_SET; n++) {
    const tile = new Uint8Array(TILE_SIZE * TILE_SIZE);
    for (let y = 0; y < TILE_SIZE; y++) {
      const row = ATARI_HEADER + n * ATARI_TILE_BYTES + y * 8;
      const planes = [0, 1, 2, 3].map((p) => (raw[row + p * 2] << 8) | raw[row + p * 2 + 1]);
      for (let x = 0; x < TILE_SIZE; x++) {
        let colour = 0;
        for (let p = 0; p < 4; p++) colour |= ((planes[p] >> (15 - x)) & 1) << p;
        tile[y * TILE_SIZE + x] = colour;
      }
    }
    tiles.push(tile);
  }
  return { palette, tiles };
}

export function dosTileSet(raw: Uint8Array, palette: Rgb[] = CGA_PALETTE): TileSet {
  if (raw.length !== TILES_PER_SET * DOS_TILE_BYTES + 1 || raw[raw.length - 1] !== DOS_END_OF_FILE)
    throw new Error('A DOS shape file is 4,096 bytes and an end-of-file mark');
  const tiles: Uint8Array[] = [];
  for (let n = 0; n < TILES_PER_SET; n++) {
    const tile = new Uint8Array(TILE_SIZE * TILE_SIZE);
    for (let y = 0; y < TILE_SIZE; y++)
      for (let x = 0; x < TILE_SIZE; x++) tile[y * TILE_SIZE + x] = (raw[n * DOS_TILE_BYTES + y * 4 + (x >> 2)] >> (6 - 2 * (x & 3))) & 3;
    tiles.push(tile);
  }
  return { palette, tiles };
}

export const C64_PALETTE: Rgb[] = [
  [0, 0, 0],
  [255, 255, 255],
  [104, 55, 43],
  [112, 164, 178],
  [111, 61, 134],
  [88, 141, 67],
  [53, 40, 121],
  [184, 199, 111],
  [111, 79, 37],
  [67, 57, 0],
  [154, 103, 89],
  [68, 68, 68],
  [108, 108, 108],
  [154, 210, 132],
  [108, 94, 181],
  [149, 149, 149],
];

const C64_LOAD_ADDRESS = 2;
const C64_GLYPHS = 512;
const C64_SHAPE_BYTES = 8;

export function c64TileSet(glyphs: Uint8Array, shapes: Uint8Array, multicolour: [number, number] = [1, 5]): TileSet {
  if (glyphs.length < C64_LOAD_ADDRESS + C64_GLYPHS * 8 - 1 || shapes.length !== C64_LOAD_ADDRESS + TILES_PER_SET * C64_SHAPE_BYTES)
    throw new Error('A C64 tile set is 4,095 bytes of glyphs and 512 bytes of shapes, each behind a load address');
  const tiles: Uint8Array[] = [];
  for (let n = 0; n < TILES_PER_SET; n++) {
    const tile = new Uint8Array(TILE_SIZE * TILE_SIZE);
    for (let q = 0; q < 4; q++) {
      const glyph = shapes[C64_LOAD_ADDRESS + n * C64_SHAPE_BYTES + q] + (q >> 1) * 256;
      const colour = shapes[C64_LOAD_ADDRESS + n * C64_SHAPE_BYTES + 4 + q] & 15;
      for (let y = 0; y < 8; y++) {
        const bits = glyphs[C64_LOAD_ADDRESS + glyph * 8 + y] ?? 0;
        for (let x = 0; x < 8; x++) {
          let pixel: number;
          if (colour >= 8) {
            const value = (bits >> (6 - (x & 6))) & 3;
            pixel = value === 0 ? 0 : value === 1 ? multicolour[0] : value === 2 ? multicolour[1] : colour & 7;
          } else pixel = (bits >> (7 - x)) & 1 ? colour : 0;
          tile[((q >> 1) * 8 + y) * TILE_SIZE + (q & 1) * 8 + x] = pixel;
        }
      }
    }
    tiles.push(tile);
  }
  return { palette: C64_PALETTE, tiles };
}
