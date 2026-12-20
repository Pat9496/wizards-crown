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
