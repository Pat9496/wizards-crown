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
export const STATUS_BYTE = 0x2c;
export const FOLLOWING = 2;
export const TRAIL_UNSET = 8;
export const TRAIL_SIZE = GRID_SIZE * GRID_SIZE;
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

const QUEUE_SIZE = 120;
const FIRST_BUDGET = 64;
const SEARCH_ORDER: readonly number[] = [1, 3, 5, 7, 2, 4, 6, 0];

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
  trail: Uint8Array;
}

export function freshTrail(): Uint8Array {
  return new Uint8Array(TRAIL_SIZE).fill(TRAIL_UNSET);
}

export type MovementEvent =
  | { kind: 'moved'; character: number; column: number; row: number; facing: number }
  | { kind: 'turned'; facing: number }
  | { kind: 'refused'; column: number; row: number }
  | { kind: 'ignored' }
  | { kind: 'uncovered'; character: number }
  | { kind: 'water'; character: number; damage: number }
  | { kind: 'text'; text: string }
  | { kind: 'next'; active: number }
  | { kind: 'waited' }
  | { kind: 'routine'; routine: number; tile: number; character: number };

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
    trail: state.trail.slice(),
  };
}

function waterDamage(limit: number, random: (most: number) => number): number {
  let damage = 0;
  while (limit < random(WATER_DRAW)) damage++;
  return damage;
}

function open(state: MovementState, x: number, y: number): boolean {
  return (
    x >= 0 &&
    y >= 0 &&
    x < GRID_SIZE &&
    y < GRID_SIZE &&
    !BLOCKING_TILES.has(state.world.tiles[y * GRID_SIZE + x] & TILE_MASK) &&
    !state.records.some((record) => record[IN_USE_BYTE] !== 0 && record[COLUMN_BYTE] === x && record[ROW_BYTE] === y)
  );
}

function search(state: MovementState, leader: Uint8Array, budget: number): boolean {
  const trail = state.trail;
  trail.fill(TRAIL_UNSET);
  const queueX = new Int8Array(QUEUE_SIZE);
  const queueY = new Int8Array(QUEUE_SIZE);
  let head = -1;
  let tail = 0;
  let x = leader[COLUMN_BYTE];
  let y = leader[ROW_BYTE];
  for (;;) {
    if (budget-- === 0) break;
    if (head === tail) break;
    head = (head + 1) % QUEUE_SIZE;
    if (!BLOCKING_TILES.has(state.world.tiles[y * GRID_SIZE + x] & TILE_MASK)) {
      for (let k = FACINGS - 1; k >= 0; k--) {
        const direction = SEARCH_ORDER[k];
        const nextX = x + STEPS[direction][0];
        const nextY = y + STEPS[direction][1];
        queueX[tail] = nextX;
        queueY[tail] = nextY;
        if (nextX < 0 || nextY < 0 || nextX >= GRID_SIZE || nextY >= GRID_SIZE) continue;
        const cell = nextY * GRID_SIZE + nextX;
        if (trail[cell] !== TRAIL_UNSET) continue;
        trail[cell] = (direction + FACINGS / 2) % FACINGS;
        tail = (tail + 1) % QUEUE_SIZE;
      }
    }
    x = queueX[head];
    y = queueY[head];
  }
  return head !== tail;
}

function modulo(value: number): number {
  return value % FACINGS;
}

function followerDirection(
  state: MovementState,
  follower: Uint8Array,
  leader: Uint8Array,
  random: (most: number) => number,
): number | undefined {
  const cell = follower[ROW_BYTE] * GRID_SIZE + follower[COLUMN_BYTE];
  let budget = FIRST_BUDGET;
  while (state.trail[cell] === TRAIL_UNSET && search(state, leader, budget)) budget <<= 2;
  const heading = state.trail[cell];
  if (heading === TRAIL_UNSET) return undefined;
  const passable = (direction: number): boolean =>
    direction >= 0 && open(state, follower[COLUMN_BYTE] + STEPS[direction][0], follower[ROW_BYTE] + STEPS[direction][1]);
  if (passable(heading)) return heading;
  const turn = random(1) !== 0 ? 1 : -1;
  const aside = modulo(heading + turn);
  if (passable(aside)) return aside;
  const other = modulo(aside - 2 * turn);
  return passable(other) ? other : undefined;
}

function stepFollowers(state: MovementState, leader: number, random: (most: number) => number, events: MovementEvent[]): void {
  for (let k = state.records.length - 1; k >= 0; k--) {
    const record = state.records[k];
    if (record[IN_USE_BYTE] !== 1 || record[STATUS_BYTE] !== FOLLOWING) continue;
    const direction = followerDirection(state, record, state.records[leader], random);
    if (direction !== undefined) arrive(state, k, direction, false, random, events);
  }
}

function arrive(
  state: MovementState,
  index: number,
  direction: number,
  leading: boolean,
  random: (most: number) => number,
  events: MovementEvent[],
): void {
  const mover = state.records[index];
  const x = mover[COLUMN_BYTE] + STEPS[direction][0];
  const y = mover[ROW_BYTE] + STEPS[direction][1];
  const cell = y * GRID_SIZE + x;
  if (leading) state.trail.fill(TRAIL_UNSET);
  mover[COLUMN_BYTE] = x;
  mover[ROW_BYTE] = y;
  mover[FACING_BYTE] = direction & 6;
  events.push({ kind: 'moved', character: index, column: x, row: y, facing: direction & 6 });
  const { world } = state;
  if ((world.tiles[cell] & TILE_MASK) === WATER_TILE) {
    const damage = waterDamage(mover[SWIMMING_BYTE], random);
    if (damage > 0) {
      mover[LIFE_BYTE] = mover[LIFE_BYTE] > damage ? mover[LIFE_BYTE] - damage : 1;
      events.push({ kind: 'water', character: index, damage }, { kind: 'text', text: MOVEMENT_TEXTS.water });
    }
  }
  if (enterSquare(world.tiles, world.extras, world.settings, x, y)) events.push({ kind: 'uncovered', character: index });
  if (leading) stepFollowers(state, index, random, events);
  const routine = squareRoutine(world.extras, world.settings, x, y, leading);
  if (routine !== undefined) events.push({ kind: 'routine', routine, tile: world.extras.layers[0][cell], character: index });
}

function walk(previous: MovementState, direction: number, random: (most: number) => number): MovementStep {
  const events: MovementEvent[] = [];
  const record = previous.records[previous.active];
  const [dx, dy] = STEPS[direction];
  const x = record[COLUMN_BYTE] + dx;
  const y = record[ROW_BYTE] + dy;
  if (
    x < 0 ||
    y < 0 ||
    x >= GRID_SIZE ||
    y >= GRID_SIZE ||
    BLOCKING_TILES.has(previous.world.tiles[y * GRID_SIZE + x] & TILE_MASK) ||
    held(previous, x, y)
  ) {
    events.push({ kind: 'refused', column: x, row: y });
    return { state: previous, events };
  }
  const state = copy(previous);
  arrive(state, state.active, direction, true, random, events);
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
  if (letter === KEY_WAIT) {
    const state = copy(previous);
    const events: MovementEvent[] = [{ kind: 'waited' }];
    stepFollowers(state, state.active, random, events);
    return { state, events };
  }
  if (letter === KEY_NEXT) {
    const members = present(previous.records);
    if (members.length === 0) return { state: previous, events: [{ kind: 'ignored' }] };
    const after = members.find((member) => member > previous.active) ?? members[0];
    if (after === previous.active) return { state: previous, events: [{ kind: 'next', active: after }] };
    const state = copy(previous);
    state.records[previous.active][STATUS_BYTE] = state.records[after][STATUS_BYTE];
    state.records[after][STATUS_BYTE] = 0;
    state.trail.fill(TRAIL_UNSET);
    return { state: { ...state, active: after }, events: [{ kind: 'next', active: after }] };
  }
  return { state: previous, events: [{ kind: 'ignored' }] };
}
