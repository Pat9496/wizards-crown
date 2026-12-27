import { dungeonLetter } from '../game/dungeonChanges.ts';
import type { DungeonLoop, LoopSnapshot } from '../game/dungeonLoop.ts';
import type { Event } from '../game/dungeonMachine.ts';
import { ROUTINE_COUNTS } from '../game/dungeon/routines/extract.ts';
import type { LiveRoutines } from '../game/dungeon/routines/live.ts';
import { Runner, ScriptError } from '../game/dungeon/routines/runner.ts';
import { usesStack, type Script } from '../game/dungeon/routines/script.ts';
import { GRID_SIZE, type DungeonExtras } from '../game/model.ts';
import {
  COLUMN_BYTE,
  FACING_BYTE,
  IN_USE_BYTE,
  LIFE_BYTE,
  ROW_BYTE,
  STATUS_BYTE,
  keyDirection,
  order,
  press,
  type AlterDialog,
  type MovementEvent,
  type MovementState,
  type MovementStep,
} from '../game/dungeon/movement.ts';

const SEGMENT = 0x2225;
const ACTIVE_AT = 0x6deb;
const CLOCK_AT = 0x6de2;
const TRAIL_POINTER = 0x8bc8;
const LIGHT_WORD_AT = 0x8bcc;
const FOXFIRE_AT = 0x8bca;
const LIGHT_BYTES_AT = 0x8c54;
const LIGHT_BYTES = 8;
const LEAD_AT = 0x8b36;
const OCCUPIED = 0x80;
const AREA_BYTES = 160;
const CHANGING = 0x80;
const ORDER_END = '? for help)';
const ESCAPE = 27;
const RETURN = 13;
const HELP_END = 'for more help.';
const HELP_KEYS = new Set([0x3f, 0x2f]);
const OTHER_RECORD_BYTES = [0x20, 0x30];
const SHOWN = 20;
const SEGMENT_BYTES = 0x10000;
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const STACK_FLOOR = 0xe800;
const KEY_YES = 0x79;
const CASE_BIT = 0x20;
const FAILURES = 3;
const TURN_KEYS = new Set([0x3c, 0x2c, 0x3e, 0x2e]);
const COMMAND_KEYS = new Set(['w', 'n', 'a', 'e', 'o', 's', 't', 'f', 'c']);
const STOPS = new Set(['battle', 'camp', 'leave', 'ending', 'save']);
const CAMP_KEY = 0x6d;
const POISON_AT = 0x7c83;
const POISON_STRIDE = 50;
const LIFE_RATE_AT = -1;
const WOUND_RATE_AT = -2;

export interface Frame {
  active: number;
  clock: number[];
  tiles: Uint8Array;
  settings: Uint8Array;
  records: Uint8Array[];
  trail: Uint8Array;
  light: { word: number; foxfire: boolean; unknown: number[] };
  lead: number;
  poison: number[];
  poisonLife: number[];
  poisonWounds: number[];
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
    lead: cpu.read8(SEGMENT, LEAD_AT),
    poison: Array.from({ length: party }, (_, k) => cpu.read8(SEGMENT, POISON_AT + k * POISON_STRIDE)),
    poisonLife: Array.from({ length: party }, (_, k) => cpu.read8(SEGMENT, POISON_AT + LIFE_RATE_AT + k * POISON_STRIDE)),
    poisonWounds: Array.from({ length: party }, (_, k) => cpu.read8(SEGMENT, POISON_AT + WOUND_RATE_AT + k * POISON_STRIDE)),
  };
}

export function stateOf(
  frame: Frame,
  dungeon: number,
  extras: DungeonExtras,
  dialog: AlterDialog | undefined,
  help?: number,
  camp?: 'hook' | 'menu',
  campMenu?: boolean,
): MovementState {
  return {
    world: { dungeon, tiles: frame.tiles.slice(), extras, settings: frame.settings.slice() },
    records: frame.records.map((record) => record.slice()),
    active: frame.active,
    trail: frame.trail.slice(),
    light: { word: frame.light.word, foxfire: frame.light.foxfire, unknown: [...frame.light.unknown] },
    clock: { minutes: frame.clock[0], hours: frame.clock[1], day: frame.clock[2], epoch: frame.clock[3] },
    help,
    dialog,
    passageLead: frame.lead,
    ...(campMenu ? { campMenu } : {}),
    ...(camp ? { camp, poison: [...frame.poison], poisonLife: frame.poisonLife, poisonWounds: frame.poisonWounds } : {}),
  };
}

export function covers(
  key: number,
  atOrder: boolean,
  dialog: AlterDialog | undefined,
  helpKnown = true,
  camp = false,
  helping = false,
  campMenu = false,
): boolean {
  if (dialog)
    return (
      key !== ESCAPE ||
      dialog.step === 'camp' ||
      dialog.step === 'leave' ||
      dialog.step === 'active' ||
      dialog.step === 'campWho' ||
      (campMenu && dialog.step === 'check')
    );
  if (!atOrder) return false;
  if (key === ESCAPE) return helping && helpKnown;
  if (key === RETURN) return helpKnown;
  if (HELP_KEYS.has(key)) return true;
  if (camp && key === CAMP_KEY) return true;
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
  return [
    record[COLUMN_BYTE],
    record[ROW_BYTE],
    record[FACING_BYTE],
    record[LIFE_BYTE],
    record[STATUS_BYTE],
    record[IN_USE_BYTE],
    ...OTHER_RECORD_BYTES.map((byte) => record[byte]),
  ];
}

export function compare(key: number, engine: MovementState, before: Frame, after: Frame): Difference[] {
  const found: Difference[] = [];
  const add = (what: string, mine: string, theirs: string) => found.push({ key, what, engine: mine, program: theirs });
  if (engine.active !== after.active) add('active character', String(engine.active), String(after.active));
  engine.records.forEach((record, k) => {
    const mine = fields(record);
    const theirs = fields(after.records[k]);
    if (differ(mine, theirs))
      add(`character ${k + 1} (column, row, facing, life, status, in use, bytes 0x20 and 0x30)`, list(mine), list(theirs));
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
  const clock = engine.clock ? [engine.clock.minutes, engine.clock.hours, engine.clock.day, engine.clock.epoch] : before.clock;
  if (differ(clock, after.clock)) add('clock', list(clock), list(after.clock));
  if (engine.light && engine.light.word !== after.light.word) add('light', String(engine.light.word), String(after.light.word));
  if (engine.light && engine.light.foxfire !== after.light.foxfire)
    add('foxfire', String(engine.light.foxfire), String(after.light.foxfire));
  if (engine.poison && differ(engine.poison, after.poison)) add('poison rounds', list(engine.poison), list(after.poison));
  if ((engine.passageLead ?? 0) !== after.lead) add('passage lead byte', String(engine.passageLead ?? 0), String(after.lead));
  return found;
}

export function keyName(key: number): string {
  return key > 32 && key < 127 ? String.fromCharCode(key) : `#${key}`;
}

export function describe(difference: Difference): string {
  return `${keyName(difference.key)}: ${difference.what}: engine ${difference.engine}, program ${difference.program}`;
}

export interface RoutineScripts {
  script: Script;
  failures: Record<string, string>;
}

export interface RoutineEntry {
  routines: number[];
  tile: number;
  character: number;
  stack: number;
  before: Uint8Array;
  frameBefore: Frame;
  events: number;
  keys: number;
  drawn: number;
  after?: Uint8Array;
  frameAfter?: Frame;
  happened?: Event[];
  keysAfter?: number;
}

export class RoutineWatch {
  entries: RoutineEntry[] = [];
  broken = false;
  drawn: () => number = () => 0;
  private addresses: number[] = [];
  private readonly loop: DungeonLoop;
  private readonly party: number;

  constructor(loop: DungeonLoop, party: number, dungeon: number) {
    this.loop = loop;
    this.party = party;
    loop.keyLog = [];
    loop.waitLog = [];
    this.retarget(dungeon);
  }

  retarget(dungeon: number): void {
    const cpu = this.loop.machine.cpu;
    for (const address of this.addresses) cpu.watches.delete(address);
    this.addresses = [];
    const count = ROUTINE_COUNTS[dungeon];
    if (count === undefined) return;
    const byAddress = new Map<number, number[]>();
    for (let routine = 0; routine < count; routine++) {
      const { segment, offset } = this.loop.machine.handler(routine, dungeon);
      const address = cpu.physical(segment, offset);
      byAddress.set(address, [...(byAddress.get(address) ?? []), routine]);
    }
    for (const [address, routines] of byAddress) {
      this.addresses.push(address);
      cpu.watches.set(address, (c) => this.enter(routines, c.argument(0), c.argument(1), c.r[4], c.physical(c.s[1], c.ip)));
    }
  }

  clear(keepKeys: boolean): void {
    this.entries = [];
    if (keepKeys) return;
    if (this.loop.keyLog) this.loop.keyLog.length = 0;
    if (this.loop.waitLog) this.loop.waitLog.length = 0;
  }

  performed(entry: RoutineEntry): Event[] {
    const waits = this.loop.waitLog ?? [];
    return (entry.happened ?? []).filter((_, k) => !waits.includes(entry.events + k));
  }

  eventCount(): number {
    return this.loop.machine.events.length;
  }

  eventsBetween(from: number, to: number): Event[] {
    return this.loop.machine.events.slice(from, to);
  }

  keysOf(entry: RoutineEntry): number[] {
    return this.loop.keyLog?.slice(entry.keys, entry.keysAfter) ?? [];
  }

  private enter(routines: number[], tile: number, record: number, stack: number, landing: number): void {
    try {
      this.record(routines, tile, record, stack, landing);
    } catch {
      this.broken = true;
    }
  }

  private record(routines: number[], tile: number, record: number, stack: number, landing: number): void {
    const cpu = this.loop.machine.cpu;
    const entry: RoutineEntry = {
      routines,
      tile,
      character: Math.floor(((record - PARTY_BASE) & 0xffff) / RECORD_SIZE),
      stack,
      before: cpu.memory.slice(cpu.physical(SEGMENT, 0), cpu.physical(SEGMENT, 0) + SEGMENT_BYTES),
      frameBefore: frameOf(this.loop, this.party),
      events: this.loop.machine.events.length,
      keys: this.loop.keyLog?.length ?? 0,
      drawn: this.drawn(),
    };
    this.entries.push(entry);
    cpu.landings.set(landing, () => {
      try {
        entry.after = cpu.memory.slice(cpu.physical(SEGMENT, 0), cpu.physical(SEGMENT, 0) + SEGMENT_BYTES);
        entry.frameAfter = frameOf(this.loop, this.party);
        entry.happened = this.loop.machine.events.slice(entry.events);
        entry.keysAfter = this.loop.keyLog?.length ?? 0;
      } catch {
        this.broken = true;
      }
    });
  }
}

class KeysRanOut extends Error {}

export interface ShadowSetup {
  capture: () => Frame;
  extras: (dungeon: number) => DungeonExtras | undefined;
  dungeon: number;
  routines?: RoutineWatch;
  scripts?: RoutineScripts;
  live?: LiveRoutines;
  camp?: 'hook' | 'menu';
}

interface PendingRoutine {
  entry: RoutineEntry;
  label: string;
  key: number;
  ordered: boolean;
  tail: string[];
  dungeon: number;
  extras: DungeonExtras;
}

type RoutineStart = { skip: string } | { found: Difference[]; pending?: PendingRoutine };

const WAITING = 'routine waits for keys';
const LIVE = 'routine run by the engine';
const PENDING_LIMIT = 64;

export class Shadow {
  enabled = true;
  compared = 0;
  differences = 0;
  skipped = 0;
  routines = 0;
  errors = 0;
  reasons: Record<string, number> = {};
  found: Difference[] = [];
  private drawn: Draw[] = [];
  private dialog: AlterDialog | undefined;
  private campMenu = false;
  private help: number | undefined;
  private helpKnown = true;
  private reason = '';
  private atOrder = false;
  private before: Frame | undefined;
  private key = 0;
  private covered = false;
  private primed = false;
  private pending: PendingRoutine | undefined;
  private waited = 0;
  private mark = 0;
  private liveMark = 0;
  private dungeon: number;
  private readonly setup: ShadowSetup;

  constructor(setup: ShadowSetup) {
    this.setup = setup;
    this.dungeon = setup.dungeon;
    this.dialog = { step: 'active' };
    if (setup.routines) setup.routines.drawn = () => this.drawn.length;
  }

  get waiting(): boolean {
    return this.pending !== undefined;
  }

  resume(): void {
    this.pending = undefined;
    this.dialog = undefined;
    this.campMenu = false;
    this.help = undefined;
    this.helpKnown = false;
    this.atOrder = false;
    this.before = undefined;
  }

  record(most: number, value: number): void {
    this.drawn.push({ most, value });
  }

  begin(key: number): void {
    if (!this.enabled) return;
    if (!this.pending) this.drawn = [];
    this.key = key;
    this.setup.routines?.clear(this.pending !== undefined);
    try {
      this.before = this.setup.capture();
      this.mark = this.setup.routines?.eventCount() ?? 0;
      this.liveMark = this.setup.live?.engaged ?? 0;
      const known = this.setup.extras(this.dungeon) !== undefined;
      this.covered =
        !this.pending &&
        this.primed &&
        known &&
        covers(key, this.atOrder, this.dialog, this.helpKnown, this.setup.camp !== undefined, this.help !== undefined, this.campMenu);
      this.reason = !this.primed ? 'first key' : 'uncovered key';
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
      const camping = this.setup.camp === 'hook' && this.covered && this.dialog === undefined && (this.key | CASE_BIT) === CAMP_KEY;
      const stopped = snapshot.events.some((event) => STOPS.has(event.kind) && !(camping && event.kind === 'camp'));
      const asked = snapshot.events.some((event) => event.kind === 'question');
      const extras = this.setup.extras(this.dungeon);
      let next: AlterDialog | undefined;
      let nextCamp = false;
      let nextHelp: number | undefined;
      let known = false;
      let done = false;
      let reason = this.reason;
      if (this.pending) reason = this.settle(switched || stopped);
      if (this.covered && (switched || stopped)) reason = 'fight, camp or stairs';
      if (this.covered && !switched && !stopped && extras) {
        const after = this.setup.capture();
        const replayed = replay(this.drawn);
        const step = press(
          stateOf(before, this.dungeon, extras, this.dialog, this.help, this.setup.camp, this.campMenu),
          this.key,
          replayed.random,
        );
        const door =
          step.state.dialog?.step === 'door' ||
          step.state.dialog?.step === 'trap' ||
          step.state.dialog?.step === 'leave' ||
          this.dialog?.step === 'leave';
        const routine = step.events.some((event) => event.kind === 'routine');
        let found: Difference[] | undefined;
        if (asked && !door && !routine) reason = 'fight, camp or stairs';
        else if (step.events.some((event) => event.kind === 'handover')) reason = 'handover';
        else if (routine) {
          const result = this.routineStart(step, before, replayed, extras);
          if ('skip' in result) reason = result.skip;
          else {
            found = result.found;
            if (result.pending?.entry.after) found = found.concat(this.routineEnd(result.pending, this.setup.routines!.eventCount()));
            else if (result.pending) {
              this.pending = result.pending;
              this.waited = 0;
            }
          }
        } else
          found = compare(this.key, step.state, before, after).concat(this.sameTexts(step.events, shown), this.sameDraws(replayed.asked));
        if (found) {
          this.compared++;
          this.differences += found.length;
          for (const difference of found) if (this.found.length < SHOWN) this.found.push(difference);
          next = step.state.dialog;
          nextCamp = step.state.campMenu === true;
          nextHelp = step.state.help;
          known = nextHelp !== undefined || !step.events.every((event) => event.kind === 'ignored' || event.kind === 'refused');
          done = true;
        }
      }
      if (!done) {
        this.skipped++;
        this.reasons[reason] = (this.reasons[reason] ?? 0) + 1;
        this.helpKnown = false;
      } else if (known) this.helpKnown = true;
      this.dialog = done ? next : undefined;
      this.campMenu = done && nextCamp;
      this.help = done ? nextHelp : undefined;
      if (shown.length > 0) {
        const last = shown[shown.length - 1];
        this.atOrder = last.endsWith(ORDER_END) || last.endsWith(HELP_END);
      }
      if (!changing && snapshot.dungeon !== undefined) {
        if (snapshot.dungeon !== this.dungeon) this.setup.routines?.retarget(snapshot.dungeon);
        this.dungeon = snapshot.dungeon;
      }
    } catch (error) {
      this.fail(error);
    }
  }

  summary(): string {
    const note = this.enabled ? '' : ' (stopped after errors)';
    return `Engine check: ${this.compared} keys compared, ${this.differences} differences${note}`;
  }

  skips(): string {
    const parts = Object.entries(this.reasons).map(([reason, count]) => `${reason} ${count}`);
    return parts.length === 0 ? '' : `Skipped: ${parts.join(', ')}`;
  }

  lines(): string[] {
    return this.found.map(describe);
  }

  private settle(stopped: boolean): string {
    const pending = this.pending!;
    const watch = this.setup.routines!;
    this.waited++;
    if (stopped) {
      this.pending = undefined;
      return 'fight, camp or stairs';
    }
    if (pending.entry.after) {
      this.pending = undefined;
      const found = this.routineEnd(pending, watch.eventCount());
      this.differences += found.length;
      for (const difference of found) if (this.found.length < SHOWN) this.found.push(difference);
      return WAITING;
    }
    if (this.waited > PENDING_LIMIT) {
      this.pending = undefined;
      return 'routine did not return';
    }
    return WAITING;
  }

  private routineStart(
    step: MovementStep,
    before: Frame,
    replayed: { random: (most: number) => number; asked: number[] },
    extras: DungeonExtras,
  ): RoutineStart {
    const watch = this.setup.routines;
    const scripts = this.setup.scripts;
    if (!watch) return { skip: 'routine event' };
    if (this.setup.live && this.setup.live.engaged > this.liveMark) return { skip: LIVE };
    if (!scripts) return { skip: 'routine scripts unavailable' };
    if (watch.broken) return { skip: 'routine watch failed' };
    const events = step.events.filter((event): event is Extract<MovementEvent, { kind: 'routine' }> => event.kind === 'routine');
    if (events.length > 1) return { skip: 'several routine events' };
    if (watch.entries.length > 1) return { skip: 'several routines run' };
    const event = events[0];
    const found: Difference[] = [];
    const add = (what: string, mine: string, theirs: string) => found.push({ key: this.key, what, engine: mine, program: theirs });
    const entry = watch.entries[0];
    const label = `${dungeonLetter(this.dungeon)}${event.routine}`;
    if (!entry || !entry.routines.includes(event.routine)) {
      add('square routine', String(event.routine), entry ? entry.routines.join('/') : 'none');
      return { found };
    }
    if (!scripts.script.entries[label]) return { skip: `routine ${label} not lifted` };
    if (usesStack(scripts.script, label)) return { skip: `routine ${label} uses the program stack` };
    if (entry.tile !== event.tile) add('square routine tile', String(event.tile), String(entry.tile));
    if (entry.character !== event.character) add('square routine character', String(event.character), String(entry.character));
    found.push(...compare(this.key, step.state, before, entry.frameBefore));
    const programDraws = this.drawn.slice(0, entry.drawn).map((draw) => draw.most);
    if (differ(replayed.asked, programDraws))
      add('random draws before the routine (largest value asked)', list(replayed.asked), list(programDraws));
    const index = step.events.indexOf(event);
    const mine = engineTexts(step.events.slice(0, index));
    const theirs = this.textsBetween(this.mark, entry.events);
    if (JSON.stringify(mine) !== JSON.stringify(theirs)) add('texts before the routine', JSON.stringify(mine), JSON.stringify(theirs));
    const tail = engineTexts(step.events.slice(index + 1));
    const ordered = JSON.stringify(tail) === JSON.stringify(engineTexts(order(step.state)));
    return { found, pending: { entry, label, key: this.key, ordered, tail, dungeon: this.dungeon, extras } };
  }

  private routineEnd(pending: PendingRoutine, now: number): Difference[] {
    const { entry, label } = pending;
    const watch = this.setup.routines!;
    const scripts = this.setup.scripts!;
    const found: Difference[] = [];
    const add = (what: string, mine: string, theirs: string) => found.push({ key: pending.key, what, engine: mine, program: theirs });
    if (!entry.after || !entry.frameAfter || !entry.happened) return found;
    const keys = watch.keysOf(entry);
    let taken = 0;
    const next = (): number => {
      if (taken >= keys.length) throw new KeysRanOut();
      return keys[taken++];
    };
    const memory = entry.before.slice();
    const happened: Event[] = [];
    const draws = replay(this.drawn.slice(entry.drawn));
    const runner = new Runner(scripts.script, {
      memory,
      base: 0,
      events: happened,
      random: draws.random,
      ask: () => (next() | CASE_BIT) === KEY_YES,
      key: next,
    });
    try {
      runner.run(label, [entry.tile, PARTY_BASE + entry.character * RECORD_SIZE]);
    } catch (error) {
      if (error instanceof KeysRanOut) {
        add('keys read by the routine', 'more than the program read', String(keys.length));
        return found;
      }
      if (error instanceof ScriptError) {
        const missing = /^Unknown function (\w+)$/.exec(error.message)?.[1];
        this.noted(missing ? `routine ${label} needs ${missing}` : `routine ${label}: ${error.message}`);
        return found;
      }
      throw error;
    }
    if (runner.halted || runner.calls.has('load_file')) {
      this.noted(runner.halted ? `routine ${label} ends the game` : `routine ${label} loads a file`);
      return found;
    }
    this.routines++;
    if (taken !== keys.length) add('keys read by the routine', String(taken), String(keys.length));
    const performed = watch.performed(entry);
    if (JSON.stringify(happened) !== JSON.stringify(performed)) add('routine events', JSON.stringify(happened), JSON.stringify(performed));
    let first = -1;
    let count = 0;
    for (let k = 0; k < SEGMENT_BYTES; k++) {
      if (k >= STACK_FLOOR && k < entry.stack) continue;
      if (memory[k] !== entry.after[k]) {
        if (first < 0) first = k;
        count++;
      }
    }
    if (first >= 0)
      add(
        `routine memory at 0x${first.toString(16)}${count > 1 ? ` and ${count - 1} more` : ''}`,
        String(memory[first]),
        String(entry.after[first]),
      );
    const programDraws = this.drawn.slice(entry.drawn).map((draw) => draw.most);
    if (differ(draws.asked, programDraws)) add('random draws in the routine (largest value asked)', list(draws.asked), list(programDraws));
    const mine = pending.ordered ? engineTexts(order(stateOf(entry.frameAfter, pending.dungeon, pending.extras, undefined))) : pending.tail;
    const theirs = this.textsBetween(entry.events + entry.happened.length, now);
    if (JSON.stringify(mine) !== JSON.stringify(theirs)) add('texts after the routine', JSON.stringify(mine), JSON.stringify(theirs));
    return found;
  }

  private noted(reason: string): void {
    this.skipped++;
    this.reasons[reason] = (this.reasons[reason] ?? 0) + 1;
  }

  private textsBetween(from: number, to: number): string[] {
    const events = this.setup.routines?.eventsBetween(from, to) ?? [];
    return tidy(events.flatMap((event) => (event.kind === 'text' ? [event.text] : [])));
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
    this.help = undefined;
    this.helpKnown = false;
    this.atOrder = false;
    if (this.found.length < SHOWN)
      this.found.push({ key: this.key, what: 'shadow error', engine: '', program: error instanceof Error ? error.message : String(error) });
    if (this.errors >= FAILURES) this.enabled = false;
  }
}
