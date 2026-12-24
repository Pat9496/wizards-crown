import type { Picture } from './picture.ts';
import { TILE_SIZE, type Rgb, type TileSet } from './shapes.ts';

const MAX_LEVEL = 3;
const LEVELS = MAX_LEVEL * 2 + 1;
const SATURATION = 1.25;
const LIGHT_STEP = 0.07;
const WARM: Rgb = [255, 236, 190];
const COOL: Rgb = [50, 60, 130];
const TINT = 0.07;

function luminance([r, g, b]: Rgb): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function toHsl([r, g, b]: Rgb): [number, number, number] {
  const [rn, gn, bn] = [r / 255, g / 255, b / 255];
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  const l = (max + min) / 2;
  if (max === min) return [0, 0, l];
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  const h = max === rn ? (gn - bn) / d + (gn < bn ? 6 : 0) : max === gn ? (bn - rn) / d + 2 : (rn - gn) / d + 4;
  return [h / 6, s, l];
}

function fromHsl([h, s, l]: [number, number, number]): Rgb {
  if (s === 0) return [Math.round(l * 255), Math.round(l * 255), Math.round(l * 255)];
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  const channel = (t: number) => {
    const u = (t + 1) % 1;
    if (u < 1 / 6) return p + (q - p) * 6 * u;
    if (u < 1 / 2) return q;
    if (u < 2 / 3) return p + (q - p) * (2 / 3 - u) * 6;
    return p;
  };
  return [Math.round(channel(h + 1 / 3) * 255), Math.round(channel(h) * 255), Math.round(channel(h - 1 / 3) * 255)];
}

function shaded(colour: Rgb, level: number): Rgb {
  const [h, s, l] = toHsl(colour);
  const lit = fromHsl([h, Math.min(1, s * SATURATION), Math.min(1, Math.max(0, l + level * LIGHT_STEP))]);
  if (level === 0) return lit;
  const tint = level > 0 ? WARM : COOL;
  const amount = Math.abs(level) * TINT;
  return lit.map((value, c) => Math.round(value * (1 - amount) + tint[c] * amount)) as Rgb;
}

const NEIGHBOURS: ReadonlyArray<readonly [number, number]> = [
  [-1, 0],
  [1, 0],
  [0, -1],
  [0, 1],
];
const TONE = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function wrap(value: number): number {
  return (value + TILE_SIZE) % TILE_SIZE;
}

function levelAt(tile: Uint8Array, palette: Rgb[], x: number, y: number): number {
  const colour = tile[y * TILE_SIZE + x];
  const own = luminance(palette[colour]);
  const at = (nx: number, ny: number): number => tile[wrap(ny) * TILE_SIZE + wrap(nx)];
  const darker = (nx: number, ny: number): boolean => {
    const other = at(nx, ny);
    return other !== colour && luminance(palette[other]) < own;
  };
  const edge = (darker(x - 1, y) || darker(x, y - 1) ? 2 : 0) - (darker(x + 1, y) || darker(x, y + 1) ? 2 : 0);
  if (edge !== 0 || NEIGHBOURS.some(([dx, dy]) => at(x + dx, y + dy) !== colour)) return Math.round(edge / 1.5);
  const tone = TONE[(y % 4) * 4 + (x % 4)];
  return tone < 4 ? 1 : tone >= 12 ? -1 : 0;
}

export function enhanceTileSet(set: TileSet): TileSet {
  const palette: Rgb[] = [];
  const indices = new Map<number, number>();
  const tiles = set.tiles.map((tile) => {
    const out = new Uint8Array(tile.length);
    for (let y = 0; y < TILE_SIZE; y++)
      for (let x = 0; x < TILE_SIZE; x++) {
        const colour = tile[y * TILE_SIZE + x];
        const black = luminance(set.palette[colour]) === 0;
        const level = black ? 0 : levelAt(tile, set.palette, x, y);
        const key = colour * LEVELS + level + MAX_LEVEL;
        let index = indices.get(key);
        if (index === undefined) {
          index = palette.length;
          palette.push(black ? set.palette[colour] : shaded(set.palette[colour], level));
          indices.set(key, index);
        }
        out[y * TILE_SIZE + x] = index;
      }
    return out;
  });
  return { palette, tiles };
}

const EDGE_CONTRAST = 50;
const MIN_RUN = 5;

function pictureLevel(picture: Picture, width: number, height: number, x: number, y: number): number {
  const { pixels, palette } = picture;
  const colour = pixels[y * width + x];
  const own = luminance(palette[colour]);
  const darker = (nx: number, ny: number): boolean => {
    if (nx < 0 || ny < 0 || nx >= width || ny >= height) return false;
    return own - luminance(palette[pixels[ny * width + nx]]) >= EDGE_CONTRAST;
  };
  let level = (darker(x - 1, y) || darker(x, y - 1) ? 1 : 0) - (darker(x + 1, y) || darker(x, y + 1) ? 1 : 0);
  let top = y;
  while (top > 0 && pixels[(top - 1) * width + x] === colour) top--;
  let bottom = y;
  while (bottom < height - 1 && pixels[(bottom + 1) * width + x] === colour) bottom++;
  const length = bottom - top + 1;
  if (length >= MIN_RUN) {
    const position = (y - top + 0.5) / length;
    level += position < 1 / 3 ? 1 : position > 2 / 3 ? -1 : 0;
  }
  return Math.max(-MAX_LEVEL, Math.min(MAX_LEVEL, level));
}

export function enhancePicture(picture: Picture, width: number): Picture {
  const height = picture.pixels.length / width;
  const palette: Rgb[] = [];
  const indices = new Map<number, number>();
  const pixels = new Uint8Array(picture.pixels.length);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const colour = picture.pixels[y * width + x];
      const black = luminance(picture.palette[colour]) === 0;
      const level = black ? 0 : pictureLevel(picture, width, height, x, y);
      const key = colour * LEVELS + level + MAX_LEVEL;
      let index = indices.get(key);
      if (index === undefined) {
        index = palette.length;
        palette.push(black ? picture.palette[colour] : shaded(picture.palette[colour], level));
        indices.set(key, index);
      }
      pixels[y * width + x] = index;
    }
  return { palette, pixels };
}
