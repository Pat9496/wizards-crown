import { BLOCKING_TILES } from '../../src/game/board.ts';
import { GRID_SIZE } from '../../src/game/model.ts';
import { DungeonLoop } from '../../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES, type Event } from '../../src/game/dungeonMachine.ts';
import type { Cpu } from '../../src/game/cpu86.ts';
import { FIGHT_LOOP } from '../../src/game/dungeon/boardFight.ts';
import type { DataSegment } from '../../src/game/dungeon/routines/library.ts';
import type { GameImages } from '../../src/data/files.ts';
import type { loadGameData } from '../../src/data/load.ts';

export const DS_BASE = 0x2225 * 16;
export const SEGMENT_SIZE = 0x10000;
export const VIDEO_BASE = 0xb8000;
export const STACK_FLOOR = 0xe800;
export const ENTRY_ADDRESS = FIGHT_LOOP.segment * 16 + FIGHT_LOOP.offset;
export const FULL = Boolean(process.env.WC_PARITY_FULL);
export const FIGHT_CASES = FULL ? 48 : 8;
export const KEYS_PER_FIGHT = FULL ? 1500 : 600;
export const STEP_LIMIT = 400_000_000;
export const FORCING = [
  'nothing forced',
  'monsters down at the start',
  'party down at the start',
  'two of three monsters down at the start',
];
export const NATURAL_FIGHTS = FULL ? 160 : 24;
export const NATURAL_KEYS = 700;
export const NATURAL_KINDS = [0, 1, 2, 3, 5, 8, 10, 15, 20, 30, 40, 50];
export const NATURAL_STRENGTHS = [255, 255, 255, 60, 12, 4, 255, 30];
export const NEIGHBOURS: [number, number][] = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
  [1, -1],
  [-1, 1],
  [1, 1],
  [-1, -1],
  [0, -2],
  [2, 0],
  [0, 2],
  [-2, 0],
];
export const WATCHED: Record<string, number> = { attack: 0xc13b, flee: 0x7b60, screen: 0x4306, pickup: 0x5430, give: 0x5568 };
export const EXITS: Record<string, number> = { turn: 0x6aea, sides: 0x6af3, round: 0x6b30, stalemate: 0x6b37 };
export const IN_DUNGEON = 0x7311;
export const OBJECTS = 0;
export const MONSTER_OBJECTS = 32;
export const OBJECT_SIZE = 4;
export const VIEW_TABLE = 0x7b86;
export const GROUP_SETUP = 0x12ae8;
export const KEY_S = 0x73;
export const KEY_Q = 0x71;
export const KEY_TURN = 0x3e;
export const KEY_ATTACK = 0x61;
export const RECORD_SLOT = 0x52;
export const LIFE_MAXIMUM = 24;
export const LIFE_CURRENT = 25;
export const KEY_A = 0x61;
export const KEY_F = 0x66;
export const KEY_N = 0x6e;
export const KEY_Y = 0x79;
export const SCREEN_KEYS = [
  0x75, 0x65, 0x64, 0x74, 0x72, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x61, 0x62, 0x63, 0x79, 0x6e, 0x0d,
];
export const KEY_X = 0x78;
export const KEY_R = 0x72;
export const MOVE_KEYS = [0x31, 0x32, 0x33, 0x34, 0x36, 0x37, 0x38, 0x39];
export const FIGHT_KEYS = [
  0x71, 0x71, 0x71, 0x71, 0x71, 0x71, 0x61, 0x61, 0x61, 0x6b, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x79, 0x6e, 0x0d, 0x20,
  0x3c, 0x3e, 0x64, 0x67, 0x63, 0x73, 0x74, 0x77,
];
export const PARTY_SIZES = [1, 2, 3, 5, 8, 4, 6, 7];
export const FLEEING_SIZES = [1, 2, 1, 3];
export const STRENGTHS = [255, 2, 8, 255, 40, 120, 255, 4];
export const FIGHTERS = 0x7c58;
export const FIGHTER_SIZE = 50;
export const FIGHTER_STATE = 3;
export const DOWN = 0x80;
export const FIRST_MONSTER = 8;
export const FIGHTER_SLOTS = 32;
export const ATTACK_KEYS = [0x61, 0x61, 0x61, 0x61, 0x6b, 0x6b, 0x31, 0x32, 0x33, 0x34, 0x36, 0x37, 0x38, 0x39, 0x79, 0x0d, 0x71];
export const POSITIONS: [number, number][] = [
  [11, 4],
  [6, 5],
  [26, 7],
  [25, 8],
  [27, 8],
  [9, 9],
  [12, 12],
  [4, 14],
  [7, 14],
  [11, 15],
  [4, 16],
  [8, 17],
  [11, 18],
  [7, 21],
  [13, 21],
  [4, 22],
  [7, 24],
  [9, 24],
  [12, 25],
  [4, 26],
  [6, 26],
  [8, 26],
  [12, 26],
  [10, 28],
];
export const ITEMS = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];

export type Draw = [number, number];

export interface Plan {
  natural: boolean;
  fleeing: boolean;
  forced: number;
}

export interface FightContext {
  dos: NonNullable<GameImages['dos']>;
  start: NonNullable<ReturnType<typeof loadGameData>['startParty']['dos']>;
  exe: Uint8Array;
  places?: (letter: number) => [number, number][];
  keys?: number;
}

export interface Instrumentation {
  cpu: Cpu;
  loop: DungeonLoop;
  draws: Draw[];
  snap: (sp: number) => Snap;
  plan: Plan;
}

export type Instrument = (api: Instrumentation) => void;

export function tweakLoopEntry(memory: Uint8Array, plan: Plan): void {
  const { natural, fleeing, forced } = plan;
  const c = { memory };
  if (fleeing) c.memory[DS_BASE + IN_DUNGEON] = 0;
  const table = DS_BASE + (c.memory[DS_BASE + VIEW_TABLE] | (c.memory[DS_BASE + VIEW_TABLE + 1] << 8));
  for (let slot = 0; slot < FIGHTER_SLOTS; slot++) {
    const at = DS_BASE + FIGHTERS + slot * FIGHTER_SIZE;
    const monster = slot >= FIRST_MONSTER;
    if (c.memory[at + 3] === 0) continue;
    if (natural) {
      if (fleeing && !monster) c.memory[at + 1] = 0;
      const object = DS_BASE + (monster ? MONSTER_OBJECTS + (slot - FIRST_MONSTER) * OBJECT_SIZE : OBJECTS + slot * OBJECT_SIZE);
      c.memory[object] = c.memory[at + 1];
      c.memory[object + 1] = c.memory[at + 2];
      c.memory[table + slot * OBJECT_SIZE] = c.memory[at + 1];
      c.memory[table + slot * OBJECT_SIZE + 1] = c.memory[at + 2];
      continue;
    }
    const down = (forced === 1 && monster) || (forced === 2 && !monster) || (forced === 3 && monster && slot % 3 !== 0);
    if (down) c.memory[at + FIGHTER_STATE] = DOWN;
  }
}

export function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

export function inRange(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => next() % (most + 1);
}

export interface Snap {
  memory: Uint8Array;
  sp: number;
  stack: number;
  events: number;
  draws: number;
  keys: number;
}

export interface Sample {
  entry: Snap;
  exit: Snap | undefined;
  bp: number;
  ret: [number, number];
}

export interface Fight {
  natural: boolean;
  outcome: string;
  sample: Sample | undefined;
  draws: Draw[];
  keys: number[];
  events: Event[];
  waits: Set<number>;
  characters: number;
  strength: number;
  pressed: number;
  forced: number;
  visits: Record<string, number>;
  exitPath: string;
  mode: string;
  loop: DungeonLoop;
  plan: Plan;
}

const FIGHT_SQUARE = 10;
const LAYER_TYPE_BASE = 160;
const ROUTINE_KINDS = 256;

export function fightPlaces(data: ReturnType<typeof loadGameData>, dos: FightContext['dos'], letter: number): [number, number][] {
  const map = dos.read(`dmap${String.fromCharCode(97 + letter)}.src`);
  const extras = data.dungeons[letter].extras.dos!;
  const settings = data.dungeons[letter].settings.dos!;
  const places: [number, number][] = [];
  for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
    const x = cell % GRID_SIZE;
    const y = Math.floor(cell / GRID_SIZE);
    if (y + 1 >= GRID_SIZE) continue;
    const routine = settings[LAYER_TYPE_BASE + extras.layers[0][cell]];
    if (extras.records[ROUTINE_KINDS + routine] !== FIGHT_SQUARE) continue;
    if (BLOCKING_TILES.has(map[(y + 1) * GRID_SIZE + x] & 0x3f)) continue;
    places.push([x, y + 1]);
  }
  return places;
}

export function playFight(ctx: FightContext, seed: number, natural = false, instrument?: Instrument, letter = 0): Fight {
  const { dos, start, exe } = ctx;
  const next = sequence(seed * 97 + 5);
  const fleeing = natural && seed % 3 === 0;
  const size = fleeing
    ? FLEEING_SIZES[Math.floor(seed / 3) % FLEEING_SIZES.length]
    : PARTY_SIZES[Math.floor(seed / 4) % PARTY_SIZES.length];
  const strength = natural ? NATURAL_STRENGTHS[seed % NATURAL_STRENGTHS.length] : STRENGTHS[Math.floor(seed / 4) % STRENGTHS.length];
  const forced = natural ? 0 : seed % 4;
  const plan: Plan = { natural, fleeing, forced };
  const browsing = natural && !fleeing && (seed >> 3) % 3 === 0;
  let browse = 0;
  const alphabet = seed % 3 === 0 ? ATTACK_KEYS : FIGHT_KEYS;
  const squares = letter === 0 || !ctx.places ? POSITIONS : ctx.places(letter);
  const [column, row] = squares[(seed * 7) % squares.length];
  const name = String.fromCharCode(97 + letter);
  const characters = start.characters.slice(0, size);
  const header = start.header.slice();
  header[0] = size;
  const random = inRange(seed + 1000);
  const draws: Draw[] = [];
  const loop = new DungeonLoop({
    exe: exe,
    letter,
    map: dos.read(`dmap${name}.src`).slice(0, 900),
    extras: dos.read(`hardata${name}.src`),
    settings: dos.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
    records: characters.map((c) => {
      const record = c.record.slice();
      record[LIFE_MAXIMUM] = strength;
      record[LIFE_CURRENT] = strength;
      for (let slot = 0; slot < 10; slot++) {
        const at = RECORD_SLOT + slot * 8;
        record[at] = ITEMS[next() % ITEMS.length];
        record[at + 6] = next() % 5;
        record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
      }
      return record;
    }),
    header,
    random: (most) => {
      const value = random(most);
      draws.push([most, value]);
      return value;
    },
    files: dos,
    entry: { columns: characters.map(() => column), rows: characters.map(() => row), facing: characters.map(() => 0) },
    inline: true,
  });
  loop.keyLog = [];
  loop.waitLog = [];
  loop.start();
  loop.snapshot();
  loop.press(KEY_A);
  const cpu = loop.machine.cpu;
  cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
    const most = c.farArgument(0);
    const value = random(most);
    draws.push([most, value]);
    c.r[0] = value;
  });
  let sample: Sample | undefined;
  const groupKinds: number[] = [];
  const groupCounts: number[] = [];
  const places: [number, number][] = [];
  if (natural) {
    groupKinds.push(NATURAL_KINDS[next() % NATURAL_KINDS.length]);
    if (next() % 2 === 0) groupKinds.push(NATURAL_KINDS[next() % NATURAL_KINDS.length]);
    for (let k = 0; k < groupKinds.length; k++) groupCounts.push(1 + (next() % 3));
    const offset = next() % NEIGHBOURS.length;
    const total = groupCounts.reduce((a, b) => a + b, 0);
    for (let k = 0; k < total; k++) {
      const [dx, dy] = NEIGHBOURS[(offset + k) % NEIGHBOURS.length];
      places.push([column + dx, row + dy]);
    }
    cpu.watches.set(GROUP_SETUP, (c) => {
      const group = DS_BASE + c.argument(0);
      const positions = DS_BASE + c.argument(1);
      for (let k = 0; k < 4; k++) {
        c.memory[group + k] = groupKinds[k] ?? 0xff;
        c.memory[group + 4 + k] = groupCounts[k] ?? 0xff;
      }
      places.forEach(([x, y], k) => {
        c.memory[positions + k] = x;
        c.memory[positions + 24 + k] = y;
      });
    });
  }
  const visits: Record<string, number> = {};
  for (const [name, address] of Object.entries(WATCHED)) {
    if (cpu.watches.has(address)) continue;
    cpu.watches.set(address, () => {
      visits[name] = (visits[name] ?? 0) + 1;
    });
  }
  const path: string[] = [];
  const arm = (name: string, address: number): void => {
    cpu.landings.set(address, (c) => {
      path.push(`${name}=${c.r[0] & 0xffff}`);
      arm(name, address);
    });
  };
  for (const [name, address] of Object.entries(EXITS)) arm(name, address);
  const snap = (sp: number): Snap => ({
    memory: cpu.memory.slice(),
    sp,
    stack: cpu.s[2] * 16,
    events: loop.machine.events.length,
    draws: draws.length,
    keys: loop.keyLog!.length,
  });
  cpu.landings.set(ENTRY_ADDRESS, (c) => {
    if (sample) return;
    tweakLoopEntry(c.memory, plan);
    const sp = c.r[4];
    const taken: Sample = {
      entry: snap(sp),
      exit: undefined,
      bp: c.r[5],
      ret: [c.read16(c.s[2], sp), c.read16(c.s[2], sp + 2)],
    };
    sample = taken;
    c.landings.set(c.physical(taken.ret[1], taken.ret[0]), () => {
      taken.exit ??= snap(sp);
    });
  });
  instrument?.({ cpu, loop, draws, snap, plan });
  loop.press(KEY_F);
  loop.press(KEY_N);
  const keys = sequence(seed * 131 + 9);
  const keysource = sequence(seed * 313 + 7);
  let pressed = 0;
  if (natural) {
    let seen = loop.machine.events.length;
    let last = '';
    let attempts = 0;
    const send = (key: number): void => {
      loop.press(key);
      pressed++;
      last = loop.machine.events
        .slice(seen)
        .map((event) => (event.kind === 'text' ? event.text : ''))
        .join(' ');
      seen = loop.machine.events.length;
      if (last.includes('flee')) visits.asked = (visits.asked ?? 0) + 1;
    };
    for (let k = 0; k < (ctx.keys ?? NATURAL_KEYS) && !sample?.exit; k++) {
      try {
        if (browse > 0) {
          browse--;
          send(browse === 0 ? KEY_X : SCREEN_KEYS[keysource() % SCREEN_KEYS.length]);
        } else if (browsing && k % 9 === 4) {
          send(KEY_R);
          browse = 6 + (keysource() % 6);
        } else if (last.includes('flee')) send(KEY_Y);
        else if (fleeing) send(MOVE_KEYS[k % MOVE_KEYS.length]);
        else if (last.includes('Select a target')) {
          send(KEY_S);
          attempts = 0;
        } else if (last.includes('(y/n)')) send(KEY_N);
        else if (attempts < 7 && attempts % 2 === 0) {
          send(KEY_ATTACK);
          attempts++;
        } else if (attempts < 7) {
          send(KEY_TURN);
          attempts++;
        } else {
          send(KEY_Q);
          attempts = 0;
        }
      } catch {
        break;
      }
    }
  } else
    for (let k = 0; k < KEYS_PER_FIGHT && !sample?.exit; k++) {
      try {
        loop.press(alphabet[keys() % alphabet.length]);
        pressed++;
      } catch {
        break;
      }
    }
  let outcome = 'unfinished';
  if (sample?.exit) {
    let party = 0;
    let monsters = 0;
    for (let slot = 0; slot < FIGHTER_SLOTS; slot++) {
      const at = DS_BASE + FIGHTERS + slot * FIGHTER_SIZE;
      const state = sample.exit.memory[at + FIGHTER_STATE];
      const standing = state >= 1 && state <= 0x7f && sample.exit.memory[at + 0x26] === 0;
      if (standing) {
        if (slot < FIRST_MONSTER) party++;
        else monsters++;
      }
    }
    outcome =
      monsters === 0 && party > 0
        ? 'won'
        : party === 0 && monsters > 0
          ? 'lost'
          : party === 0
            ? 'nobody standing'
            : path[path.length - 1] === 'stalemate=1'
              ? 'nobody left to act'
              : path[path.length - 1] === 'turn=65535' && (visits.asked ?? 0) > 0
                ? 'fled'
                : 'both sides standing';
  }
  return {
    natural,
    outcome,
    sample,
    draws,
    keys: loop.keyLog,
    events: loop.machine.events,
    waits: new Set(loop.waitLog),
    characters: size,
    strength,
    pressed,
    forced,
    visits,
    exitPath: path.slice(-3).join(' '),
    mode: fleeing ? 'fleeing at the edge' : browsing ? 'browsing the item screen' : 'fighting',
    loop,
    plan,
  };
}

export const differs = (a: Uint8Array, b: Uint8Array, stack: number): number => {
  const low = (stack - DS_BASE) & 0xffff;
  for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= low + 0x40) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
};

export function dataView(memory: Uint8Array): DataSegment {
  return {
    read(offset, width) {
      const at = DS_BASE + (offset & 0xffff);
      return width === 1 ? memory[at] : memory[at] | (memory[DS_BASE + ((offset + 1) & 0xffff)] << 8);
    },
    write(offset, width, value) {
      memory[DS_BASE + (offset & 0xffff)] = value & 0xff;
      if (width === 2) memory[DS_BASE + ((offset + 1) & 0xffff)] = (value >> 8) & 0xff;
    },
    paint(offset, value) {
      memory[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
    },
  };
}

export function sparingDifference(a: Uint8Array, b: Uint8Array, stack: number, window: number): number {
  const from = (stack - DS_BASE - window) & 0xffff;
  const to = (stack - DS_BASE + 0x40) & 0xffff;
  for (let k = 0; k < SEGMENT_SIZE; k++) {
    const skipped = from <= to ? k >= from && k < to : k >= from || k < to;
    if (!skipped && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  }
  return -1;
}
