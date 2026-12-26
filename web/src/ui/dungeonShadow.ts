import type { DungeonLoop, LoopSnapshot } from '../game/dungeonLoop.ts';
import { GRID_SIZE, type DungeonExtras } from '../game/model.ts';
import {
  COLUMN_BYTE,
  FACING_BYTE,
  IN_USE_BYTE,
  LIFE_BYTE,
  ROW_BYTE,
  STATUS_BYTE,
  keyDirection,
  press,
  type AlterDialog,
  type MovementEvent,
  type MovementState,
} from '../game/dungeon/movement.ts';

const SEGMENT = 0x2225;
const ACTIVE_AT = 0x6deb;
const CLOCK_AT = 0x6de2;
const TRAIL_POINTER = 0x8bc8;
const LIGHT_WORD_AT = 0x8bcc;
const FOXFIRE_AT = 0x8bca;
const LIGHT_BYTES_AT = 0x8c54;
const LIGHT_BYTES = 8;
const OCCUPIED = 0x80;
const AREA_BYTES = 160;
const CHANGING = 0x80;
const ORDER_END = '? for help)';
const ESCAPE = 27;
const SHOWN = 20;
const FAILURES = 3;
const TURN_KEYS = new Set([0x3c, 0x2c, 0x3e, 0x2e]);
const COMMAND_KEYS = new Set(['w', 'n', 'a']);
const STOPS = new Set(['battle', 'camp', 'leave', 'ending', 'save', 'question']);

export interface Frame {
  active: number;
  clock: number[];
  tiles: Uint8Array;
  settings: Uint8Array;
  records: Uint8Array[];
  trail: Uint8Array;
  light: { word: number; foxfire: boolean; unknown: number[] };
}

export interface Draw {
  most: number;
  value: number;
}

export interface Difference {
  key: number;
  what: string;
  engine: string;
  program: string;
}

export function frameOf(loop: DungeonLoop, party: number): Frame {
  const cpu = loop.machine.cpu;
  const at = cpu.read16(SEGMENT, TRAIL_POINTER);
  const map = loop.machine.map();
  const tiles = new Uint8Array(map.length);
  map.forEach((value, cell) => {
    tiles[cell] = value & ~OCCUPIED;
  });
  return {
    active: cpu.read8(SEGMENT, ACTIVE_AT),
    clock: [0, 1, 2, 3].map((k) => cpu.read8(SEGMENT, CLOCK_AT + k)),
    tiles,
    settings: loop.settings().slice(),
    records: Array.from({ length: party }, (_, k) => loop.machine.record(k).slice()),
    trail: Uint8Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, k) => cpu.read8(SEGMENT, at + k)),
    light: {
      word: cpu.read16(SEGMENT, LIGHT_WORD_AT),
      foxfire: cpu.read16(SEGMENT, FOXFIRE_AT) !== 0,
      unknown: Array.from({ length: LIGHT_BYTES }, (_, k) => cpu.read8(SEGMENT, LIGHT_BYTES_AT + k)),
    },
  };
}

export function stateOf(frame: Frame, dungeon: number, extras: DungeonExtras, dialog: AlterDialog | undefined): MovementState {
  return {
    world: { dungeon, tiles: frame.tiles.slice(), extras, settings: frame.settings.slice() },
    records: frame.records.map((record) => record.slice()),
    active: frame.active,
    trail: frame.trail.slice(),
    light: { word: frame.light.word, foxfire: frame.light.foxfire, unknown: [...frame.light.unknown] },
    dialog,
  };
}

export function covers(key: number, atOrder: boolean, dialog: AlterDialog | undefined): boolean {
  if (dialog) return key !== ESCAPE;
  if (!atOrder) return false;
  return keyDirection(key) !== undefined || TURN_KEYS.has(key) || COMMAND_KEYS.has(String.fromCharCode(key).toLowerCase());
}

export function replay(draws: readonly Draw[]): { random: (most: number) => number; asked: number[] } {
  const asked: number[] = [];
  let next = 0;
  return {
    asked,
    random: (most) => {
      asked.push(most);
      return (draws[next++]?.value ?? 0) % (most + 1);
    },
  };
}

export function tidy(texts: readonly string[]): string[] {
  return texts
    .map((text) =>
      [...text]
        .filter((c) => c.charCodeAt(0) > 2)
        .join('')
        .replace(/\s+/g, ' ')
        .trim(),
    )
    .filter((text) => text !== '');
}

export function programTexts(snapshot: LoopSnapshot): string[] {
  return tidy(snapshot.events.flatMap((event) => (event.kind === 'text' ? [event.text] : [])));
}

export function engineTexts(events: readonly MovementEvent[]): string[] {
  return tidy(events.flatMap((event) => (event.kind === 'text' ? [event.text] : [])));
}

function list(values: ArrayLike<number>): string {
  return Array.from(values).join(',');
}

function differ(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return true;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return true;
  return false;
}

function fields(record: Uint8Array): number[] {
  return [record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE], record[LIFE_BYTE], record[STATUS_BYTE], record[IN_USE_BYTE]];
}

export function compare(key: number, engine: MovementState, before: Frame, after: Frame): Difference[] {
  const found: Difference[] = [];
  const add = (what: string, mine: string, theirs: string) => found.push({ key, what, engine: mine, program: theirs });
  if (engine.active !== after.active) add('active character', String(engine.active), String(after.active));
  engine.records.forEach((record, k) => {
    const mine = fields(record);
    const theirs = fields(after.records[k]);
    if (differ(mine, theirs)) add(`character ${k + 1} (column, row, facing, life, status, in use)`, list(mine), list(theirs));
  });
  const tile = engine.world.tiles.findIndex((value, cell) => value !== after.tiles[cell]);
  if (tile >= 0)
    add(
      `map flags at column ${tile % GRID_SIZE}, row ${Math.floor(tile / GRID_SIZE)}`,
      String(engine.world.tiles[tile]),
      String(after.tiles[tile]),
    );
  const area = after.settings.slice(0, AREA_BYTES);
  const byte = area.findIndex((value, k) => value !== engine.world.settings[k]);
  if (byte >= 0) add(`area byte ${byte}`, String(engine.world.settings[byte]), String(area[byte]));
  const step = after.trail.findIndex((value, k) => value !== engine.trail[k]);
  if (step >= 0) add(`follower buffer at ${step}`, String(engine.trail[step]), String(after.trail[step]));
  if (differ(before.clock, after.clock)) add('clock changed', list(before.clock), list(after.clock));
  return found;
}

export function keyName(key: number): string {
  return key > 32 && key < 127 ? String.fromCharCode(key) : `#${key}`;
}

export function describe(difference: Difference): string {
  return `${keyName(difference.key)}: ${difference.what}: engine ${difference.engine}, program ${difference.program}`;
}

export interface ShadowSetup {
  capture: () => Frame;
  extras: (dungeon: number) => DungeonExtras | undefined;
  dungeon: number;
}

export class Shadow {
  enabled = true;
  compared = 0;
  differences = 0;
  skipped = 0;
  errors = 0;
  found: Difference[] = [];
  private drawn: Draw[] = [];
  private dialog: AlterDialog | undefined;
  private atOrder = false;
  private before: Frame | undefined;
  private key = 0;
  private covered = false;
  private primed = false;
  private dungeon: number;
  private readonly setup: ShadowSetup;

  constructor(setup: ShadowSetup) {
    this.setup = setup;
    this.dungeon = setup.dungeon;
    this.dialog = { step: 'active' };
  }

  resume(): void {
    this.dialog = undefined;
    this.atOrder = false;
    this.before = undefined;
  }

  record(most: number, value: number): void {
    this.drawn.push({ most, value });
  }

  begin(key: number): void {
    if (!this.enabled) return;
    this.drawn = [];
    this.key = key;
    try {
      this.before = this.setup.capture();
      this.covered = this.primed && covers(key, this.atOrder, this.dialog) && this.setup.extras(this.dungeon) !== undefined;
    } catch (error) {
      this.fail(error);
    }
  }

  finish(snapshot: LoopSnapshot): void {
    if (!this.enabled || !this.before) return;
    const before = this.before;
    this.before = undefined;
    this.primed = true;
    try {
      const shown = programTexts(snapshot);
      const changing = (snapshot.selector & CHANGING) !== 0;
      const switched = changing || (snapshot.dungeon !== undefined && snapshot.dungeon !== this.dungeon);
      const stopped = snapshot.events.some((event) => STOPS.has(event.kind));
      const extras = this.setup.extras(this.dungeon);
      let next: AlterDialog | undefined;
      let done = false;
      if (this.covered && !switched && !stopped && extras) {
        const after = this.setup.capture();
        const replayed = replay(this.drawn);
        const step = press(stateOf(before, this.dungeon, extras, this.dialog), this.key, replayed.random);
        if (!step.events.some((event) => event.kind === 'routine')) {
          const found = compare(this.key, step.state, before, after).concat(
            this.sameTexts(step.events, shown),
            this.sameDraws(replayed.asked),
          );
          this.compared++;
          this.differences += found.length;
          for (const difference of found) if (this.found.length < SHOWN) this.found.push(difference);
          next = step.state.dialog;
          done = true;
        }
      }
      if (!done) this.skipped++;
      this.dialog = done ? next : undefined;
      if (shown.length > 0) this.atOrder = shown[shown.length - 1].endsWith(ORDER_END);
      if (!changing && snapshot.dungeon !== undefined) this.dungeon = snapshot.dungeon;
    } catch (error) {
      this.fail(error);
    }
  }

  summary(): string {
    const note = this.enabled ? '' : ' (stopped after errors)';
    return `Engine check: ${this.compared} keys compared, ${this.differences} differences${note}`;
  }

  lines(): string[] {
    return this.found.map(describe);
  }

  private sameTexts(events: readonly MovementEvent[], shown: readonly string[]): Difference[] {
    const mine = engineTexts(events);
    return JSON.stringify(mine) === JSON.stringify(shown)
      ? []
      : [{ key: this.key, what: 'texts', engine: JSON.stringify(mine), program: JSON.stringify(shown) }];
  }

  private sameDraws(asked: readonly number[]): Difference[] {
    const theirs = this.drawn.map((draw) => draw.most);
    return differ(asked, theirs)
      ? [{ key: this.key, what: 'random draws (largest value asked)', engine: list(asked), program: list(theirs) }]
      : [];
  }

  private fail(error: unknown): void {
    this.errors++;
    this.differences++;
    this.dialog = undefined;
    this.atOrder = false;
    if (this.found.length < SHOWN)
      this.found.push({ key: this.key, what: 'shadow error', engine: '', program: error instanceof Error ? error.message : String(error) });
    if (this.errors >= FAILURES) this.enabled = false;
  }
}
