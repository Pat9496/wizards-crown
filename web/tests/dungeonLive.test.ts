import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { BLOCKING_TILES, STEPS } from '../src/game/board.ts';
import { beginFar, continueFar } from '../src/game/dosMachine.ts';
import { DungeonLoop, type LoopSnapshot } from '../src/game/dungeonLoop.ts';
import { DATA_SEGMENT, DungeonMachine } from '../src/game/dungeonMachine.ts';
import { TILE_MASK } from '../src/game/dungeon/doors.ts';
import { ROUTINE_COUNTS, extractDos } from '../src/game/dungeon/routines/extract.ts';
import {
  Draws,
  LiveRoutines,
  REFUSED,
  REFUSED_WITH_CAMP_HOOK,
  refusal,
  type Draw,
  type LiveHost,
} from '../src/game/dungeon/routines/live.ts';
import type { Script } from '../src/game/dungeon/routines/script.ts';
import { keyDirection } from '../src/game/dungeon/movement.ts';
import { dungeonLetter } from '../src/game/dungeonChanges.ts';
import { TYPE_TABLE, squareRoutine } from '../src/game/dungeonSquares.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { RoutineWatch, Shadow, frameOf } from '../src/ui/dungeonShadow.ts';
import { savesDungeon, trackDungeon, type Held } from '../src/ui/dungeonExplore.ts';

const images = findImages();
const dos = images.dos;
const data = dos ? loadGameData(images) : undefined;
const PARTY = 3;
const FULL = process.env.WC_PARITY_FULL !== undefined;
const PER_LABEL = FULL ? 6 : 1;
const FOLLOW_UPS = FULL ? ['', 'y', 'n', ' ', '\r', 'yy', 'yn', 'ny', 'nn', 'xn', 'xy', '8', 'y8'] : ['', 'y', 'n', ' ', 'yn', 'xn', 'y8'];
const STACK_FLOOR = 0xe800;
const VIDEO_SEGMENT = 0xb800;
const VIDEO_BYTES = 0x4000;
const SEGMENT_BYTES = 0x10000;
const UNLIFTED = ['A27', 'E19', 'G6', 'H4', 'H6', 'I6', 'J4'];
const STAIRS = ['A25', 'B5', 'D2', 'E2', 'F29', 'G2', 'H2', 'I2', 'J2', 'K2', 'L2'];
const CAMPS = ['H8', 'H12', 'L11'];
const STAIR_FOLLOWS = FULL ? ['', 'y', 'n', ' ', 'yy', 'yn', 'ny', 'xy', 'xn', 'y8', 'n8'] : ['', 'y', 'n', 'xn', 'xy', 'y8'];

const STUB_SEGMENT = 0x9000;
const PARTY_BASE = 0x6df7;
const TRIALS = FULL ? 12 : 2;
const KEY_SETS = FULL ? ['', 'y', 'n', 'xy', 'yy', ' ', '\r', 'a1', 'yn', 'ny', 'xxn'] : ['', 'y', 'xn', 'ny', 'a'];

function noise(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

class Rig implements LiveHost {
  readonly keys: number[] = [];
  readonly waitLog: number[] = [];
  readonly log: Draw[] = [];
  readonly machine: DungeonMachine;
  live: LiveRoutines | undefined;
  pulled = 0;
  private call: ReturnType<typeof beginFar> | undefined;

  constructor(index: number, routine: number, tile: number, trial: number, script: Script | undefined) {
    const files = dos!;
    const start = data!.startParty.dos!;
    const lower = dungeonLetter(index)!.toLowerCase();
    const source = noise(trial + 1);
    const draws = new Draws((most) => {
      this.pulled++;
      return source() % (most + 1);
    });
    this.machine = new DungeonMachine({
      exe: files.read('wc.exe'),
      letter: index,
      map: files.read(`dmap${lower}.src`),
      extras: files.read(`hardata${lower}.src`),
      settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
      records: start.characters.slice(0, PARTY).map((c) => c.record.slice()),
      header: start.header,
      random: (most) => {
        const value = script ? draws.next(most) : source() % (most + 1);
        this.log.push({ most, value });
        return value;
      },
      ask: () => this.answer(),
      key: () => this.key(),
    });
    const mix = noise(trial + 7);
    this.machine.loadStory(new Uint8Array(18).map((_, k) => (trial % 4 === 0 ? 0 : trial % 4 === 1 ? 1 : mix() & (k % 2 ? 3 : 0xff))));
    if (trial % 4 >= 2) this.machine.loadCounters(new Uint8Array(105).map(() => mix() & 7));
    if (trial % 4 >= 2)
      for (let k = 0; k < PARTY; k++) {
        const changed = this.machine.record(k).slice();
        for (let slot = 0; slot < 10; slot++) {
          const roll = mix();
          changed[0x52 + slot * 8] = roll % 3 === 0 ? 0xff : roll % 0x40;
          changed[0x52 + slot * 8 + 7] = (roll >> 8) & 0xff;
        }
        this.machine.writeRecord(k, changed);
      }
    this.machine.place(5, 5, 0);
    const cpu = this.machine.cpu;
    const { segment, offset } = this.machine.handler(routine, index);
    const stub = [
      0xb8,
      PARTY_BASE & 0xff,
      PARTY_BASE >> 8,
      0x50,
      0xb8,
      tile & 0xff,
      tile >> 8,
      0x50,
      0x9a,
      offset & 0xff,
      offset >> 8,
      segment & 0xff,
      segment >> 8,
      0x83,
      0xc4,
      0x04,
      0xcb,
    ];
    cpu.memory.set(stub, cpu.physical(STUB_SEGMENT, 0));
    if (script)
      this.live = new LiveRoutines({ loop: this, script, dungeon: index, draws, record: (most, value) => this.log.push({ most, value }) });
  }

  private key(): number {
    const key = this.keys.shift();
    if (key === undefined) {
      this.machine.cpu.retryInstruction();
      return 0;
    }
    return key;
  }

  private answer(): boolean {
    const key = this.keys.shift();
    if (key === 0x79 || key === 0x59) return true;
    if (key === 0x6e || key === 0x4e) return false;
    this.waitLog.push(this.machine.events.length);
    this.machine.cpu.retryInstruction();
    return false;
  }

  pendingKeys(): readonly number[] {
    return this.keys;
  }

  consumeKeys(count: number): void {
    this.keys.splice(0, count);
  }

  get finished(): boolean {
    return this.call === undefined;
  }

  advance(): void {
    const cpu = this.machine.cpu;
    if (!this.call && !this.started) {
      this.started = true;
      this.call = beginFar(cpu, STUB_SEGMENT, 0, []);
    }
    if (this.call && continueFar(cpu, this.call, 5_000_000)) this.call = undefined;
  }

  private started = false;

  press(key: number): void {
    this.keys.push(key);
    this.advance();
  }

  events(): string {
    return JSON.stringify(this.machine.events.filter((_, k) => !this.waitLog.includes(k)));
  }

  memory(): Uint8Array {
    const cpu = this.machine.cpu;
    const from = cpu.physical(DATA_SEGMENT, 0);
    return cpu.memory.slice(from, from + SEGMENT_BYTES);
  }

  screen(): Uint8Array {
    const cpu = this.machine.cpu;
    const from = cpu.physical(VIDEO_SEGMENT, 0);
    return cpu.memory.slice(from, from + VIDEO_BYTES);
  }
}

function rigStep(plain: Rig, live: Rig, shown: string): string[] {
  const found: string[] = [];
  if (plain.finished !== live.finished) found.push(`${shown}: finished ${plain.finished} ${live.finished}`);
  if (plain.events() !== live.events()) found.push(`${shown}: events ${plain.events()} ${live.events()}`);
  if (live.live?.pending) return found;
  if (JSON.stringify(plain.log) !== JSON.stringify(live.log)) found.push(`${shown}: random draws`);
  if (plain.keys.length !== live.keys.length) found.push(`${shown}: keys left ${plain.keys.length} ${live.keys.length}`);
  const one = plain.memory();
  const two = live.memory();
  const at = one.findIndex((value, k) => value !== two[k]);
  if (at >= 0) found.push(`${shown}: memory at 0x${at.toString(16)}`);
  if (differs(plain.screen(), live.screen())) found.push(`${shown}: screen`);
  return found;
}

interface Entry {
  columns: number[];
  rows: number[];
  facing: number[];
}

interface Site {
  index: number;
  entry: Entry;
  key: string;
  label: string;
}

interface Side {
  loop: DungeonLoop;
  log: Draw[];
  live?: LiveRoutines;
}

function scripts(): Script {
  const start = data!.startParty.dos!;
  return extractDos(
    dos!.read('wc.exe'),
    start.characters.map((c) => c.record),
    start.header,
    (name) => dos!.read(name),
  ).script;
}

function build(index: number, entry: Entry, script: Script | undefined, inline = false): Side {
  const files = dos!;
  const start = data!.startParty.dos!;
  const lower = dungeonLetter(index)!.toLowerCase();
  let state = 7;
  const source = (most: number): number => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
  const log: Draw[] = [];
  const draws = new Draws(source);
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: start.characters.slice(0, PARTY).map((c) => c.record.slice()),
    header: start.header,
    random: (most) => {
      const value = script ? draws.next(most) : source(most);
      log.push({ most, value });
      return value;
    },
    files,
    entry,
    inline,
  });
  loop.waitLog = [];
  loop.start();
  loop.snapshot();
  if (!script) return { loop, log };
  const live = new LiveRoutines({ loop, script, dungeon: index, draws, record: (most, value) => log.push({ most, value }) });
  return { loop, log, live };
}

function memoryOf(side: Side, bound: number): Uint8Array {
  const cpu = side.loop.machine.cpu;
  const from = cpu.physical(DATA_SEGMENT, 0);
  const copy = cpu.memory.slice(from, from + SEGMENT_BYTES);
  copy.fill(0, STACK_FLOOR, Math.max(STACK_FLOOR, bound));
  return copy;
}

function frameText(side: Side): string {
  const frame = frameOf(side.loop, PARTY);
  return JSON.stringify({
    active: frame.active,
    clock: frame.clock,
    tiles: Array.from(frame.tiles),
    settings: Array.from(frame.settings),
    records: frame.records.map((record) => Array.from(record)),
    trail: Array.from(frame.trail),
    light: frame.light,
    lead: frame.lead,
  });
}

function eventsOf(side: Side): string {
  const waits = side.loop.waitLog ?? [];
  return JSON.stringify(side.loop.machine.events.filter((_, k) => !waits.includes(k)));
}

function differs(a: Uint8Array, b: Uint8Array): boolean {
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return true;
  return false;
}

function compareStep(plain: Side, live: Side, shown: string, trace?: { plain: LoopSnapshot[]; live: LoopSnapshot[] }): string[] {
  const found: string[] = [];
  const a = plain.loop.snapshot();
  const b = live.loop.snapshot();
  trace?.plain.push(a);
  trace?.live.push(b);
  const fields = (s: typeof a) => [s.column, s.row, s.facing, s.leader, s.selector, s.dungeon];
  if (JSON.stringify(fields(a)) !== JSON.stringify(fields(b)))
    found.push(`${shown}: snapshot ${JSON.stringify(fields(a))} ${JSON.stringify(fields(b))}`);
  if (eventsOf(plain) !== eventsOf(live)) found.push(`${shown}: events ${eventsOf(plain)} ${eventsOf(live)}`);
  if (plain.loop.finished !== live.loop.finished) found.push(`${shown}: finished`);
  if (live.live?.pending) return found;
  if (frameText(plain) !== frameText(live)) found.push(`${shown}: frame`);
  if (JSON.stringify(plain.log) !== JSON.stringify(live.log))
    found.push(`${shown}: random draws ${JSON.stringify(plain.log)} ${JSON.stringify(live.log)}`);
  if (plain.loop.pendingKeys().length !== live.loop.pendingKeys().length) found.push(`${shown}: keys left`);
  if (differs(plain.loop.pixels(), live.loop.pixels())) found.push(`${shown}: screen`);
  const bound = Math.max(plain.loop.machine.cpu.r[4], live.loop.machine.cpu.r[4], live.live?.stackBound ?? 0);
  const one = memoryOf(plain, bound);
  const two = memoryOf(live, bound);
  const at = one.findIndex((value, k) => value !== two[k]);
  if (at >= 0) found.push(`${shown}: memory at 0x${at.toString(16)}`);
  return found;
}

function savesOf(index: number, snapshots: readonly LoopSnapshot[]): boolean[] {
  let held: Held = { dungeon: index, loading: false };
  return snapshots.map((snapshot) => {
    const saved = savesDungeon(held, snapshot.events);
    held = trackDungeon(held, snapshot);
    return saved;
  });
}

function drive(
  index: number,
  entry: Entry,
  keys: string,
  script: Script | undefined,
  inline = false,
): { problems: string[]; live: LiveRoutines | undefined; saved: { plain: boolean[]; live: boolean[] } } {
  const plain = build(index, entry, undefined, inline);
  const live = build(index, entry, script, inline);
  const problems: string[] = [];
  const trace = { plain: [] as LoopSnapshot[], live: [] as LoopSnapshot[] };
  let shown = '';
  for (const key of keys) {
    shown += key;
    const code = key.charCodeAt(0);
    plain.loop.press(code);
    live.loop.press(code);
    problems.push(...compareStep(plain, live, shown, trace));
    if (problems.length > 0) break;
  }
  return { problems, live: live.live, saved: { plain: savesOf(index, trace.plain), live: savesOf(index, trace.live) } };
}

function watched(site: Site, script: Script, withLive: boolean): Shadow {
  const files = dos!;
  const start = data!.startParty.dos!;
  const lower = dungeonLetter(site.index)!.toLowerCase();
  let state = 7;
  const holder: { shadow?: Shadow } = {};
  const draws = new Draws((most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  });
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: site.index,
    map: files.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(site.index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: start.characters.slice(0, PARTY).map((c) => c.record.slice()),
    header: start.header,
    random: (most) => {
      const value = draws.next(most);
      holder.shadow?.record(most, value);
      return value;
    },
    files,
    entry: site.entry,
  });
  loop.start();
  loop.snapshot();
  const live = new LiveRoutines({ loop, script, dungeon: site.index, draws, record: (most, value) => holder.shadow?.record(most, value) });
  live.enabled = withLive;
  const shadow = new Shadow({
    capture: () => frameOf(loop, PARTY),
    extras: (dungeon) => data!.dungeons[dungeon].extras.dos,
    dungeon: site.index,
    routines: new RoutineWatch(loop, PARTY, site.index),
    scripts: { script, failures: {} },
    live,
  });
  holder.shadow = shadow;
  for (const key of site.key) {
    shadow.begin(key.charCodeAt(0));
    loop.press(key.charCodeAt(0));
    const snapshot = loop.snapshot();
    live.follow(snapshot);
    shadow.finish(snapshot);
  }
  return shadow;
}

function sites(): Site[] {
  const found: Site[] = [];
  const digits = new Map<number, string>();
  for (const digit of '123456789') {
    const direction = keyDirection(digit.charCodeAt(0));
    if (direction !== undefined && direction < 8 && direction % 2 === 0 && !digits.has(direction)) digits.set(direction, digit);
  }
  ROUTINE_COUNTS.forEach((_, index) => {
    const lower = dungeonLetter(index)!.toLowerCase();
    const map = dos!.read(`dmap${lower}.src`);
    const settings = dos!.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`);
    const extras = data!.dungeons[index].extras.dos!;
    const open = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING_TILES.has(map[y * GRID_SIZE + x] & TILE_MASK);
    const here: Site[] = [];
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const x = cell % GRID_SIZE;
      const y = Math.floor(cell / GRID_SIZE);
      const routine = open(x, y) ? squareRoutine(extras, settings, x, y, true) : undefined;
      if (routine === undefined) continue;
      for (const [direction, digit] of digits) {
        const fromX = x - STEPS[direction].x;
        const fromY = y - STEPS[direction].y;
        if (!open(fromX, fromY) || squareRoutine(extras, settings, fromX, fromY, true) !== undefined) continue;
        here.push({
          index,
          entry: { columns: [fromX], rows: [fromY], facing: [direction] },
          key: `a${digit}`,
          label: `${dungeonLetter(index)}${routine}`,
        });
        break;
      }
    }
    const groups = new Map<string, Site[]>();
    for (const site of here) groups.set(site.label, [...(groups.get(site.label) ?? []), site]);
    for (const group of groups.values()) {
      const step = Math.max(1, Math.floor(group.length / Math.min(PER_LABEL, group.length)));
      for (let k = 0, taken = 0; k < group.length && taken < PER_LABEL; k += step, taken++) found.push(group[k]);
    }
  });
  return found;
}

function allOf(label: string, loose = false): Site[] {
  const found: Site[] = [];
  const index = label.charCodeAt(0) - 65;
  const digits = new Map<number, string>();
  for (const digit of '123456789') {
    const direction = keyDirection(digit.charCodeAt(0));
    if (direction !== undefined && direction < 8 && direction % 2 === 0 && !digits.has(direction)) digits.set(direction, digit);
  }
  const lower = dungeonLetter(index)!.toLowerCase();
  const map = dos!.read(`dmap${lower}.src`);
  const settings = dos!.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`);
  const extras = data!.dungeons[index].extras.dos!;
  const open = (x: number, y: number) =>
    x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING_TILES.has(map[y * GRID_SIZE + x] & TILE_MASK);
  for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
    const x = cell % GRID_SIZE;
    const y = Math.floor(cell / GRID_SIZE);
    const routine = open(x, y) ? squareRoutine(extras, settings, x, y, true) : undefined;
    if (routine === undefined || `${dungeonLetter(index)}${routine}` !== label) continue;
    for (const [direction, digit] of digits) {
      const fromX = x - STEPS[direction].x;
      const fromY = y - STEPS[direction].y;
      if (!open(fromX, fromY) || (!loose && squareRoutine(extras, settings, fromX, fromY, true) !== undefined)) continue;
      found.push({ index, entry: { columns: [fromX], rows: [fromY], facing: [direction] }, key: `a${digit}`, label });
      break;
    }
  }
  return found.length === 0 && !loose ? allOf(label, true) : found;
}

describe.skipIf(!dos)('square routines run by the engine inside the dungeon loop', () => {
  it('leaves the party, texts, records, clock and random draws as the program leaves them', () => {
    const script = scripts();
    const problems: string[] = [];
    let engaged = 0;
    let ran = 0;
    const visited = sites();
    expect(visited.length).toBeGreaterThan(ROUTINE_COUNTS.length * 2);
    for (const site of visited) {
      for (const follow of FOLLOW_UPS) {
        const result = drive(site.index, site.entry, `${site.key}${follow}`, script);
        engaged += result.live!.engaged;
        ran += result.live!.ran;
        for (const problem of result.problems) problems.push(`${site.label} ${JSON.stringify(site.entry)} ${problem}`);
      }
    }
    expect(problems.slice(0, 10)).toEqual([]);
    expect(ran).toBeGreaterThan(0);
    expect(engaged).toBeGreaterThanOrEqual(ran);
  }, 900_000);

  it('runs every allowed routine in the engine, over any keys it asks for, as the program does', () => {
    const script = scripts();
    const problems: string[] = [];
    const waited = new Set<string>();
    const ranLabels = new Set<string>();
    ROUTINE_COUNTS.forEach((count, index) => {
      const letter = dungeonLetter(index)!;
      for (let routine = 0; routine < count; routine++) {
        const label = `${letter}${routine}`;
        if (script.entries[label] === undefined || refusal(script, label, REFUSED_WITH_CAMP_HOOK) !== undefined) continue;
        for (let trial = 0; trial < TRIALS; trial++) {
          const probe = new Rig(index, routine, 0, trial, undefined);
          const settings = probe.machine.settings();
          const tiles: number[] = [];
          for (let type = 0; type < 256; type++) if (settings[TYPE_TABLE + type] === routine) tiles.push(type);
          const tile = tiles.length ? tiles[trial % tiles.length] : 3;
          for (const keys of KEY_SETS) {
            const plain = new Rig(index, routine, tile, trial, undefined);
            const live = new Rig(index, routine, tile, trial, script);
            const shown = `${label} trial ${trial} tile ${tile} keys "${keys}"`;
            try {
              plain.advance();
              live.advance();
              problems.push(...rigStep(plain, live, `${shown} start`));
              for (const key of keys) {
                if (problems.length > 0) break;
                plain.press(key.charCodeAt(0));
                live.press(key.charCodeAt(0));
                problems.push(...rigStep(plain, live, `${shown} after ${key}`));
              }
            } catch (error) {
              problems.push(`${shown}: ${error instanceof Error ? error.message : String(error)}`);
            }
            for (const name of Object.keys(live.live!.waits)) waited.add(name);
            if (live.live!.ran > 0) ranLabels.add(label);
            if (problems.length > 8) return;
          }
        }
      }
    });
    expect(problems.slice(0, 8)).toEqual([]);
    expect(ranLabels.size).toBeGreaterThan(100);
    expect(waited.size).toBeGreaterThan(10);
    for (const label of [...STAIRS, ...CAMPS]) expect(ranLabels.has(label), label).toBe(true);
  }, 900_000);

  it('keeps the draws of a run that waits for keys, and hands back the draws of a run that fails', () => {
    const asking: Script = {
      entries: {},
      functions: {
        f: {
          params: 2,
          body: [
            { k: 'call', t: 0, fn: 'random', args: [{ k: 'n', v: 15 }] },
            { k: 'call', t: 1, fn: 'yes_no', args: [] },
            { k: 'store', w: 1, at: { k: 'n', v: 0x6000 }, v: { k: 't', i: 0 } },
            { k: 'ret' },
          ],
        },
      },
    };
    const real = scripts();
    for (const label of Object.keys(real.entries)) asking.entries[label] = 'f';
    const waiting = new Rig(0, 10, 10, 8, asking);
    waiting.advance();
    expect(waiting.live!.pending).toBe(true);
    expect(waiting.pulled).toBe(1);
    waiting.press(0x78);
    waiting.press(0x79);
    expect(waiting.live!.pending).toBe(false);
    expect(waiting.live!.ran).toBe(1);
    expect(waiting.pulled).toBe(1);
    expect(waiting.memory()[0x6000]).toBe(waiting.log[0].value);
    expect(waiting.log).toHaveLength(1);

    const probe = new Rig(0, 10, 10, 8, undefined);
    probe.advance();
    expect(probe.log.length).toBeGreaterThan(0);
    const failing: Script = {
      entries: asking.entries,
      functions: {
        f: {
          params: 2,
          body: [
            { k: 'call', t: 0, fn: 'random', args: [{ k: 'n', v: probe.log[0].most }] },
            { k: 'call', t: 1, fn: 'fatal', args: [] },
            { k: 'ret' },
          ],
        },
      },
    };
    const plain = new Rig(0, 10, 10, 8, undefined);
    const declined = new Rig(0, 10, 10, 8, failing);
    plain.advance();
    declined.advance();
    expect(declined.live!.declined['script error']).toBe(1);
    expect(declined.live!.ran).toBe(0);
    for (const key of 'yyn') {
      plain.press(key.charCodeAt(0));
      declined.press(key.charCodeAt(0));
    }
    expect(rigStep(plain, declined, 'declined')).toEqual([]);
    expect(declined.log.length).toBeGreaterThan(0);
  });

  it('keeps the engine check honest: routines run by the engine are skipped, the rest still compared', () => {
    const script = scripts();
    let live = 0;
    let compared = 0;
    let differences = 0;
    for (const site of sites()) {
      const on = watched(site, script, true);
      live += on.reasons['routine run by the engine'] ?? 0;
      differences += on.differences;
      const off = watched(site, script, false);
      compared += off.routines;
      differences += off.differences;
      expect(off.reasons['routine run by the engine']).toBeUndefined();
    }
    expect(differences).toBe(0);
    expect(live).toBeGreaterThan(0);
    expect(compared).toBeGreaterThan(0);
  }, 900_000);

  it('takes over the stairs squares over every answer, and the save reaches the session as before', () => {
    const script = scripts();
    let engaged = 0;
    let saved = 0;
    let answered = 0;
    for (const label of STAIRS) {
      const found = allOf(label);
      expect(found.length, label).toBeGreaterThan(0);
      for (const site of FULL ? found : found.slice(0, 2)) {
        for (const follow of STAIR_FOLLOWS) {
          for (const inline of [false, true]) {
            const result = drive(site.index, site.entry, `${site.key}${follow}`, script, inline);
            expect(result.problems, `${label} ${site.key}${follow}`).toEqual([]);
            expect(result.saved.live).toEqual(result.saved.plain);
            expect(result.live!.bypassed[label]).toBeUndefined();
            engaged += result.live!.byLabel[label] ?? 0;
            if (result.saved.live.some(Boolean)) saved++;
            if (follow.startsWith('y') && result.saved.live.some(Boolean)) answered++;
          }
        }
      }
    }
    expect(engaged).toBeGreaterThan(STAIRS.length);
    expect(saved).toBeGreaterThan(0);
    expect(answered).toBeGreaterThan(0);
  }, 900_000);

  it('takes over camp routines only while the camp hook stands in for the program', () => {
    const script = scripts();
    const entry: Entry = { columns: [5], rows: [5], facing: [0] };
    for (const label of CAMPS) {
      const index = label.charCodeAt(0) - 65;
      const hooked = build(index, entry, script, false);
      expect(hooked.live!.bypassed[label], label).toBeUndefined();
      const inline = build(index, entry, script, true);
      expect(inline.live!.bypassed[label], label).toBe('camp');
    }
  });

  it('leaves fights and file loads to the program, and names why', () => {
    const script = scripts();
    const reasons = (refused: readonly string[]) => {
      const counts: Record<string, number> = {};
      ROUTINE_COUNTS.forEach((count, index) => {
        for (let routine = 0; routine < count; routine++) {
          const reason = refusal(script, `${dungeonLetter(index)}${routine}`, refused) ?? 'taken';
          counts[reason] = (counts[reason] ?? 0) + 1;
        }
      });
      return counts;
    };
    expect(reasons(REFUSED_WITH_CAMP_HOOK)).toEqual({ taken: 164, battle: 59, load_file: 1, 'uses the program stack': 7 });
    expect(reasons(REFUSED)).toEqual({ taken: 161, battle: 59, load_file: 1, camp: 3, 'uses the program stack': 7 });
    const entry: Entry = { columns: [5], rows: [5], facing: [0] };
    for (const inline of [false, true]) {
      expect(build(3, entry, script, inline).live!.bypassed['D1']).toBe('battle');
      expect(build(0, entry, script, inline).live!.bypassed['A0']).toBe('load_file');
    }
  });

  it('falls back to the program for the routines that use the program stack', () => {
    const script = scripts();
    for (const label of UNLIFTED) {
      expect(script.entries[label]).toBeDefined();
      const found = allOf(label).slice(0, 2);
      for (const site of found) {
        for (const follow of ['', 'y', 'n']) {
          const result = drive(site.index, site.entry, `${site.key}${follow}`, script);
          expect(result.problems).toEqual([]);
          expect(Object.keys(result.live!.byLabel)).not.toContain(label);
        }
      }
    }
  });

  it('falls back to the program when a script fails, and when the setting is off', () => {
    const stairs: Entry = { columns: [19], rows: [18], facing: [4] };
    const real = scripts();
    const crippled: Script = {
      entries: Object.fromEntries(Object.keys(real.entries).map((name) => [name, 'f'])),
      functions: { f: { params: 2, body: [{ k: 'call', t: 0, fn: 'fatal', args: [] }] } },
    };
    const broken = drive(3, stairs, 'a2n', crippled);
    expect(broken.problems).toEqual([]);
    expect(broken.live!.ran).toBe(0);
    expect(broken.live!.declined['script error']).toBeGreaterThan(0);

    const plain = build(3, stairs, undefined);
    const off = build(3, stairs, real);
    off.live!.enabled = false;
    for (const key of 'a2n') {
      plain.loop.press(key.charCodeAt(0));
      off.loop.press(key.charCodeAt(0));
      expect(compareStep(plain, off, key)).toEqual([]);
    }
    expect(off.live!.ran).toBe(0);
    expect(off.live!.declined['switched off']).toBeGreaterThan(0);
  });
});

describe('draws handed back by the engine', () => {
  it('gives refused draws back so the program sees the same sequence', () => {
    const draws = new Draws(() => 9);
    draws.giveBack([
      { most: 5, value: 1 },
      { most: 7, value: 2 },
    ]);
    expect(draws.next(5)).toBe(1);
    expect(draws.next(7)).toBe(2);
    expect(draws.next(7)).toBe(9);
    draws.giveBack([{ most: 5, value: 1 }]);
    expect(draws.next(6)).toBe(9);
    expect(draws.next(5)).toBe(9);
  });
});
