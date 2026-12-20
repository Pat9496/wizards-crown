import { GRID_SIZE, type MapData } from '../game/model.ts';
import type { MapTiles } from '../data/tilesets.ts';
import { TILE_SIZE, type TileSet } from '../data/shapes.ts';

export const MAP_PIXELS = GRID_SIZE * TILE_SIZE;
const NO_ENCOUNTER = 255;
const BLANK = new Uint8Array(TILE_SIZE * TILE_SIZE);
const ZONE_ALPHA = 0.45;

export interface RenderOptions {
  encounters?: Uint8Array | undefined;
  marks?: boolean;
}

function zoneColour(group: number): [number, number, number] {
  const hue = ((group * 137) % 360) / 60;
  const x = 1 - Math.abs((hue % 2) - 1);
  const [r, g, b] = [
    [1, x, 0],
    [x, 1, 0],
    [0, 1, x],
    [0, x, 1],
    [x, 0, 1],
    [1, 0, x],
  ][Math.floor(hue) % 6];
  return [Math.round(r * 255), Math.round(g * 255), Math.round(b * 255)];
}

export function renderMap(map: MapData, tiles: MapTiles, options: RenderOptions = {}): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(MAP_PIXELS * MAP_PIXELS * 4);
  for (let y = 0; y < MAP_PIXELS; y++)
    for (let x = 0; x < MAP_PIXELS; x++) {
      const cell = Math.floor(y / TILE_SIZE) * GRID_SIZE + Math.floor(x / TILE_SIZE);
      const shape: Uint8Array = tiles.set.tiles[tiles.shapes[map.tiles[cell]]] ?? BLANK;
      let [r, g, b] = tiles.set.palette[shape[(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)]];
      const group = options.encounters?.[cell];
      if (group !== undefined && group !== NO_ENCOUNTER) {
        const [zr, zg, zb] = zoneColour(group);
        r = Math.round(r * (1 - ZONE_ALPHA) + zr * ZONE_ALPHA);
        g = Math.round(g * (1 - ZONE_ALPHA) + zg * ZONE_ALPHA);
        b = Math.round(b * (1 - ZONE_ALPHA) + zb * ZONE_ALPHA);
      }
      if (
        options.marks &&
        map.marked[cell] &&
        (x % TILE_SIZE < 2 || y % TILE_SIZE < 2 || x % TILE_SIZE > TILE_SIZE - 3 || y % TILE_SIZE > TILE_SIZE - 3)
      ) {
        r = g = b = 255;
      }
      const at = (y * MAP_PIXELS + x) * 4;
      rgba[at] = r;
      rgba[at + 1] = g;
      rgba[at + 2] = b;
      rgba[at + 3] = 255;
    }
  return rgba;
}

export const SHEET_COLUMNS = 8;
export const SHEET_PIXELS = SHEET_COLUMNS * TILE_SIZE;

export function renderSheet(set: TileSet): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(SHEET_PIXELS * SHEET_PIXELS * 4);
  for (let y = 0; y < SHEET_PIXELS; y++)
    for (let x = 0; x < SHEET_PIXELS; x++) {
      const n = Math.floor(y / TILE_SIZE) * SHEET_COLUMNS + Math.floor(x / TILE_SIZE);
      const shape: Uint8Array = set.tiles[n] ?? BLANK;
      const [r, g, b] = set.palette[shape[(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)]];
      const at = (y * SHEET_PIXELS + x) * 4;
      rgba[at] = r;
      rgba[at + 1] = g;
      rgba[at + 2] = b;
      rgba[at + 3] = 255;
    }
  return rgba;
}
