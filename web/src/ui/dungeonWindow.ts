import type { MapTiles } from '../data/tilesets.ts';
import { TILE_SIZE, type TileSet } from '../data/shapes.ts';
import { COLUMN_BYTE, FACING_BYTE, IN_USE_BYTE, ROW_BYTE } from '../game/dungeon/movement.ts';
import { WINDOW_HEIGHT, WINDOW_WIDTH } from './outdoorFrame.ts';

export const COVERED = 0x40;
export const TILE_BYTE = 41;
const TILE_MASK = 0x3f;
const BACKGROUND = 0;

export interface WindowFigure {
  x: number;
  y: number;
  tile: number;
  active: boolean;
}

export function partyFigures(records: readonly Uint8Array[], active: number): WindowFigure[] {
  const figures = records.flatMap((record, k): WindowFigure[] =>
    record[IN_USE_BYTE] === 0 || record.length <= FACING_BYTE
      ? []
      : [{ x: record[COLUMN_BYTE], y: record[ROW_BYTE], tile: record[TILE_BYTE], active: k === active }],
  );
  return [...figures.filter((figure) => !figure.active), ...figures.filter((figure) => figure.active)];
}

export function pickFigures(
  sets: readonly { version: string; label: string; set: TileSet }[],
  look: { version: string; label: string },
): TileSet | undefined {
  return (sets.find((entry) => entry.label === look.label) ?? sets.find((entry) => entry.version === look.version))?.set;
}

function paint(rgba: Uint8ClampedArray, x: number, y: number, colour: readonly number[]): void {
  const at = (y * WINDOW_WIDTH + x) * 4;
  rgba[at] = colour[0];
  rgba[at + 1] = colour[1];
  rgba[at + 2] = colour[2];
  rgba[at + 3] = 255;
}

export function renderDungeonWindow(
  raw: Uint8Array,
  tiles: MapTiles,
  origin: { x: number; y: number },
  figures: readonly WindowFigure[],
  characters: TileSet | undefined,
  gridSize: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(WINDOW_WIDTH * WINDOW_HEIGHT * 4);
  for (let y = 0; y < WINDOW_HEIGHT; y++)
    for (let x = 0; x < WINDOW_WIDTH; x++) {
      const column = origin.x + Math.floor(x / TILE_SIZE);
      const row = origin.y + Math.floor(y / TILE_SIZE);
      const square = column < gridSize && row < gridSize ? raw[row * gridSize + column] : COVERED;
      const shape: Uint8Array | undefined = square & COVERED ? undefined : tiles.set.tiles[tiles.shapes[square & TILE_MASK]];
      paint(rgba, x, y, shape ? tiles.set.palette[shape[(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)]] : [0, 0, 0]);
    }
  if (!characters) return rgba;
  for (const figure of figures) {
    const picture = characters.tiles[figure.tile];
    const left = (figure.x - origin.x) * TILE_SIZE;
    const top = (figure.y - origin.y) * TILE_SIZE;
    if (!picture || left < 0 || top < 0 || left + TILE_SIZE > WINDOW_WIDTH || top + TILE_SIZE > WINDOW_HEIGHT) continue;
    for (let y = 0; y < TILE_SIZE; y++)
      for (let x = 0; x < TILE_SIZE; x++) {
        const index = picture[y * TILE_SIZE + x];
        if (index !== BACKGROUND) paint(rgba, left + x, top + y, characters.palette[index]);
        else if (figure.active) paint(rgba, left + x, top + y, [255, 255, 255]);
      }
  }
  return rgba;
}
