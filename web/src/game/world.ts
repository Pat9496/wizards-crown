import { GRID_SIZE, MAP_COUNT, type MapData } from './model.ts';

export const WORLD_COLUMNS = 2;
export const WORLD_ROWS = 3;
export const WORLD_WIDTH = WORLD_COLUMNS * GRID_SIZE;
export const WORLD_HEIGHT = WORLD_ROWS * GRID_SIZE;
export const CITY_MAP = 0;

const GATE_TILE = 5;
const CITY_GATE: Position = { map: CITY_MAP, x: 14, y: 29 };
const CITY_GATE_OUTSIDE: Position = { map: 1, x: 23, y: 0 };
const ENTER_CITY: Position = { map: CITY_MAP, x: 14, y: 28 };
const LEAVE_CITY: Position = { map: 1, x: 23, y: 1 };
const WALL_TILES_BELOW = 8;
const BLOCKED_TILES = [43, 59];

export interface Position {
  map: number;
  x: number;
  y: number;
}

export type Step =
  | { kind: 'moved'; position: Position }
  | { kind: 'blocked'; position: Position; tile: number }
  | { kind: 'edge'; position: Position };

function sameSquare(a: Position, b: Position): boolean {
  return a.map === b.map && a.x === b.x && a.y === b.y;
}

export function isBlocked(tile: number): boolean {
  if (BLOCKED_TILES.includes(tile)) return true;
  return tile < WALL_TILES_BELOW && tile !== GATE_TILE;
}

export function regionOf(worldX: number, worldY: number): number {
  return Math.floor(worldY / GRID_SIZE) * WORLD_COLUMNS + Math.floor(worldX / GRID_SIZE) + 1;
}

export function toWorld(position: Position): { x: number; y: number } {
  if (position.map === CITY_MAP) throw new Error('The walled city is not part of the world grid');
  const index = position.map - 1;
  return { x: (index % WORLD_COLUMNS) * GRID_SIZE + position.x, y: Math.floor(index / WORLD_COLUMNS) * GRID_SIZE + position.y };
}

export function fromWorld(worldX: number, worldY: number): Position {
  if (worldX < 0 || worldY < 0 || worldX >= WORLD_WIDTH || worldY >= WORLD_HEIGHT) throw new Error('That square is outside the world');
  return { map: regionOf(worldX, worldY), x: worldX % GRID_SIZE, y: worldY % GRID_SIZE };
}

export function tileAt(maps: MapData[], position: Position): number {
  if (position.map < 0 || position.map >= MAP_COUNT) throw new Error(`There is no map ${position.map}`);
  if (position.x < 0 || position.y < 0 || position.x >= GRID_SIZE || position.y >= GRID_SIZE)
    throw new Error('That square is outside the map');
  return maps[position.map].tiles[position.y * GRID_SIZE + position.x];
}

export function step(maps: MapData[], from: Position, dx: number, dy: number): Step {
  const x = from.x + dx;
  const y = from.y + dy;
  let target: Position;
  if (from.map === CITY_MAP) {
    if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) return { kind: 'edge', position: from };
    target = { map: CITY_MAP, x, y };
  } else {
    const world = toWorld(from);
    const wx = world.x + dx;
    const wy = world.y + dy;
    if (wx < 0 || wy < 0 || wx >= WORLD_WIDTH || wy >= WORLD_HEIGHT) return { kind: 'edge', position: from };
    target = fromWorld(wx, wy);
  }
  if (sameSquare(target, CITY_GATE)) return { kind: 'moved', position: LEAVE_CITY };
  if (sameSquare(target, CITY_GATE_OUTSIDE)) return { kind: 'moved', position: ENTER_CITY };
  const tile = tileAt(maps, target);
  if (isBlocked(tile)) return { kind: 'blocked', position: from, tile };
  return { kind: 'moved', position: target };
}
