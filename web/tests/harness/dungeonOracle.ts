import type { FileSource } from '../../src/game/dosEnvironment.ts';
import { DungeonLoop, type LoopSnapshot } from '../../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES } from '../../src/game/dungeonMachine.ts';
import type { GameData } from '../../src/game/model.ts';
import { GRID_SIZE } from '../../src/game/model.ts';

export const SEGMENT = 0x2225;
export const KEY_A = 0x61;
export const KEY_O = 0x6f;
export const KEY_Y = 0x79;
export const KEY_N = 0x6e;
const BLOCKING = new Set([1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61, 62, 18]);
const FACING_FROM_STEP: Record<string, number> = { '0,-1': 0, '1,0': 2, '0,1': 4, '-1,0': 6 };
const CLOCK_AT = 0x6de2;
const ROUTINES = 34;

export interface DoorSite {
  letter: string;
  column: number;
  row: number;
  tile: number;
  kind: number;
  routine: number;
  difficulty: number;
  fromColumn: number;
  fromRow: number;
  facing: number;
}

export interface Scenario {
  strength: number;
  points: number;
  castSkill: number;
  pickSkill: number;
  lockpicks: boolean;
  light: number;
  foxfire: boolean;
  nightVision: boolean;
  unknown: number[];
  dataCrowbar: boolean;
  unstubbed?: boolean;
  draws: number[];
  answers: { spell: boolean; pick: boolean; force: boolean };
}

export interface Step {
  key: number;
  texts: string[];
  kinds: string[];
}

export interface Transcript {
  steps: Step[];
  tile: number;
  points: number;
  clock: number[];
  asked: number[];
  fight: boolean;
  routines: number[];
  canon: number[];
}

export const DEFAULT_SCENARIO: Scenario = {
  strength: 255,
  points: 0,
  castSkill: 0,
  pickSkill: 0,
  lockpicks: false,
  light: 1,
  foxfire: false,
  nightVision: false,
  unknown: [0, 0, 0, 0, 0, 0, 0, 0],
  dataCrowbar: false,
  draws: [],
  answers: { spell: false, pick: false, force: true },
};

export function doorSites(data: GameData, files: FileSource): DoorSite[] {
  const sites: DoorSite[] = [];
  for (let d = 0; d < 12; d++) {
    const letter = String.fromCharCode(65 + d);
    const dungeon = data.dungeons[d];
    const raw = files.read(`dmap${letter.toLowerCase()}.src`);
    const extras = dungeon.extras.dos!;
    const settings = dungeon.settings.dos!;
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const tile = raw[cell] & 0x3f;
      if (tile !== 6 && tile !== 7 && tile !== 18) continue;
      const column = cell % GRID_SIZE;
      const row = Math.floor(cell / GRID_SIZE);
      const type = extras.layers[0][cell];
      const routine = settings[160 + type];
      const kind = extras.records[32 * 8 + routine];
      const standing = [
        [0, -1],
        [-1, 0],
        [1, 0],
        [0, 1],
      ]
        .map(([dx, dy]) => [column + dx, row + dy, dx, dy] as const)
        .filter(([x, y]) => x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING.has(raw[y * GRID_SIZE + x] & 0x3f))[0];
      if (!standing) continue;
      const [fromColumn, fromRow, dx, dy] = standing;
      sites.push({
        letter,
        column,
        row,
        tile,
        kind,
        routine,
        difficulty: settings[0x20 + type],
        fromColumn,
        fromRow,
        facing: FACING_FROM_STEP[`${-dx},${-dy}`],
      });
    }
  }
  return sites;
}

export function seeded(): (most: number) => number {
  let state = 12345;
  return (most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
}

export function scriptedRandom(draws: number[], asked: number[]): (most: number) => number {
  const rest = seeded();
  let next = 0;
  return (most) => {
    asked.push(most);
    return next < draws.length ? Math.min(draws[next++], most) : rest(most);
  };
}

export function clean(snapshot: LoopSnapshot): string[] {
  return snapshot.events
    .flatMap((event) => (event.kind === 'text' ? [event.text] : []))
    .map((text) =>
      [...text]
        .filter((c) => c.charCodeAt(0) > 2)
        .join('')
        .trim(),
    )
    .filter((text) => text !== '');
}

export function kindsOf(snapshot: LoopSnapshot): string[] {
  return snapshot.events.filter((event) => event.kind !== 'interrupt' && event.kind !== 'text').map((event) => event.kind);
}

export function answerKey(texts: string[], answers: Scenario['answers']): number | undefined {
  const asking = texts.filter((text) => text.endsWith('(y/n)?')).pop() ?? '';
  if (asking.includes('cast unlock')) return answers.spell ? KEY_Y : KEY_N;
  if (asking.includes('pick the lock')) return answers.pick ? KEY_Y : KEY_N;
  if (asking.includes('force the lock')) return answers.force ? KEY_Y : KEY_N;
  return undefined;
}

export const CROWBAR_SLOT = [11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128];
export const DATA_SLOTS_AT = 0x52;
export const DATA_SLOT_COUNT = 10;

export function scenarioRecord(base: Uint8Array, scenario: Scenario): Uint8Array {
  const record = base.slice();
  record[21] = scenario.strength;
  record[0x20] = scenario.points;
  record[0x4c] = scenario.castSkill;
  record[0x43] = scenario.pickSkill;
  record[0x30] = scenario.nightVision ? 1 : 0;
  if (scenario.lockpicks) record.set([9, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52);
  return record;
}

export function canonicalRoutines(loop: DungeonLoop): number[] {
  const cpu = loop.machine.cpu;
  const first = new Map<number, number>();
  const canon: number[] = [];
  for (let routine = 0; routine < ROUTINES; routine++) {
    const { segment, offset } = loop.machine.handler(routine);
    const at = cpu.physical(segment, offset);
    if (!first.has(at)) first.set(at, routine);
    canon.push(first.get(at)!);
  }
  return canon;
}

export function buildOracle(
  data: GameData,
  files: FileSource,
  site: DoorSite,
  scenario: Scenario,
  asked: number[],
  routines: number[] = [],
): DungeonLoop {
  const start = data.startParty.dos!;
  const lower = site.letter.toLowerCase();
  const index = site.letter.charCodeAt(0) - 65;
  const record = scenarioRecord(start.characters[0].record, scenario);
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: [record],
    header: start.header,
    random: scriptedRandom(scenario.draws, asked),
    files,
    entry: { columns: [site.fromColumn], rows: [site.fromRow], facing: [site.facing] },
  });
  const cpu = loop.machine.cpu;
  const entries = new Map<number, number>();
  for (let routine = 0; routine < ROUTINES; routine++) {
    const { segment, offset } = loop.machine.handler(routine);
    const at = cpu.physical(segment, offset);
    if (!entries.has(at)) entries.set(at, routine);
  }
  for (const [at, routine] of scenario.unstubbed ? [] : entries)
    cpu.hooks.set(at, () => {
      routines.push(routine);
    });
  loop.start();
  loop.snapshot();
  loop.press(KEY_A);
  loop.snapshot();
  cpu.write16(SEGMENT, 0x8bcc, scenario.light);
  cpu.write16(SEGMENT, 0x8bca, scenario.foxfire ? 1 : 0);
  scenario.unknown.forEach((value, k) => cpu.write8(SEGMENT, 0x8c54 + k, value));
  if (scenario.dataCrowbar)
    for (let slot = 0; slot < DATA_SLOT_COUNT; slot++)
      CROWBAR_SLOT.forEach((value, k) => cpu.write8(SEGMENT, DATA_SLOTS_AT + 8 * slot + k, value));
  routines.length = 0;
  return loop;
}

export function runOracle(data: GameData, files: FileSource, site: DoorSite, scenario: Scenario): Transcript {
  const asked: number[] = [];
  const routines: number[] = [];
  const loop = buildOracle(data, files, site, scenario, asked, routines);
  const steps: Step[] = [];
  let key: number | undefined = KEY_O;
  let fight = false;
  for (let k = 0; k < 12 && key !== undefined; k++) {
    loop.press(key);
    const snapshot = loop.snapshot();
    const texts = clean(snapshot);
    const kinds = kindsOf(snapshot);
    if (kinds.includes('battle')) fight = true;
    steps.push({ key, texts, kinds });
    key = answerKey(texts, scenario.answers);
  }
  const cpu = loop.machine.cpu;
  return {
    steps,
    tile: loop.machine.map()[site.row * GRID_SIZE + site.column] & 0x3f,
    points: loop.machine.record(0)[0x20],
    clock: [0, 1, 2, 3].map((k) => cpu.read8(SEGMENT, CLOCK_AT + k)),
    asked,
    fight,
    routines,
    canon: canonicalRoutines(loop),
  };
}

export interface WalkSetup {
  letter: number;
  column: number;
  row: number;
  facing: number;
  party: number;
  inline?: boolean;
}

export interface WalkFrame {
  active: number;
  column: number;
  row: number;
  facing: number;
  life: number;
  clock: number[];
  tiles: Uint8Array;
  settings: Uint8Array;
  occupied: number[];
  records: Uint8Array[];
  trail: Uint8Array;
  texts: string[];
  routines: number[];
  asked: number[];
  light: { word: number; foxfire: boolean; unknown: number[] };
}

export interface WalkOracle {
  loop: DungeonLoop;
  canon: number[];
  frame(): WalkFrame;
  press(key: number, draws?: number[]): WalkFrame;
  characters(on: boolean): void;
  restorer(): () => void;
}

const COLUMN_AT = 79;
const ROW_AT = 80;
const FACING_AT = 81;
const LIFE_AT = 0x19;
const AREA_BYTES = 160;
const OCCUPIED = 0x80;
const TRAIL_POINTER = 0x8bc8;
const CPU_FIELDS = ['ip', 'flags', 'halted', 'waiting', 'steps', 'prefixSegment', 'repeat', 'instructionStart'];
const LOOP_FIELDS = ['stage', 'started', 'seen', 'returned'];

interface CpuInside {
  memory: Uint8Array;
  r: Uint16Array;
  s: Uint16Array;
}

interface LoopInside {
  keys: number[];
  call: object | undefined;
}

interface MachineInside {
  events: unknown[];
  clock: number;
  keyCount: number;
}

const CASE_BIT = 0x20;
const CHARACTER_PRINT = 0x612f;
const CODE_SEGMENT = 1;
const STACK_SEGMENT = 2;
const STACK_POINTER_REGISTER = 4;
const GLYPH_DRAW = 0x1276;
const GLYPH_ARGUMENT = 8;

const VIDEO_BASE = 0xb8000;
const VIDEO_BANK = 0x2000;
const VIDEO_LINE = 80;
const VIDEO_LINES = 200;
const VIDEO_BYTES = 0x4000;
const GLYPH_LINES = 8;
const GLYPH_BYTES = 2;
const BIOS_VIDEO = 0x10;
const BIOS_MODE = 0;
const BIOS_SCROLL_UP = 6;

export function emulateVideo(loop: DungeonLoop): void {
  const cpu = loop.machine.cpu;
  const original = cpu.hooks.get(HOOK_ADDRESSES.interrupt);
  if (!original) return;
  const lineAt = (y: number): number => VIDEO_BASE + (y & 1) * VIDEO_BANK + (y >> 1) * VIDEO_LINE;
  cpu.hooks.set(HOOK_ADDRESSES.interrupt, (c) => {
    if ((c.argument(0) & 0xff) === BIOS_VIDEO) {
      const at = c.argument(1);
      const [ax, bx, cx, dx] = [0, 1, 2, 3].map((k) => c.read16(SEGMENT, at + 2 * k));
      const service = ax >> 8;
      if (service === BIOS_MODE) cpu.memory.fill(0, VIDEO_BASE, VIDEO_BASE + VIDEO_BYTES);
      else if (service === BIOS_SCROLL_UP) {
        const lines = ax & 0xff;
        const top = (cx >> 8) * GLYPH_LINES;
        const left = (cx & 0xff) * GLYPH_BYTES;
        const bottom = Math.min(VIDEO_LINES, ((dx >> 8) + 1) * GLYPH_LINES);
        const width = ((dx & 0xff) - (cx & 0xff) + 1) * GLYPH_BYTES;
        const shift = lines === 0 ? bottom - top : lines * GLYPH_LINES;
        const fill = bx >> 8;
        for (let y = top; y < bottom; y++) {
          const to = lineAt(y) + left;
          if (y + shift < bottom) cpu.memory.copyWithin(to, lineAt(y + shift) + left, lineAt(y + shift) + left + width);
          else cpu.memory.fill(lines === 0 ? 0 : fill, to, to + width);
        }
      }
    }
    original(c);
  });
}

export function answerChoices(loop: DungeonLoop): void {
  const cpu = loop.machine.cpu;
  const original = cpu.hooks.get(HOOK_ADDRESSES.yesNo);
  if (!original) return;
  const queue = loop as unknown as LoopInside;
  const matches = (key: number, wanted: number): boolean => key === wanted || key === (wanted & ~CASE_BIT);
  cpu.hooks.set(HOOK_ADDRESSES.yesNo, (c) => {
    const yes = c.argument(0);
    const no = c.argument(1);
    if (yes === KEY_Y && no === KEY_N) {
      original(c);
      return;
    }
    const key = queue.keys.shift();
    if (key !== undefined && matches(key, yes)) c.r[0] = 1;
    else if (key !== undefined && matches(key, no)) c.r[0] = 0;
    else {
      c.retryInstruction();
      c.r[0] = 0;
    }
  });
}

const TEXT_ROUTINES = [0x61fe, 0x62bf, 0x6331, 0x6377];
const TEXT_FIRST = 0x61fe;
const TEXT_LAST = 0x63dd;

export function observeCharacters(loop: DungeonLoop): (on: boolean) => void {
  const cpu = loop.machine.cpu;
  const machine = loop.machine as unknown as MachineInside;
  const step = cpu.step.bind(cpu);
  const stringHook = cpu.hooks.get(HOOK_ADDRESSES.printString);
  let open: { kind: string; text: string } | undefined;
  let enabled = false;
  cpu.step = () => {
    if (enabled) {
      const at = cpu.physical(cpu.s[CODE_SEGMENT], cpu.ip);
      if (TEXT_ROUTINES.includes(at)) open = undefined;
      else if (at === CHARACTER_PRINT) {
        const sp = cpu.r[STACK_POINTER_REGISTER];
        const stack = cpu.s[STACK_SEGMENT];
        const caller = cpu.read16(stack, sp + 2) * 16 + cpu.read16(stack, sp);
        if (caller < TEXT_FIRST || caller >= TEXT_LAST) open = undefined;
      } else if (at === GLYPH_DRAW) {
        const character = cpu.read16(cpu.s[STACK_SEGMENT], cpu.r[STACK_POINTER_REGISTER] + GLYPH_ARGUMENT) & 0x7f;
        const last = machine.events[machine.events.length - 1];
        if (open && last === open) open.text += String.fromCharCode(character);
        else {
          open = { kind: 'text', text: String.fromCharCode(character) };
          machine.events.push(open);
        }
      }
    }
    step();
  };
  return (on) => {
    enabled = on;
    if (!stringHook) return;
    if (on) cpu.hooks.delete(HOOK_ADDRESSES.printString);
    else cpu.hooks.set(HOOK_ADDRESSES.printString, stringHook);
  };
}

export function captureLoop(loop: DungeonLoop): () => void {
  const cpu = loop.machine.cpu as unknown as CpuInside;
  const cpuFields = cpu as unknown as Record<string, unknown>;
  const memory = cpu.memory.slice();
  const registers = cpu.r.slice();
  const segments = cpu.s.slice();
  const fields: Record<string, unknown> = {};
  for (const name of CPU_FIELDS) fields[name] = cpuFields[name];
  const inner = loop as unknown as LoopInside;
  const innerFields = loop as unknown as Record<string, unknown>;
  const loopFields: Record<string, unknown> = {};
  for (const name of LOOP_FIELDS) loopFields[name] = innerFields[name];
  const keys = [...inner.keys];
  const call = inner.call ? { ...inner.call } : undefined;
  const machine = loop.machine as unknown as MachineInside;
  const events = [...machine.events];
  const clock = machine.clock;
  const keyCount = machine.keyCount;
  return () => {
    cpu.memory.set(memory);
    cpu.r.set(registers);
    cpu.s.set(segments);
    Object.assign(cpuFields, fields);
    Object.assign(innerFields, loopFields);
    inner.keys.splice(0, inner.keys.length, ...keys);
    inner.call = call ? { ...call } : undefined;
    machine.events.splice(0, machine.events.length, ...events);
    machine.clock = clock;
    machine.keyCount = keyCount;
  };
}

export function buildWalk(data: GameData, files: FileSource, setup: WalkSetup): WalkOracle {
  const start = data.startParty.dos!;
  const letter = String.fromCharCode(97 + setup.letter);
  let draws: number[] = [];
  let next = 0;
  let asked: number[] = [];
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: setup.letter,
    map: files.read(`dmap${letter}.src`).slice(0, GRID_SIZE * GRID_SIZE),
    extras: files.read(`hardata${letter}.src`),
    settings: files.read(setup.letter === 0 ? 'ddata.src' : `ddat${letter}.src`),
    records: start.characters.slice(0, setup.party).map((character) => character.record.slice()),
    header: start.header,
    random: (most) => {
      asked.push(most);
      return (draws[next++] ?? 0) % (most + 1);
    },
    files,
    entry: { columns: [setup.column], rows: [setup.row], facing: [setup.facing] },
    inline: setup.inline ?? false,
  });
  const cpu = loop.machine.cpu;
  const characters = observeCharacters(loop);
  answerChoices(loop);
  emulateVideo(loop);
  loop.start();
  loop.press(KEY_A);
  loop.snapshot();
  const routines: number[] = [];
  const entries = new Map<number, number>();
  for (let routine = 0; routine < ROUTINES; routine++) {
    const { segment, offset } = loop.machine.handler(routine);
    const at = cpu.physical(segment, offset);
    if (!entries.has(at)) entries.set(at, routine);
  }
  for (const [at, routine] of entries)
    cpu.hooks.set(at, () => {
      routines.push(routine);
    });
  const trail = (): Uint8Array => {
    const at = cpu.read16(SEGMENT, TRAIL_POINTER);
    return Uint8Array.from({ length: GRID_SIZE * GRID_SIZE }, (_, k) => cpu.read8(SEGMENT, at + k));
  };
  const frame = (texts: string[] = []): WalkFrame => {
    const active = cpu.read8(SEGMENT, 0x6deb);
    const record = loop.machine.record(active);
    const map = loop.machine.map();
    const occupied: number[] = [];
    const tiles = new Uint8Array(map.length);
    map.forEach((value, cell) => {
      tiles[cell] = value & 0x7f;
      if ((value & OCCUPIED) !== 0 && cell !== record[ROW_AT] * GRID_SIZE + record[COLUMN_AT]) occupied.push(cell);
    });
    return {
      active,
      column: record[COLUMN_AT],
      row: record[ROW_AT],
      facing: record[FACING_AT],
      life: record[LIFE_AT],
      clock: [0, 1, 2, 3].map((k) => cpu.read8(SEGMENT, CLOCK_AT + k)),
      tiles,
      settings: loop.settings().slice(0, AREA_BYTES),
      occupied,
      records: start.characters.slice(0, setup.party).map((_, k) => loop.machine.record(k)),
      trail: trail(),
      texts,
      routines: [...routines],
      asked: [...asked],
      light: {
        word: cpu.read16(SEGMENT, 0x8bcc),
        foxfire: cpu.read16(SEGMENT, 0x8bca) !== 0,
        unknown: Array.from({ length: 8 }, (_, k) => cpu.read8(SEGMENT, 0x8c54 + k)),
      },
    };
  };
  return {
    loop,
    canon: canonicalRoutines(loop),
    frame: () => frame(),
    press: (key, list = []) => {
      draws = list;
      next = 0;
      asked = [];
      routines.length = 0;
      loop.snapshot();
      loop.press(key);
      return frame(clean(loop.snapshot()));
    },
    characters,
    restorer: () => captureLoop(loop),
  };
}
