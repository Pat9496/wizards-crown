import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { FIGHT_LOOP, liftBoardLoop, runBoardLoop, type BoardLoopScripts } from '../src/game/dungeon/boardFight.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const STACK_FLOOR = 0xe800;
const FULL = Boolean(process.env.WC_PARITY_FULL);
const FIGHT_CASES = FULL ? 48 : 8;
const KEYS_PER_FIGHT = FULL ? 1500 : 600;
const STEP_LIMIT = 400_000_000;
const FORCING = ['nothing forced', 'monsters down at the start', 'party down at the start', 'two of three monsters down at the start'];
const NATURAL_FIGHTS = FULL ? 160 : 24;
const NATURAL_KEYS = 700;
const NATURAL_KINDS = [0, 1, 2, 3, 5, 8, 10, 15, 20, 30, 40, 50];
const NATURAL_STRENGTHS = [255, 255, 255, 60, 12, 4, 255, 30];
const NEIGHBOURS: [number, number][] = [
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
const WATCHED: Record<string, number> = { attack: 0xc13b, flee: 0x7b60, screen: 0x4306, pickup: 0x5430, give: 0x5568 };
const EXITS: Record<string, number> = { turn: 0x6aea, sides: 0x6af3, round: 0x6b30, stalemate: 0x6b37 };
const IN_DUNGEON = 0x7311;
const OBJECTS = 0;
const MONSTER_OBJECTS = 32;
const OBJECT_SIZE = 4;
const VIEW_TABLE = 0x7b86;
const GROUP_SETUP = 0x12ae8;
const KEY_S = 0x73;
const KEY_Q = 0x71;
const KEY_TURN = 0x3e;
const KEY_ATTACK = 0x61;
const RECORD_SLOT = 0x52;
const LIFE_MAXIMUM = 24;
const LIFE_CURRENT = 25;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_N = 0x6e;
const KEY_Y = 0x79;
const SCREEN_KEYS = [0x75, 0x65, 0x64, 0x74, 0x72, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x61, 0x62, 0x63, 0x79, 0x6e, 0x0d];
const KEY_X = 0x78;
const KEY_R = 0x72;
const MOVE_KEYS = [0x31, 0x32, 0x33, 0x34, 0x36, 0x37, 0x38, 0x39];
const FIGHT_KEYS = [
  0x71, 0x71, 0x71, 0x71, 0x71, 0x71, 0x61, 0x61, 0x61, 0x6b, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x79, 0x6e, 0x0d, 0x20,
  0x3c, 0x3e, 0x64, 0x67, 0x63, 0x73, 0x74, 0x77,
];
const PARTY_SIZES = [1, 2, 3, 5, 8, 4, 6, 7];
const FLEEING_SIZES = [1, 2, 1, 3];
const STRENGTHS = [255, 2, 8, 255, 40, 120, 255, 4];
const FIGHTERS = 0x7c58;
const FIGHTER_SIZE = 50;
const FIGHTER_STATE = 3;
const DOWN = 0x80;
const FIRST_MONSTER = 8;
const FIGHTER_SLOTS = 32;
const ATTACK_KEYS = [0x61, 0x61, 0x61, 0x61, 0x6b, 0x6b, 0x31, 0x32, 0x33, 0x34, 0x36, 0x37, 0x38, 0x39, 0x79, 0x0d, 0x71];
const POSITIONS: [number, number][] = [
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
const ITEMS = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function inRange(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => next() % (most + 1);
}

interface Snap {
  memory: Uint8Array;
  sp: number;
  stack: number;
  events: number;
  draws: number;
  keys: number;
}

interface Sample {
  entry: Snap;
  exit: Snap | undefined;
  bp: number;
  ret: [number, number];
}

interface Fight {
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
}

describe.skipIf(!findImages().dos)('the whole board fight loop against the DOS program, inside the dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const lifted: BoardLoopScripts | undefined = dos
    ? liftBoardLoop(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;
  const entryAddress = FIGHT_LOOP.segment * 16 + FIGHT_LOOP.offset;

  const fight = (seed: number, natural = false): Fight => {
    const next = sequence(seed * 97 + 5);
    const fleeing = natural && seed % 3 === 0;
    const size = fleeing
      ? FLEEING_SIZES[Math.floor(seed / 3) % FLEEING_SIZES.length]
      : PARTY_SIZES[Math.floor(seed / 4) % PARTY_SIZES.length];
    const strength = natural ? NATURAL_STRENGTHS[seed % NATURAL_STRENGTHS.length] : STRENGTHS[Math.floor(seed / 4) % STRENGTHS.length];
    const forced = natural ? 0 : seed % 4;
    const browsing = natural && !fleeing && (seed >> 3) % 3 === 0;
    let browse = 0;
    const alphabet = seed % 3 === 0 ? ATTACK_KEYS : FIGHT_KEYS;
    const [column, row] = POSITIONS[(seed * 7) % POSITIONS.length];
    const characters = start!.characters.slice(0, size);
    const header = start!.header.slice();
    header[0] = size;
    const random = inRange(seed + 1000);
    const draws: Draw[] = [];
    const loop = new DungeonLoop({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src').slice(0, 900),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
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
      files: dos!,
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
    cpu.landings.set(entryAddress, (c) => {
      if (sample) return;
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
      for (let k = 0; k < NATURAL_KEYS && !sample?.exit; k++) {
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
    };
  };

  const differs = (a: Uint8Array, b: Uint8Array, stack: number): number => {
    const low = (stack - DS_BASE) & 0xffff;
    for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= low + 0x40) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
    return -1;
  };

  it('lifts the fight loop', () => {
    expect(lifted!.failures).toEqual({});
  }, 600_000);

  interface Tally {
    fights: number;
    started: number;
    finished: number;
    returned: number;
    declined: number;
    parties: Set<number>;
    draws: number;
    keys: number;
    texts: number;
    keysPressed: number;
    outcomes: Map<string, number>;
    reasons: Map<string, number>;
    started_by: Map<string, number>;
    visits: Map<string, number>;
    exits: Map<string, number>;
    modes: Map<string, number>;
    mismatches: string[];
  }

  const newTally = (): Tally => ({
    fights: 0,
    started: 0,
    finished: 0,
    returned: 0,
    declined: 0,
    parties: new Set<number>(),
    draws: 0,
    keys: 0,
    texts: 0,
    keysPressed: 0,
    outcomes: new Map<string, number>(),
    reasons: new Map<string, number>(),
    started_by: new Map<string, number>(),
    visits: new Map<string, number>(),
    exits: new Map<string, number>(),
    modes: new Map<string, number>(),
    mismatches: [],
  });

  const count = (map: Map<string, number>, key: string): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const compare = (seed: number, result: Fight, tally: Tally): void => {
    const { mismatches } = tally;
    tally.fights++;
    if (result.natural) count(tally.modes, `${result.mode}: ${result.outcome}`);
    if (!result.sample) return;
    tally.started++;
    for (const [name, times] of Object.entries(result.visits)) tally.visits.set(name, (tally.visits.get(name) ?? 0) + times);
    count(tally.started_by, result.natural ? 'natural' : FORCING[result.forced]);
    const { entry, exit } = result.sample;
    if (exit === undefined) return;
    tally.finished++;
    count(tally.exits, `${result.outcome}: ${result.exitPath}`);
    const copy = entry.memory.slice();
    const log: Event[] = [];
    const taken = result.draws.slice(entry.draws, exit.draws);
    const keys = result.keys.slice(entry.keys, exit.keys);
    let drawn = 0;
    let pressed = 0;
    const host: Host = {
      memory: copy,
      base: DS_BASE,
      stackBase: entry.stack,
      stepLimit: STEP_LIMIT,
      events: log,
      random: (most) => {
        const [asked, value] = taken[drawn++] ?? [-1, 0];
        if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
        return value;
      },
      ask: () => {
        const key = keys[pressed++] ?? 0;
        return key === KEY_Y || key === (KEY_Y & ~0x20);
      },
      key: () => keys[pressed++] ?? 0,
      paint: (offset, value) => {
        copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
      },
      randomItem: () => {
        throw new ScriptError('A random item is left to the host');
      },
    };
    try {
      runBoardLoop(lifted!, host, entry.sp, result.sample.bp, result.sample.ret);
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      tally.declined++;
      count(tally.reasons, error.message);
      return;
    }
    tally.returned++;
    tally.parties.add(result.characters);
    tally.draws += taken.length;
    tally.keys += keys.length;
    count(tally.outcomes, result.natural ? result.outcome : `${FORCING[result.forced]}, ${keys.length > 0 ? 'with keys' : 'no keys read'}`);
    const expected = result.events.slice(entry.events, exit.events).filter((_, k) => !result.waits.has(entry.events + k));
    const where = differs(exit.memory, copy, exit.sp + exit.stack);
    if (where >= 0)
      mismatches.push(
        `seed ${seed}: memory differs at 0x${where.toString(16)} (program ${exit.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
      );
    if (JSON.stringify(log) !== JSON.stringify(expected)) {
      let at = 0;
      while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
      mismatches.push(
        `seed ${seed}: events differ at ${at} of ${log.length}/${expected.length}: engine ${JSON.stringify(log[at])} program ${JSON.stringify(expected[at])}`,
      );
    }
    if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
    if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
    tally.texts += log.filter((event) => event.kind === 'text').length;
  };

  const report = (label: string, tally: Tally): void => {
    console.log(
      `${label}: ${tally.fights} played, ${tally.started} reached the loop, ${tally.finished} finished, ${tally.returned} returned in the engine, ${tally.declined} declined, parties ${[...tally.parties].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, reached the loop by mode ${JSON.stringify([...tally.started_by])}, finished by outcome ${JSON.stringify([...tally.outcomes])}, visits ${JSON.stringify([...tally.visits])}, exits ${JSON.stringify([...tally.exits])}, modes ${JSON.stringify([...tally.modes].sort())}, reasons ${JSON.stringify([...tally.reasons])}`,
    );
  };

  it('plays whole board fights like the engine, from the state at the loop entry to its return', () => {
    const tally = newTally();
    for (let seed = 1; seed <= FIGHT_CASES && tally.mismatches.length < 8; seed++) compare(seed, fight(seed), tally);
    report('board fights, random keys', tally);
    expect(tally.mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
  }, 3_600_000);

  it('plays natural board fights to a win or a loss like the engine', () => {
    const tally = newTally();
    for (let seed = 1; seed <= NATURAL_FIGHTS && tally.mismatches.length < 8; seed++) compare(seed, fight(seed, true), tally);
    report('natural board fights', tally);
    expect(tally.mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
    expect(tally.declined).toBe(0);
    if (FULL) for (const outcome of ['won', 'lost', 'fled']) expect(tally.outcomes.get(outcome) ?? 0).toBeGreaterThanOrEqual(10);
  }, 3_600_000);
});
