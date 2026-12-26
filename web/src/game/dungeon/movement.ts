import { BLOCKING_TILES } from '../board.ts';
import { enterSquare, squareRoutine } from '../dungeonSquares.ts';
import { GRID_SIZE } from '../model.ts';
import type { DoorWorld } from './doors.ts';

export const COLUMN_BYTE = 79;
export const ROW_BYTE = 80;
export const FACING_BYTE = 81;
export const LIFE_BYTE = 0x19;
export const SWIMMING_BYTE = 0x3c;
export const IN_USE_BYTE = 0x1f;
export const WATER_TILE = 24;
export const WATER_DRAW = 99;
export const NO_DIRECTION = 10;
export const MOVEMENT_TEXTS = { water: ' swallows some water' } as const;

const TILE_MASK = 0x3f;
const FACINGS = 8;
const TURN = 2;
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

export const DIGIT_DIRECTIONS: readonly number[] = [5, 4, 3, 6, NO_DIRECTION, 2, 7, 0, 1];
export const EXTENDED_FROM = 0xc7;
export const EXTENDED_DIRECTIONS: readonly number[] = [7, 0, 1, NO_DIRECTION, 6, NO_DIRECTION, 2, NO_DIRECTION, 5, 4, 3];

const KEY_ONE = 0x31;
const KEYS_LEFT = [0x3c, 0x2c];
const KEYS_RIGHT = [0x3e, 0x2e];
const KEY_NEXT = 0x6e;
const KEY_WAIT = 0x77;
const LOWER = 0x20;

export type MovementWorld = DoorWorld;

export interface MovementState {
  world: MovementWorld;
  records: Uint8Array[];
  active: number;
}

export type MovementEvent =
  | { kind: 'moved'; column: number; row: number; facing: number }
  | { kind: 'turned'; facing: number }
  | { kind: 'refused'; column: number; row: number }
  | { kind: 'ignored' }
  | { kind: 'uncovered' }
  | { kind: 'water'; character: number; damage: number }
  | { kind: 'text'; text: string }
  | { kind: 'next'; active: number }
  | { kind: 'waited' }
  | { kind: 'routine'; routine: number; tile: number };

export interface MovementStep {
  state: MovementState;
  events: MovementEvent[];
}

export function keyDirection(key: number): number | undefined {
  const digit = key - KEY_ONE;
  if (digit >= 0 && digit < DIGIT_DIRECTIONS.length) return DIGIT_DIRECTIONS[digit];
  const extended = key - EXTENDED_FROM;
  if (extended >= 0 && extended < EXTENDED_DIRECTIONS.length) return EXTENDED_DIRECTIONS[extended];
  return undefined;
}

export function present(records: readonly Uint8Array[]): number[] {
  return records.flatMap((record, k) => (record[IN_USE_BYTE] === 0 ? [] : [k]));
}

function held(state: MovementState, column: number, row: number): boolean {
  return state.records.some(
    (record, k) => k !== state.active && record[IN_USE_BYTE] !== 0 && record[COLUMN_BYTE] === column && record[ROW_BYTE] === row,
  );
}

function copy(state: MovementState): MovementState {
  return {
    ...state,
    world: { ...state.world, tiles: state.world.tiles.slice(), settings: state.world.settings.slice() },
    records: state.records.map((record) => record.slice()),
  };
}

function waterDamage(limit: number, random: (most: number) => number): number {
  let damage = 0;
  while (limit < random(WATER_DRAW)) damage++;
  return damage;
}

function walk(previous: MovementState, direction: number, random: (most: number) => number): MovementStep {
  const events: MovementEvent[] = [];
  const record = previous.records[previous.active];
  const column = record[COLUMN_BYTE];
  const row = record[ROW_BYTE];
  const [dx, dy] = STEPS[direction];
  const x = column + dx;
  const y = row + dy;
  const cell = y * GRID_SIZE + x;
  if (
    x < 0 ||
    y < 0 ||
    x >= GRID_SIZE ||
    y >= GRID_SIZE ||
    BLOCKING_TILES.has(previous.world.tiles[cell] & TILE_MASK) ||
    held(previous, x, y)
  ) {
    events.push({ kind: 'refused', column: x, row: y });
    return { state: previous, events };
  }
  const state = copy(previous);
  const mover = state.records[state.active];
  mover[COLUMN_BYTE] = x;
  mover[ROW_BYTE] = y;
  mover[FACING_BYTE] = direction & 6;
  events.push({ kind: 'moved', column: x, row: y, facing: direction & 6 });
  const { world } = state;
  if ((world.tiles[cell] & TILE_MASK) === WATER_TILE) {
    const damage = waterDamage(mover[SWIMMING_BYTE], random);
    if (damage > 0) {
      mover[LIFE_BYTE] = mover[LIFE_BYTE] > damage ? mover[LIFE_BYTE] - damage : 1;
      events.push({ kind: 'water', character: state.active, damage }, { kind: 'text', text: MOVEMENT_TEXTS.water });
    }
  }
  if (enterSquare(world.tiles, world.extras, world.settings, x, y)) events.push({ kind: 'uncovered' });
  const routine = squareRoutine(world.extras, world.settings, x, y, true);
  if (routine !== undefined) events.push({ kind: 'routine', routine, tile: world.extras.layers[0][cell] });
  return { state, events };
}

export function press(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  if (KEYS_LEFT.includes(key) || KEYS_RIGHT.includes(key)) {
    const state = copy(previous);
    const record = state.records[state.active];
    const turn = KEYS_RIGHT.includes(key) ? TURN : FACINGS - TURN;
    record[FACING_BYTE] = (record[FACING_BYTE] + turn) % FACINGS;
    return { state, events: [{ kind: 'turned', facing: record[FACING_BYTE] }] };
  }
  const direction = keyDirection(key);
  if (direction !== undefined) {
    if (direction === NO_DIRECTION) return { state: previous, events: [{ kind: 'ignored' }] };
    return walk(previous, direction, random);
  }
  const letter = key | LOWER;
  if (letter === KEY_WAIT) return { state: previous, events: [{ kind: 'waited' }] };
  if (letter === KEY_NEXT) {
    const members = present(previous.records);
    if (members.length === 0) return { state: previous, events: [{ kind: 'ignored' }] };
    const after = members.find((member) => member > previous.active) ?? members[0];
    return { state: { ...previous, active: after }, events: [{ kind: 'next', active: after }] };
  }
  return { state: previous, events: [{ kind: 'ignored' }] };
}
