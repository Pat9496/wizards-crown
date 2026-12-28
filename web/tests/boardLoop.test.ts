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
const RECORD_SLOT = 0x52;
const LIFE_MAXIMUM = 24;
const LIFE_CURRENT = 25;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_N = 0x6e;
const KEY_Y = 0x79;
const FIGHT_KEYS = [
  0x71, 0x71, 0x71, 0x71, 0x71, 0x71, 0x61, 0x61, 0x61, 0x6b, 0x31, 0x32, 0x33, 0x34, 0x35, 0x36, 0x37, 0x38, 0x39, 0x79, 0x6e, 0x0d, 0x20,
  0x3c, 0x3e, 0x64, 0x67, 0x63, 0x73, 0x74, 0x77,
];
const PARTY_SIZES = [1, 2, 3, 5, 8, 4, 6, 7];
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
  sample: Sample | undefined;
  draws: Draw[];
  keys: number[];
  events: Event[];
  waits: Set<number>;
  characters: number;
  strength: number;
  pressed: number;
  forced: number;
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

  const fight = (seed: number): Fight => {
    const next = sequence(seed * 97 + 5);
    const size = PARTY_SIZES[Math.floor(seed / 4) % PARTY_SIZES.length];
    const strength = STRENGTHS[Math.floor(seed / 4) % STRENGTHS.length];
    const forced = seed % 4;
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
      for (let slot = 0; slot < FIGHTER_SLOTS; slot++) {
        const at = DS_BASE + FIGHTERS + slot * FIGHTER_SIZE;
        const monster = slot >= FIRST_MONSTER;
        if (c.memory[at + 3] === 0) continue;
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
    let pressed = 0;
    for (let k = 0; k < KEYS_PER_FIGHT && !sample?.exit; k++) {
      try {
        loop.press(alphabet[keys() % alphabet.length]);
        pressed++;
      } catch {
        break;
      }
    }
    return {
      sample,
      draws,
      keys: loop.keyLog,
      events: loop.machine.events,
      waits: new Set(loop.waitLog),
      characters: size,
      strength,
      pressed,
      forced,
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

  it('plays whole board fights like the engine, from the state at the loop entry to its return', () => {
    const mismatches: string[] = [];
    const reasons = new Map<string, number>();
    const outcomes = new Map<string, number>();
    const started = new Map<string, number>();
    const tally = {
      fights: 0,
      started: 0,
      finished: 0,
      returned: 0,
      declined: 0,
      parties: new Set<number>(),
      draws: 0,
      keys: 0,
      texts: 0,
    };
    for (let seed = 1; seed <= FIGHT_CASES; seed++) {
      const result = fight(seed);
      tally.fights++;
      if (!result.sample) continue;
      tally.started++;
      const mode = `${FORCING[result.forced]}`;
      started.set(mode, (started.get(mode) ?? 0) + 1);
      const { entry, exit } = result.sample;
      if (exit === undefined) continue;
      tally.finished++;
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
        reasons.set(error.message, (reasons.get(error.message) ?? 0) + 1);
        continue;
      }
      tally.returned++;
      tally.parties.add(result.characters);
      tally.draws += taken.length;
      tally.keys += keys.length;
      const outcome = `${FORCING[result.forced]}, ${result.keys.slice(entry.keys, exit.keys).length > 0 ? 'with keys' : 'no keys read'}`;
      outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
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
      if (mismatches.length >= 8) break;
    }
    console.log(
      `board fights: ${tally.fights} played, ${tally.started} reached the loop, ${tally.finished} finished, ${tally.returned} returned in the engine, ${tally.declined} declined, parties ${[...tally.parties].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, reached the loop by mode ${JSON.stringify([...started])}, finished by mode and keys ${JSON.stringify([...outcomes])}, reasons ${JSON.stringify([...reasons])}`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
  }, 3_600_000);
});
