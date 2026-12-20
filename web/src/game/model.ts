import type { Version } from '../data/files.ts';

export const GRID_SIZE = 30;
export const GRID_CELLS = GRID_SIZE * GRID_SIZE;
export const MAP_COUNT = 7;

export interface MapData {
  tiles: Uint8Array;
  marked: Uint8Array;
}

export interface Difference {
  kind: 'map' | 'encounter';
  index: number;
  cell: number;
  values: Partial<Record<Version, number>>;
  chosen: number;
}

export interface GameData {
  versions: Version[];
  maps: MapData[];
  encounters: Uint8Array[];
  differences: Difference[];
}
