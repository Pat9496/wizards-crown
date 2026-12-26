import { addMinutes, type Clock, HOURS_PER_DAY, MINUTES_PER_HOUR, NIGHT_FROM } from '../clock.ts';
import { KIND_RECORD, RECORD_SIZE, TYPE_TABLE } from '../dungeonSquares.ts';
import { GRID_SIZE, type DungeonExtras } from '../model.ts';

export const TILE_MASK = 0x3f;
export const DOOR_TILES: readonly number[] = [6, 7, 18];
export const LOCKED_KIND = 6;
export const DIFFICULTY_AT = 0x20;
export const FIGHT_LIMIT_AT = 0x28;
export const FAILURE_MINUTES = 5;
export const FAILURE_FIGHT_ROUTINE = 1;
const DUNGEON_B = 1;
const DUNGEON_C = 2;
const FACING_STEPS: readonly (readonly [number, number])[] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const STRENGTH = 0x15;
const SPELL_POINTS = 0x20;
const NIGHT_VISION = 0x30;
const PICKLOCK = 0x43;
const CAST_SPELL = 0x4c;
const ITEM_SLOTS = 0x52;
const ITEM_SLOT_SIZE = 8;
const ITEM_SLOT_COUNT = 10;
const READIED = 0x80;
const ITEM_LOCKPICKS = 9;
const ITEM_CROWBAR = 11;
const CROWBAR_FACTOR = 4;
const FIGHT_DRAW = 255;

export const DOOR_TEXTS = {
  locked: 'It is locked.',
  spell: 'Do you wish to cast unlock (y/n)?',
  spellFails: 'The spell fails.',
  pick: 'Do you wish to pick the lock (y/n)?',
  noPicks: 'To pick the lock you must ready your    lockpicks.',
  force: 'Do you want to force the lock (y/n)?',
  fails: 'You fail to open it.',
} as const;

export type DoorQuestion = 'spell' | 'pick' | 'force';

export type DoorEvent =
  | { kind: 'text'; text: string }
  | { kind: 'question'; question: DoorQuestion }
  | { kind: 'routine'; routine: number; tile: number }
  | { kind: 'midnight' };

export interface Light {
  word: number;
  foxfire: boolean;
  unknown: readonly number[];
}

export interface DoorWorld {
  dungeon: number;
  tiles: Uint8Array;
  extras: DungeonExtras;
  settings: Uint8Array;
}

export interface DoorParty {
  records: readonly Uint8Array[];
  active: number;
  leader: number;
  clock: Clock;
  light: Light;
  dataSlots?: Uint8Array;
}

export interface DoorSquare {
  tile: number;
  type: number;
  routine: number;
  kind: number;
  difficulty: number;
}

export interface DoorState {
  world: DoorWorld;
  square: DoorSquare;
  records: Uint8Array[];
  active: number;
  leader: number;
  clock: Clock;
  light: Light;
  dataSlots: Uint8Array;
  asking: DoorQuestion | undefined;
}

export interface DoorStep {
  state: DoorState;
  events: DoorEvent[];
}

export function ahead(column: number, row: number, facing: number): [number, number] {
  const [dx, dy] = FACING_STEPS[(facing >> 1) & 3];
  return [column + dx, row + dy];
}

export function doorSquare(world: DoorWorld, column: number, row: number): DoorSquare | undefined {
  if (column < 0 || row < 0 || column >= GRID_SIZE || row >= GRID_SIZE) return undefined;
  const cell = row * GRID_SIZE + column;
  const tile = world.tiles[cell] & TILE_MASK;
  if (!DOOR_TILES.includes(tile)) return undefined;
  const type = world.extras.layers[0][cell];
  const routine = world.settings[TYPE_TABLE + type];
  const kind = world.extras.records[KIND_RECORD * RECORD_SIZE + routine];
  return { tile, type, routine, kind, difficulty: world.settings[DIFFICULTY_AT + type] };
}

function readied(bytes: Uint8Array, item: number): boolean {
  for (let slot = 0; slot < ITEM_SLOT_COUNT; slot++) {
    const at = ITEM_SLOTS + slot * ITEM_SLOT_SIZE;
    if (bytes[at] === item && (bytes[at + ITEM_SLOT_SIZE - 1] & READIED) !== 0) return true;
  }
  return false;
}

export function pickDrawHalved(light: Light, leader: Uint8Array): boolean {
  return light.word === 0 && !light.foxfire && leader[NIGHT_VISION] === 0 && light.unknown.every((value) => value === 0);
}

function copy(state: DoorState): DoorState {
  return {
    ...state,
    records: state.records.map((record) => record.slice()),
    clock: { ...state.clock },
    light: { ...state.light, unknown: [...state.light.unknown] },
  };
}

function open(state: DoorState, events: DoorEvent[]): DoorStep {
  events.push({ kind: 'routine', routine: state.square.routine, tile: state.square.tile });
  return { state: { ...state, asking: undefined }, events };
}

function ask(state: DoorState, question: DoorQuestion, events: DoorEvent[]): DoorStep {
  const text = question === 'spell' ? DOOR_TEXTS.spell : question === 'pick' ? DOOR_TEXTS.pick : DOOR_TEXTS.force;
  events.push({ kind: 'text', text }, { kind: 'question', question });
  return { state: { ...state, asking: question }, events };
}

function next(state: DoorState, from: DoorQuestion, events: DoorEvent[]): DoorStep {
  const record = state.records[state.active];
  if (from === 'spell' && record[SPELL_POINTS] > 0) return ask(state, 'spell', events);
  if (from !== 'force' && record[PICKLOCK] > 0) return ask(state, 'pick', events);
  return ask(state, 'force', events);
}

export function applyFailure(
  world: DoorWorld,
  clock: Clock,
  light: Light,
  tile: number,
  events: DoorEvent[],
  random: (most: number) => number,
): Light {
  const before = clock.hours * MINUTES_PER_HOUR + clock.minutes;
  addMinutes(clock, FAILURE_MINUTES);
  if (before + FAILURE_MINUTES >= HOURS_PER_DAY * MINUTES_PER_HOUR) events.push({ kind: 'midnight' });
  const dungeon = world.dungeon;
  if (dungeon !== DUNGEON_B && dungeon !== DUNGEON_C) return light;
  const lit = dungeon === DUNGEON_B ? { ...light, word: clock.hours < NIGHT_FROM ? 1 : 0 } : light;
  const drawn = random(FIGHT_DRAW);
  const draw = lit.word === 0 ? drawn >> 1 : drawn;
  if (draw < world.settings[FIGHT_LIMIT_AT]) events.push({ kind: 'routine', routine: FAILURE_FIGHT_ROUTINE, tile });
  return lit;
}

function failure(state: DoorState, events: DoorEvent[], random: (most: number) => number): DoorStep {
  events.push({ kind: 'text', text: DOOR_TEXTS.fails });
  state.light = applyFailure(state.world, state.clock, state.light, state.square.tile, events, random);
  return { state: { ...state, asking: undefined }, events };
}

export function beginOpen(world: DoorWorld, party: DoorParty, column: number, row: number): DoorStep | undefined {
  const square = doorSquare(world, column, row);
  if (!square) return undefined;
  const state: DoorState = {
    world,
    square,
    records: party.records.map((record) => record.slice()),
    active: party.active,
    leader: party.leader,
    clock: { ...party.clock },
    light: { ...party.light, unknown: [...party.light.unknown] },
    dataSlots: party.dataSlots ?? new Uint8Array(ITEM_SLOTS + ITEM_SLOT_COUNT * ITEM_SLOT_SIZE),
    asking: undefined,
  };
  const events: DoorEvent[] = [];
  if (square.kind !== LOCKED_KIND || square.difficulty === 0) return open(state, events);
  events.push({ kind: 'text', text: DOOR_TEXTS.locked });
  return next(state, 'spell', events);
}

export function answerDoor(previous: DoorState, yes: boolean, random: (most: number) => number): DoorStep {
  const question = previous.asking;
  if (!question) throw new Error('The door asks nothing');
  const state = copy(previous);
  const events: DoorEvent[] = [];
  const record = state.records[state.active];
  const difficulty = state.square.difficulty;
  if (question === 'spell') {
    if (!yes) return next(state, 'pick', events);
    record[SPELL_POINTS]--;
    const draw = random(record[CAST_SPELL]) + 1;
    if (draw >= difficulty) return open(state, events);
    events.push({ kind: 'text', text: DOOR_TEXTS.spellFails }, { kind: 'text', text: DOOR_TEXTS.locked });
    return next(state, 'spell', events);
  }
  if (question === 'pick') {
    if (!yes) return next(state, 'force', events);
    if (!readied(record, ITEM_LOCKPICKS)) {
      events.push({ kind: 'text', text: DOOR_TEXTS.noPicks });
      return next(state, 'force', events);
    }
    const skill = record[PICKLOCK];
    const most = pickDrawHalved(state.light, state.records[state.leader]) ? skill >> 1 : skill;
    return most > 0 && random(most) >= difficulty ? open(state, events) : failure(state, events, random);
  }
  if (!yes) return { state: { ...state, asking: undefined }, events };
  const strength = record[STRENGTH] * (readied(state.dataSlots, ITEM_CROWBAR) ? CROWBAR_FACTOR : 1);
  if (strength > 0 && random(strength) >= difficulty) return open(state, events);
  return failure(state, events, random);
}
