import { BLOCKING_TILES } from '../board.ts';
import type { Clock } from '../clock.ts';
import { enterSquare, KIND_RECORD, RECORD_SIZE, squareRoutine, TYPE_TABLE } from '../dungeonSquares.ts';
import { GRID_SIZE } from '../model.ts';
import {
  ahead,
  answerDoor,
  beginOpen,
  doorSquare,
  pickDrawHalved,
  type DoorEvent,
  type DoorState,
  type DoorStep,
  type DoorWorld,
  type Light,
} from './doors.ts';
import { campKey, chooserSupported, openCamp, type CampDialog, type CampStep, type CampView } from './camp.ts';
import { pressSheet, startSheet, type SheetContext, type SheetData, type SheetDialog, type SheetInn } from './sheet.ts';
import { answerTrap, beginSearch, FIRST_PLAIN_KIND, NO_TRAP_KIND, type SearchStep, type SearchSubject } from './search.ts';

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
export const NAME_BYTES = 20;
const NO_ACTIVE = 255;
export const INDEPENDENT = 1;
export const ACTIVE_STATUS = 0;
export const MOVEMENT_TEXTS = { water: ' swallows some water' } as const;
export const ALTER_TEXTS = {
  header: ['Current party members :', 'Id Name                 Status'],
  marker: ')',
  statuses: ['Active', 'Independent', 'Following'],
  who: "Alter who's status (a - h), Party       or eXit.",
  statusOne: ['Active,', 'Independent or Following?'],
  statusParty: 'Independent or Following?',
  active: 'Who will be active (a - h)?',
  visibility: ['Visibility:', 'good'],
  poor: 'poor',
  order: ['Type order (<,>,', '? for help)'],
} as const;

const TILE_MASK = 0x3f;
const FACINGS = 8;
const TURN = 2;
const BEFORE_TABLE = -2;
const STAY: readonly [number, number] = [0, 0];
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
const KEY_SEARCH = 0x65;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const KEY_CHECK = 0x63;
const KEY_FIGHT = 0x66;
const KEY_OPEN = 0x6f;
const KEY_SPELL = 0x73;
const KEY_TALK = 0x74;
const KEYS_HELP = [0x3f, 0x2f];
const KEY_RETURN = 0x0d;
const KEY_ESCAPE = 0x1b;
const KEY_CAMP = 0x6d;
const SPELL_POINTS_BYTE = 0x20;
const NIGHT_VISION_BYTE = 0x30;
const CAST_SPELL_BYTE = 0x4c;
const PICKLOCK_BYTE = 0x43;
const STRENGTH_BYTE = 0x15;
const SEARCH_BYTE = 0x41;
const SPELL_DRAW = 99;
const KEY_FOXFIRE = 0x66;
const KEY_NIGHT_VISION = 0x6e;
const OPENABLE_KINDS: readonly number[] = [2, 4, 6, 7];
const SPECIAL_TILE_FROM = 0x3b;
const TALK_KIND = 10;
const FIGHT_ROUTINE = 1;
const FIGHT_ARGUMENT = 1;
const HELP_PAGE = 3;
export const HELP_LINES: readonly (readonly [string, string])[] = [
  ['<', '<,> change facing'],
  ['#', '# move in direction'],
  ['a', 'A alter active status of characters'],
  ['c', 'C check a character'],
  ['e', 'E examine space in front of you'],
  ['f', 'F start a fight with person in front'],
  ['m', 'M make camp'],
  ['n', 'N make next character active'],
  ['o', 'O open thing you are facing'],
  ['s', 'S cast either Foxfire or Night Vision'],
  ['t', 'T talk to the person in front of you'],
  ['w', 'W have Active Character wait for Party'],
];
export const COMMAND_TEXTS = {
  helpFooter: 'Press Esc for the main menu,a command   letter to order or <cr> for more help.',
  checkWho: 'Select which character (a-h) or eXit',
  spells: 'Foxfire, Night Vision or eXit',
  spellFails: 'The spell fails.',
  noResponse: 'There is no response.',
} as const;
const KEY_ALTER = 0x61;
const KEY_ACTIVE = 0x61;
const KEY_INDEPENDENT = 0x69;
const KEY_FOLLOWING = 0x66;
const KEY_PARTY = 0x70;
const KEY_EXIT = 0x78;
const KEY_FIRST = 0x61;
const LETTERS = 8;
const KEY_WAIT = 0x77;
const LOWER = 0x20;
const INN_BYTES = 144;
const EMPTY_ITEM = 0xff;

export type MovementWorld = DoorWorld;

export type AlterDialog =
  | { step: 'who' }
  | { step: 'status'; who: number | 'party' }
  | { step: 'active' }
  | { step: 'trap'; routine: number; tile: number }
  | { step: 'door'; door: DoorState }
  | { step: 'check' }
  | SheetDialog
  | CampDialog
  | { step: 'spell' };

export interface MovementState {
  world: MovementWorld;
  records: Uint8Array[];
  active: number;
  trail: Uint8Array;
  light?: Light | undefined;
  clock?: Clock | undefined;
  help?: number | undefined;
  dialog?: AlterDialog | undefined;
  passageLead?: number | undefined;
  sheet?: SheetData | undefined;
  inn?: SheetInn | undefined;
  camp?: 'hook' | 'menu' | undefined;
  poison?: readonly number[] | undefined;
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
  | { kind: 'midnight' }
  | { kind: 'camp' }
  | { kind: 'handover'; screen: 'sheet' | 'spell' | 'talk' | 'camp'; character: number }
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
    light: state.light ? { ...state.light, unknown: [...state.light.unknown] } : undefined,
    clock: state.clock ? { ...state.clock } : undefined,
    inn: state.inn ? { items: state.inn.items.slice(), count: state.inn.count } : undefined,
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
  const passable = (direction: number): boolean => {
    if (direction === BEFORE_TABLE) return (state.passageLead ?? 0) !== 0;
    return direction >= 0 && open(state, follower[COLUMN_BYTE] + STEPS[direction][0], follower[ROW_BYTE] + STEPS[direction][1]);
  };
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
  const [dx, dy] = STEPS[direction] ?? STAY;
  const x = mover[COLUMN_BYTE] + dx;
  const y = mover[ROW_BYTE] + dy;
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
      events.push(
        { kind: 'water', character: index, damage },
        { kind: 'text', text: nameOf(mover) },
        { kind: 'text', text: MOVEMENT_TEXTS.water },
      );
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
  if (events.some((event) => event.kind === 'routine' || event.kind === 'water')) events.push(...order(state));
  else events.push({ kind: 'text', text: ALTER_TEXTS.order[1] });
  return { state, events };
}

function nameOf(record: Uint8Array): string {
  let name = '';
  for (const byte of record.subarray(0, NAME_BYTES)) if (byte >= 0x20 && byte < 0x7f) name += String.fromCharCode(byte);
  return name.trim();
}

function roster(state: MovementState, letters = false, excluded?: number): MovementEvent[] {
  const events: MovementEvent[] = ALTER_TEXTS.header.map((text) => ({ kind: 'text', text }));
  for (const k of present(state.records)) {
    if (k === excluded) continue;
    const record = state.records[k];
    if (letters) events.push({ kind: 'text', text: String.fromCharCode(KEY_FIRST + k) });
    events.push(
      { kind: 'text', text: ALTER_TEXTS.marker },
      { kind: 'text', text: nameOf(record) },
      { kind: 'text', text: ALTER_TEXTS.statuses[record[STATUS_BYTE]] ?? '' },
    );
  }
  return events;
}

export function order(state: MovementState): MovementEvent[] {
  const dark = state.light ? pickDrawHalved(state.light, state.records[state.active]) : false;
  return [
    { kind: 'text', text: nameOf(state.records[state.active]) },
    { kind: 'text', text: ALTER_TEXTS.visibility[0] },
    { kind: 'text', text: dark ? ALTER_TEXTS.poor : ALTER_TEXTS.visibility[1] },
    ...ALTER_TEXTS.order.map((text): MovementEvent => ({ kind: 'text', text })),
  ];
}

function member(state: MovementState, key: number): number | undefined {
  const k = (key | LOWER) - KEY_FIRST;
  if (k < 0 || k >= LETTERS || k >= state.records.length || state.records[k][IN_USE_BYTE] === 0) return undefined;
  return k;
}

function alter(previous: MovementState, key: number): MovementStep {
  const dialog = previous.dialog;
  if (!dialog) {
    const opened = copy(previous);
    opened.dialog = { step: 'who' };
    return { state: opened, events: [...roster(opened), { kind: 'text', text: ALTER_TEXTS.who }] };
  }
  const state = copy(previous);
  const done = (events: MovementEvent[]): MovementStep => {
    state.dialog = undefined;
    return { state, events: [...events, ...order(state)] };
  };
  const ask = (next: AlterDialog, texts: string[]): MovementStep => {
    state.dialog = next;
    return { state, events: texts.map((text): MovementEvent => ({ kind: 'text', text })) };
  };
  const stay = (): MovementStep => ({ state: previous, events: [] });
  const letter = key | LOWER;
  if (dialog.step === 'who') {
    if (letter === KEY_EXIT) return done([]);
    if (letter === KEY_PARTY) return ask({ step: 'status', who: 'party' }, [ALTER_TEXTS.statusParty]);
    const who = member(previous, key);
    return who === undefined ? stay() : ask({ step: 'status', who }, [...ALTER_TEXTS.statusOne]);
  }
  if (dialog.step === 'status') {
    const status = letter === KEY_INDEPENDENT ? INDEPENDENT : letter === KEY_FOLLOWING ? FOLLOWING : undefined;
    if (dialog.who === 'party') {
      if (status === undefined) return stay();
      for (const k of present(state.records)) state.records[k][STATUS_BYTE] = status;
      state.trail.fill(TRAIL_UNSET);
      state.dialog = { step: 'active' };
      return { state, events: [...roster(state), { kind: 'text', text: ALTER_TEXTS.active }] };
    }
    const who = dialog.who;
    if (letter === KEY_ACTIVE) {
      if (who !== state.active) {
        state.records[state.active][STATUS_BYTE] = state.records[who][STATUS_BYTE];
        state.records[who][STATUS_BYTE] = ACTIVE_STATUS;
        state.active = who;
      }
      state.trail.fill(TRAIL_UNSET);
      return done([]);
    }
    if (status === undefined) return stay();
    state.records[who][STATUS_BYTE] = status;
    if (who !== state.active) return done([]);
    state.trail.fill(TRAIL_UNSET);
    state.dialog = { step: 'active' };
    return { state, events: [...roster(state), { kind: 'text', text: ALTER_TEXTS.active }] };
  }
  const who = member(previous, key);
  if (who === undefined) {
    if (letter !== KEY_EXIT) return stay();
    state.active = NO_ACTIVE;
    return { state, events: [{ kind: 'text', text: ALTER_TEXTS.active }] };
  }
  state.records[who][STATUS_BYTE] = ACTIVE_STATUS;
  state.active = who;
  state.trail.fill(TRAIL_UNSET);
  return done([]);
}

const ZERO_CLOCK: Clock = { minutes: 0, hours: 0, day: 0, epoch: 0 };

function subjectOf(state: MovementState): SearchSubject {
  state.clock ??= { ...ZERO_CLOCK };
  return { world: state.world, records: state.records, active: state.active, light: state.light, clock: state.clock };
}

function searched(state: MovementState, subject: SearchSubject, result: SearchStep): MovementStep {
  state.light = subject.light;
  const character = state.active;
  const events: MovementEvent[] = result.events.map((event: DoorEvent): MovementEvent => {
    if (event.kind === 'routine') return { kind: 'routine', routine: event.routine, tile: event.tile, character };
    if (event.kind === 'text') return { kind: 'text', text: event.text };
    return { kind: 'midnight' };
  });
  if (result.asking) {
    state.dialog = { step: 'trap', routine: result.asking.routine, tile: result.asking.tile };
    return { state, events };
  }
  state.dialog = undefined;
  return { state, events: [...events, ...order(state)] };
}

function searchAhead(previous: MovementState, random: (most: number) => number): MovementStep {
  const state = copy(previous);
  const subject = subjectOf(state);
  const record = state.records[state.active];
  const [x, y] = ahead(record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE]);
  const kind = kindAhead(state, x, y);
  if (kind !== NO_TRAP_KIND && kind < FIRST_PLAIN_KIND && record[SEARCH_BYTE] !== 0) state.passageLead = NO_DIRECTION;
  return searched(state, subject, beginSearch(subject, record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE], random));
}

function trap(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  const dialog = previous.dialog;
  const letter = key | LOWER;
  if (dialog?.step !== 'trap' || (letter !== KEY_YES && letter !== KEY_NO)) return { state: previous, events: [] };
  const state = copy(previous);
  const subject = subjectOf(state);
  return searched(state, subject, answerTrap(subject, dialog, letter === KEY_YES, random));
}

function available(state: MovementState, letter: string): boolean {
  const record = state.records[state.active];
  const [x, y] = ahead(record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE]);
  const inside = x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE;
  if (letter === '#') return STEPS.some(([dx, dy]) => open(state, record[COLUMN_BYTE] + dx, record[ROW_BYTE] + dy));
  if (letter === 's') return record[SPELL_POINTS_BYTE] !== 0;
  if (letter === 'e') return inside;
  if (letter === 'o') return inside && OPENABLE_KINDS.includes(kindAhead(state, x, y));
  if (letter === 'f' || letter === 't') return inside && (state.world.tiles[y * GRID_SIZE + x] & TILE_MASK) >= SPECIAL_TILE_FROM;
  return true;
}

function helpPage(state: MovementState, from: number): MovementEvent[] {
  const lines: string[] = [];
  let index = from;
  while (lines.length < HELP_PAGE) {
    if (available(state, HELP_LINES[index][0])) lines.push(HELP_LINES[index][1]);
    index = (index + 1) % HELP_LINES.length;
  }
  state.help = index;
  return [...lines, COMMAND_TEXTS.helpFooter].map((text): MovementEvent => ({ kind: 'text', text }));
}

function help(previous: MovementState, key: number): MovementStep {
  if (key === KEY_RETURN && previous.help === undefined) return { state: previous, events: [] };
  const state = copy(previous);
  return { state, events: helpPage(state, key === KEY_RETURN ? (previous.help ?? 0) : 0) };
}

function sheetContext(state: MovementState, data: SheetData): SheetContext {
  const light = state.light ?? { word: 1, foxfire: false, unknown: [] };
  const torches = [...light.unknown];
  while (torches.length < state.records.length) torches.push(0);
  state.inn ??= { items: new Uint8Array(INN_BYTES).fill(EMPTY_ITEM), count: 0 };
  return {
    data,
    records: state.records,
    torches,
    inn: state.inn,
    roster: (excluded) => roster(state, true, excluded).flatMap((event) => (event.kind === 'text' ? [event.text] : [])),
    member: (key) => member(state, key),
  };
}

function sheetStep(previous: MovementState, dialog: SheetDialog, key: number, random: (most: number) => number): MovementStep {
  const state = copy(previous);
  const context = sheetContext(state, previous.sheet!);
  const step = pressSheet(context, dialog, key, random);
  const base = state.light ?? { word: 1, foxfire: false, unknown: [] };
  if (!same(context.torches, base.unknown)) state.light = { ...base, unknown: context.torches };
  const events: MovementEvent[] = step.texts.map((text) => ({ kind: 'text', text }));
  if (step.dialog) state.dialog = step.dialog;
  else {
    state.dialog = { step: 'check' };
    events.push(...roster(state, true), { kind: 'text', text: COMMAND_TEXTS.checkWho });
  }
  return { state, events };
}

function same(a: readonly number[], b: readonly number[]): boolean {
  return a.length === b.length && a.every((value, k) => value === b[k]);
}

function check(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  const dialog = previous.dialog;
  if (!dialog) {
    const state = copy(previous);
    state.dialog = { step: 'check' };
    return { state, events: [...roster(state, previous.sheet !== undefined), { kind: 'text', text: COMMAND_TEXTS.checkWho }] };
  }
  if (dialog.step === 'sheet') {
    if (previous.sheet && dialog.screen) return sheetStep(previous, dialog, key, random);
    return { state: previous, events: [{ kind: 'handover', screen: 'sheet', character: dialog.character }] };
  }
  if ((key | LOWER) === KEY_EXIT) {
    const state = copy(previous);
    state.dialog = undefined;
    return { state, events: order(state) };
  }
  const who = member(previous, key);
  if (who === undefined) return { state: previous, events: [] };
  const state = copy(previous);
  if (previous.sheet) {
    const opened = startSheet(sheetContext(state, previous.sheet), who);
    state.dialog = opened.dialog;
    return { state, events: opened.texts.map((text): MovementEvent => ({ kind: 'text', text })) };
  }
  state.dialog = { step: 'sheet', character: who };
  return { state, events: [{ kind: 'handover', screen: 'sheet', character: who }] };
}

function kindAhead(state: MovementState, x: number, y: number): number {
  const { world } = state;
  const routine = world.settings[TYPE_TABLE + world.extras.layers[0][y * GRID_SIZE + x]];
  return signedByte(world.extras.records[KIND_RECORD * RECORD_SIZE + routine]);
}

function signedByte(value: number): number {
  return (value << 24) >> 24;
}

function beginDoor(state: MovementState, x: number, y: number): DoorStep | undefined {
  const clock = state.clock ?? { ...ZERO_CLOCK };
  const light = state.light ?? { word: 1, foxfire: false, unknown: [] };
  return beginOpen(state.world, { records: state.records, active: state.active, leader: state.active, clock, light }, x, y);
}

function opened(state: MovementState, step: DoorStep): MovementStep {
  const door = step.state;
  state.records = door.records;
  state.clock = door.clock;
  if (state.light) state.light = door.light;
  const character = state.active;
  const events: MovementEvent[] = [];
  for (const event of step.events) {
    if (event.kind === 'text') events.push({ kind: 'text', text: event.text });
    else if (event.kind === 'routine') events.push({ kind: 'routine', routine: event.routine, tile: event.tile, character });
    else if (event.kind === 'midnight') events.push({ kind: 'midnight' });
  }
  if (door.asking) {
    state.dialog = { step: 'door', door };
    return { state, events };
  }
  state.dialog = undefined;
  return { state, events: [...events, ...order(state)] };
}

function answerOpen(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  const dialog = previous.dialog;
  const letter = key | LOWER;
  if (dialog?.step !== 'door' || (letter !== KEY_YES && letter !== KEY_NO)) return { state: previous, events: [] };
  const state = copy(previous);
  const skilled = dialog.door.asking === 'spell' ? CAST_SPELL_BYTE : dialog.door.asking === 'pick' ? PICKLOCK_BYTE : STRENGTH_BYTE;
  if (letter === KEY_YES && skilled !== undefined && dialog.door.records[dialog.door.active][skilled] !== 0)
    state.passageLead = NO_DIRECTION;
  return opened(state, answerDoor(dialog.door, letter === KEY_YES, random));
}

function command(previous: MovementState, letter: number, random: (most: number) => number): MovementStep {
  const record = previous.records[previous.active];
  const [x, y] = ahead(record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE]);
  const ignored: MovementStep = { state: previous, events: [{ kind: 'ignored' }] };
  if (!available(previous, String.fromCharCode(letter))) return ignored;
  if (letter === KEY_SEARCH) return searchAhead(previous, random);
  if (letter === KEY_OPEN) {
    if (!doorSquare(previous.world, x, y)) return ignored;
    const state = copy(previous);
    const step = beginDoor(state, x, y);
    return step ? opened(state, step) : ignored;
  }
  if (letter === KEY_SPELL) {
    const state = copy(previous);
    state.dialog = { step: 'spell' };
    return { state, events: [{ kind: 'text', text: COMMAND_TEXTS.spells }] };
  }
  if (letter === KEY_TALK) {
    const cell = y * GRID_SIZE + x;
    const type = previous.world.extras.layers[0][cell];
    const routine = previous.world.settings[TYPE_TABLE + type];
    const talking = kindAhead(previous, x, y) === TALK_KIND;
    const events: MovementEvent[] = talking
      ? [{ kind: 'routine', routine, tile: type, character: previous.active }]
      : [{ kind: 'text', text: COMMAND_TEXTS.noResponse }];
    return { state: previous, events: [...events, ...order(previous)] };
  }
  const events: MovementEvent[] = [{ kind: 'routine', routine: FIGHT_ROUTINE, tile: FIGHT_ARGUMENT, character: previous.active }];
  return { state: previous, events: [...events, ...order(previous)] };
}

function spell(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  const letter = key | LOWER;
  if (letter === KEY_EXIT) {
    const state = copy(previous);
    state.dialog = undefined;
    return { state, events: order(state) };
  }
  if (letter !== KEY_FOXFIRE && letter !== KEY_NIGHT_VISION) return { state: previous, events: [] };
  const state = copy(previous);
  state.dialog = undefined;
  const record = state.records[state.active];
  record[SPELL_POINTS_BYTE]--;
  const events: MovementEvent[] = [];
  if (record[CAST_SPELL_BYTE] !== 0) state.passageLead = NO_DIRECTION;
  if (random(SPELL_DRAW) <= record[CAST_SPELL_BYTE]) {
    if (letter === KEY_FOXFIRE) state.light = { ...(state.light ?? { word: 1, foxfire: false, unknown: [] }), foxfire: true };
    else record[NIGHT_VISION_BYTE] = 1;
  } else {
    events.push({ kind: 'text', text: COMMAND_TEXTS.spellFails });
  }
  return { state, events: [...events, ...order(state)] };
}

function textEvents(texts: readonly string[]): MovementEvent[] {
  return texts.map((text): MovementEvent => ({ kind: 'text', text }));
}

function handedOver(previous: MovementState): MovementStep {
  return { state: previous, events: [{ kind: 'handover', screen: 'camp', character: previous.active }] };
}

function campView(state: MovementState): CampView {
  return { records: state.records, poison: state.poison, hours: (state.clock ?? ZERO_CLOCK).hours };
}

function chooser(state: MovementState, before: MovementEvent[]): MovementStep {
  if (!chooserSupported(state.records)) return { state, events: [{ kind: 'handover', screen: 'camp', character: state.active }] };
  for (const record of state.records) if (record[STATUS_BYTE] === ACTIVE_STATUS) record[STATUS_BYTE] = FOLLOWING;
  state.dialog = { step: 'active' };
  return { state, events: [...before, ...roster(state), { kind: 'text', text: ALTER_TEXTS.active }] };
}

function makeCamp(previous: MovementState): MovementStep {
  const state = copy(previous);
  state.trail.fill(TRAIL_UNSET);
  if (previous.camp === 'hook') return chooser(state, [{ kind: 'camp' }]);
  const step = openCamp(campView(state), ALTER_TEXTS.header);
  return campStepped(previous, state, step);
}

function campStepped(previous: MovementState, state: MovementState, step: CampStep): MovementStep {
  if (step.kind === 'handover') return handedOver(previous);
  if (step.kind === 'leave') return chooser(state, []);
  state.dialog = step.dialog;
  return { state, events: textEvents(step.texts) };
}

function campPress(previous: MovementState, key: number): MovementStep {
  const dialog = previous.dialog;
  if (dialog?.step !== 'camp' && dialog?.step !== 'leave') return { state: previous, events: [] };
  const state = copy(previous);
  return campStepped(previous, state, campKey(campView(state), dialog, key, ALTER_TEXTS.header));
}

function escapeHelp(previous: MovementState): MovementStep {
  const state = copy(previous);
  state.help = undefined;
  return { state, events: order(state) };
}

function pressKey(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  if (previous.dialog?.step === 'trap') return trap(previous, key, random);
  if (previous.dialog?.step === 'door') return answerOpen(previous, key, random);
  if (previous.dialog?.step === 'spell') return spell(previous, key, random);
  if (previous.dialog?.step === 'check' || previous.dialog?.step === 'sheet') return check(previous, key, random);
  if (previous.dialog?.step === 'camp' || previous.dialog?.step === 'leave') return campPress(previous, key);
  if (previous.dialog) return alter(previous, key);
  if (key === KEY_ESCAPE && previous.help !== undefined) return escapeHelp(previous);
  if ((key | LOWER) === KEY_CAMP && previous.camp !== undefined) return makeCamp(previous);
  if (KEYS_HELP.includes(key) || key === KEY_RETURN) return help(previous, key);
  if ((key | LOWER) === KEY_CHECK) return check(previous, key, random);
  if ((key | LOWER) === KEY_ALTER) return alter(previous, key);
  if (KEYS_LEFT.includes(key) || KEYS_RIGHT.includes(key)) {
    const state = copy(previous);
    const record = state.records[state.active];
    const turn = KEYS_RIGHT.includes(key) ? TURN : FACINGS - TURN;
    record[FACING_BYTE] = (record[FACING_BYTE] + turn) % FACINGS;
    return {
      state,
      events: [
        { kind: 'turned', facing: record[FACING_BYTE] },
        { kind: 'text', text: ALTER_TEXTS.order[1] },
      ],
    };
  }
  const direction = keyDirection(key);
  if (direction !== undefined) {
    if (direction === NO_DIRECTION) return { state: previous, events: [{ kind: 'ignored' }] };
    return walk(previous, direction, random);
  }
  const letter = key | LOWER;
  if (letter === KEY_SEARCH || letter === KEY_OPEN || letter === KEY_SPELL || letter === KEY_TALK || letter === KEY_FIGHT)
    return command(previous, letter, random);
  if (letter === KEY_WAIT) {
    const state = copy(previous);
    const events: MovementEvent[] = [{ kind: 'waited' }];
    stepFollowers(state, state.active, random, events);
    events.push(...order(state));
    return { state, events };
  }
  if (letter === KEY_NEXT) {
    const members = present(previous.records);
    if (members.length === 0) return { state: previous, events: [{ kind: 'ignored' }] };
    const after = members.find((member) => member > previous.active) ?? members[0];
    if (after === previous.active) return { state: previous, events: [{ kind: 'next', active: after }, ...order(previous)] };
    const state = copy(previous);
    state.records[previous.active][STATUS_BYTE] = state.records[after][STATUS_BYTE];
    state.records[after][STATUS_BYTE] = 0;
    state.trail.fill(TRAIL_UNSET);
    state.active = after;
    return { state, events: [{ kind: 'next', active: after }, ...order(state)] };
  }
  return { state: previous, events: [{ kind: 'ignored' }] };
}

export function press(previous: MovementState, key: number, random: (most: number) => number): MovementStep {
  const step = pressKey(previous, key, random);
  const helping = KEYS_HELP.includes(key) || key === KEY_RETURN;
  const idle = step.events.every((event) => event.kind === 'ignored' || event.kind === 'refused');
  if (helping || idle || step.state.help === undefined) return step;
  return { ...step, state: { ...step.state, help: undefined } };
}
