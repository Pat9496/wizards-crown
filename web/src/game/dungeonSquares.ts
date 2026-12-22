import { GRID_CELLS, GRID_SIZE, type DungeonExtras } from './model.ts';

export const TYPE_TABLE = 160;
export const KIND_RECORD = 32;
export const RECORD_SIZE = 8;
export const UNEXPLORED = 0x40;
export const AREA_DONE = 0x80;

const STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, -1],
  [1, 0],
  [1, 1],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [-1, -1],
];

const signed = (value: number): number => (value << 24) >> 24;

export function squareRoutine(extras: DungeonExtras, settings: Uint8Array, x: number, y: number, flag: boolean): number | undefined {
  const type = extras.layers[0][y * GRID_SIZE + x];
  const routine = settings[TYPE_TABLE + type];
  const kind = extras.records[KIND_RECORD * RECORD_SIZE + routine];
  return kind === 1 || kind === 8 || (kind === 9 && flag) ? routine : undefined;
}

function uncover(map: Uint8Array, extras: DungeonExtras, settings: Uint8Array, number: number): void {
  settings[number] = 1;
  for (let cell = 0; cell < GRID_CELLS; cell++) {
    if (signed(extras.layers[1][cell]) !== number) continue;
    map[cell] &= ~UNEXPLORED;
    const x = cell % GRID_SIZE;
    const y = Math.floor(cell / GRID_SIZE);
    for (const [dx, dy] of STEPS) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && nx < GRID_SIZE && ny >= 0 && ny < GRID_SIZE) map[ny * GRID_SIZE + nx] &= ~UNEXPLORED;
    }
  }
}

export function enterSquare(map: Uint8Array, extras: DungeonExtras, settings: Uint8Array, x: number, y: number): boolean {
  const area = signed(extras.layers[1][y * GRID_SIZE + x]);
  if (area <= 0 || signed(settings[area]) < 0) return false;
  settings[area] = AREA_DONE;
  for (let k = 0; k < RECORD_SIZE; k++) {
    const listed = signed(extras.records[area * RECORD_SIZE + k]);
    if (listed < 0) break;
    if (settings[listed] === 0) uncover(map, extras, settings, listed);
  }
  return true;
}
