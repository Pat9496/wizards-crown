import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { liftBoardTurn, runBoardTurn, TURN_ENTRY, type BoardTurnScripts } from '../src/game/dungeon/boardFight.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const STACK_FLOOR = 0xe800;
const FIGHT_CASES = process.env.WC_PARITY_FULL ? 24 : 3;
const KEYS_PER_FIGHT = process.env.WC_PARITY_FULL ? 400 : 120;
const TURNS_PER_FIGHT = process.env.WC_PARITY_FULL ? 24 : 6;
const RECORD_SLOT = 0x52;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_N = 0x6e;
const KEY_Y = 0x79;
const FIGHT_KEYS = [0x0d, 0x31, 0x32, 0x78, 0x79, 0x20, 0x61, 0x6e, 0x38, 0x6b, 0x69, 0x6a, 0x6c, 0x1b, 0x66, 0x63, 0x73, 0x74];
const PARTY_SIZES = [1, 2, 3, 5, 8, 4, 6, 7];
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
  argument: number;
}

interface Sample {
  entry: Snap;
  exit: Snap | undefined;
  bp: number;
  ret: [number, number];
}

interface Fight {
  samples: Sample[];
  draws: Draw[];
  keys: number[];
  events: Event[];
  waits: Set<number>;
  characters: number;
}

describe.skipIf(!findImages().dos)('the board fight turn function against the DOS program, inside the dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const lifted: BoardTurnScripts | undefined = dos
    ? liftBoardTurn(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;
  const turn = TURN_ENTRY.segment * 16 + TURN_ENTRY.offset;

  const fight = (seed: number): Fight => {
    const next = sequence(seed * 97 + 5);
    const size = PARTY_SIZES[seed % PARTY_SIZES.length];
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
        record[24] = 255;
        record[25] = 255;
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
    const samples: Sample[] = [];
    const snap = (argument: number, sp: number): Snap => ({
      memory: cpu.memory.slice(),
      sp,
      stack: cpu.s[2] * 16,
      events: loop.machine.events.length,
      draws: draws.length,
      keys: loop.keyLog!.length,
      argument,
    });
    const arm = (): void => {
      if (samples.length >= TURNS_PER_FIGHT) return;
      cpu.landings.set(turn, (c) => {
        const sp = c.r[4];
        const sample: Sample = {
          entry: snap(c.read16(c.s[2], sp + 4), sp),
          exit: undefined,
          bp: c.r[5],
          ret: [c.read16(c.s[2], sp), c.read16(c.s[2], sp + 2)],
        };
        samples.push(sample);
        const back = c.physical(sample.ret[1], sample.ret[0]);
        c.landings.set(back, () => {
          sample.exit = snap(sample.entry.argument, sp);
          arm();
        });
      });
    };
    arm();
    loop.press(KEY_F);
    loop.press(KEY_N);
    const keys = sequence(seed * 131 + 9);
    for (let k = 0; k < KEYS_PER_FIGHT && samples.length < TURNS_PER_FIGHT; k++) {
      try {
        loop.press(FIGHT_KEYS[keys() % FIGHT_KEYS.length]);
      } catch {
        break;
      }
    }
    return { samples, draws, keys: loop.keyLog, events: loop.machine.events, waits: new Set(loop.waitLog), characters: size };
  };

  const differs = (a: Uint8Array, b: Uint8Array, stack: number): number => {
    const low = (stack - DS_BASE) & 0xffff;
    for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= low + 0x40) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
    return -1;
  };

  it('lifts the turn function and the fight loop', () => {
    expect(lifted!.failures).toEqual({});
  }, 600_000);

  it('plays the turns of real board fights like the engine, from the state at their entry to their return', () => {
    const mismatches: string[] = [];
    const reasons = new Map<string, number>();
    const tally = { turns: 0, returned: 0, declined: 0, characters: new Set<number>(), draws: 0, keys: 0, texts: 0 };
    for (let seed = 1; seed <= FIGHT_CASES; seed++) {
      const result = fight(seed);
      for (const sample of result.samples) {
        if (sample.exit === undefined) continue;
        tally.turns++;
        const { entry, exit } = sample;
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
          stepLimit: 3_000_000,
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
          runBoardTurn(lifted!, host, entry.argument, entry.sp, sample.bp, sample.ret);
        } catch (error) {
          if (!(error instanceof ScriptError)) throw error;
          tally.declined++;
          reasons.set(error.message, (reasons.get(error.message) ?? 0) + 1);
          continue;
        }
        tally.returned++;
        tally.characters.add(result.characters);
        tally.draws += taken.length;
        tally.keys += keys.length;
        const expected = result.events.slice(entry.events, exit.events).filter((_, k) => !result.waits.has(entry.events + k));
        const where = differs(exit.memory, copy, exit.sp + exit.stack);
        if (where >= 0)
          mismatches.push(
            `seed ${seed} turn ${entry.argument}: memory differs at 0x${where.toString(16)} (program ${exit.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
          );
        if (JSON.stringify(log) !== JSON.stringify(expected)) {
          let at = 0;
          while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
          mismatches.push(
            `seed ${seed} turn ${entry.argument}: events differ at ${at} of ${log.length}/${expected.length}: engine ${JSON.stringify(log[at])} program ${JSON.stringify(expected[at])}`,
          );
        }
        if (drawn !== taken.length) mismatches.push(`seed ${seed} turn ${entry.argument}: ${drawn} draws against ${taken.length}`);
        if (pressed !== keys.length) mismatches.push(`seed ${seed} turn ${entry.argument}: ${pressed} keys against ${keys.length}`);
        tally.texts += log.filter((event) => event.kind === 'text').length;
        if (mismatches.length >= 8) break;
      }
      if (mismatches.length >= 8) break;
    }
    console.log(
      `board turns: ${tally.turns} captured, ${tally.returned} returned in the engine, ${tally.declined} declined, parties ${[...tally.characters].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, reasons ${JSON.stringify([...reasons])}`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
  }, 1_800_000);
});
