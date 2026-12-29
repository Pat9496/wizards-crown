import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { Cpu, CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { liftRewards, REWARD_ENTRIES, runReward, type RewardEntry, type RewardScripts } from '../src/game/dungeon/fightRewards.ts';
import { giveCoins, type DataSegment } from '../src/game/dungeon/routines/library.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const LOOP_CASES = process.env.WC_PARITY_FULL ? 24 : 6;
const RECORD_SIZE = 162;
const PARTY_BASE = 0x6df7;
const FIGHTERS = 0x7c58;
const FIGHTER_SIZE = 50;
const MONSTER_TABLE_POINTER = 0x7c56;
const MONSTER_TABLE = 0x9400;
const MONSTER_SIZE = 56;
const MONSTER_KINDS = 8;
const PARTY_COUNT = 0x6de0;
const LOOT_COUNT = 0x8b2c;
const LOOT_INDEX = 0x8b2e;
const LOOT_LIST = 0x832c;
const LOSS_FLAG = 0x6df3;
const COUNTER_INDEX = 0x6de9;
const COUNTER_SOURCE = 0x6df6;
const VIDEO_MODE = 0x20d8;
const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const DOS_FLAGS = 0x6d0b;
const READ_KEY = 0x6724;
const RANDOM_ITEM = 0x17435;
const CODE_SEGMENT = 0x15ce;
const PAUSE = 0xfef4;
const STEP_ENTRY = 0x15f38;
const STEP_LIMIT = 5_000_000;
const STACK_FLOOR = 0xe800;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_A = 0x61;
const COIN_BYTE = 0x25;
const GEAR_BYTE = 0x23;
const SLOT_BYTE = 0x52;
const EXPERIENCE_BYTE = 0x1a;

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function view(memory: Uint8Array): DataSegment {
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

function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function stackSparingDifference(a: Uint8Array, b: Uint8Array, stack: number): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= stack) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

function randomSource(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => {
    const roll = next();
    return roll % 16 === 0 ? roll & 0xffff : roll % (most + 1);
  };
}

function keySource(seed: number): () => number {
  const next = sequence(seed * 31 + 7);
  return () => next() & 0xff;
}

const ITEM_CHOICES = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];
const FLAG_CHOICES = [1, 1, 1, 0, 0, 255, 2, 0x80, 0x81, 7];
const AMOUNT_CHOICES = [0, 1, 7, 50, 99, 100, 150, 199, 200, 255];

const PUSH_CS = 0x0e;

function calledNear(c: Cpu): boolean {
  return c.read8(c.s[1], (c.ip - 4) & 0xffff) === PUSH_CS && c.read16(c.s[2], c.r[4]) === c.s[1];
}

interface Context {
  memory: Uint8Array;
  host: Host;
  entry: number;
  bp: number;
  ret: readonly [number, number];
}

function frameDifference(a: Uint8Array, b: Uint8Array, stackBase: number, entry: number, size: number, count: number): number {
  const low = (entry - size) & 0xffff;
  const high = entry + RETURN_BYTES + 2 * count;
  for (let k = low; k < high; k++) if (a[stackBase + k] !== b[stackBase + k]) return k;
  return -1;
}

interface Outcome {
  ax: number;
  over: boolean;
  frame?: number;
}

const RETURN_BYTES = 4;

describe.skipIf(!findImages().dos)('the reward step after a fight against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const lifted: RewardScripts | undefined = dos
    ? liftRewards(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name) => dos.read(name),
      )
    : undefined;

  const build = (): DungeonMachine => {
    const records = start!.characters.map((c) => c.record);
    return new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records,
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
  };

  const arrange = (m: DungeonMachine, next: () => number): void => {
    const ds = view(m.cpu.memory);
    for (let c = 0; c < 8; c++) {
      const base = PARTY_BASE + c * RECORD_SIZE;
      ds.write(base + 0x1f, 1, [0, 1, 1, 1, 2, 3, 5][next() % 7]);
      ds.write(base + GEAR_BYTE, 1, next() & 0xff);
      for (let k = 0; k < 4; k++) ds.write(base + COIN_BYTE + k, 1, next() % 4 === 0 ? 0 : next() & 0xff);
      for (let k = 0x0f; k < 0x2a; k++)
        if (k !== 0x1f && (k < COIN_BYTE || k > COIN_BYTE + 3) && k !== GEAR_BYTE) ds.write(base + k, 1, next() & 0xff);
      for (let slot = 0; slot < 10; slot++) {
        const at = base + SLOT_BYTE + slot * 8;
        const roll = next();
        ds.write(at, 1, ITEM_CHOICES[roll % ITEM_CHOICES.length]);
        for (let k = 1; k < 8; k++) ds.write(at + k, 1, next() & 0xff);
        ds.write(at + 6, 1, [0, 1, 2, 3, 4, 5, 1, 2][(roll >> 8) % 8]);
        ds.write(at + 7, 1, (roll >> 12) % 2 === 0 ? 0x80 | (next() & 0x7f) : next() & 0x7f);
      }
    }
    ds.write(MONSTER_TABLE_POINTER, 2, MONSTER_TABLE);
    for (let kind = 0; kind < MONSTER_KINDS; kind++) {
      const at = MONSTER_TABLE + kind * MONSTER_SIZE;
      for (let k = 0; k < MONSTER_SIZE; k++) ds.write(at + k, 1, next() & 0xff);
      ds.write(at + 0x25, 1, AMOUNT_CHOICES[next() % AMOUNT_CHOICES.length]);
      ds.write(at + 0x26, 1, [0, 0, 16, 64, 128, 200, 255, next() & 0xff][next() % 8]);
      for (let k = 0x34; k < 0x37; k++) ds.write(at + k, 1, next() % 3 === 0 ? 0 : 1 + (next() % 60));
      ds.write(at + EXPERIENCE_BYTE, 1, next() % 5 === 0 ? 0 : next() & 0xff);
    }
    for (let k = 0; k < 32; k++) {
      const at = FIGHTERS + k * FIGHTER_SIZE;
      for (let j = 0; j < FIGHTER_SIZE; j++) ds.write(at + j, 1, next() & 0xff);
      ds.write(at, 1, k < 8 ? next() & 0xff : next() % MONSTER_KINDS);
      ds.write(at + 1, 1, next() % 2 === 0 ? 0x80 | (next() & 0x7f) : next() & 0x7f);
      ds.write(at + 3, 1, [0xff, 0x80, 0x81, 0, 1, 2, next() & 0xff][next() % 7]);
      ds.write(at + 4, 1, next() % 2 === 0 ? 0 : next() & 0xff);
      ds.write(at + 0x25, 1, next() % 2 === 0 ? 0 : next() & 0xff);
    }
    ds.write(PARTY_COUNT, 1, next() % 10 === 0 ? 0 : 1 + (next() % 8));
    ds.write(LOOT_COUNT, 2, next() % 3 === 0 ? 0 : next() % 20);
    ds.write(LOOT_INDEX, 2, next() % 4 === 0 ? next() % 20 : 0);
    for (let k = 0; k < 8 * 40; k++) ds.write(LOOT_LIST + k, 1, next() & 0xff);
    ds.write(LOSS_FLAG, 1, next() % 5 === 0 ? next() & 0xff : FLAG_CHOICES[next() % FLAG_CHOICES.length]);
    ds.write(COUNTER_INDEX, 1, next() & 0xff);
    ds.write(COUNTER_SOURCE, 1, next() & 0xff);
    ds.write(VIDEO_MODE, 2, [0xffff, 0x48, 0x81, 1, 2, 3, 4, 0x84][next() % 8]);
    ds.write(WINDOW_ROW, 2, next() % 30);
    ds.write(WINDOW_COLUMN, 2, 0x20 + (next() % 12));
    ds.write(DOS_FLAGS, 1, next() & 0xfd);
    for (let k = 0; k < SEGMENT_SIZE; k++) m.cpu.memory[VIDEO_BASE + k] = next() & 0xff;
  };

  interface Tally {
    trials: number;
    draws: number;
    keys: number;
    stopped: number;
    texts: number;
    coins: number;
    loot: number;
    experience: number;
    generated: number;
  }

  const changed = (before: Uint8Array, after: Uint8Array, from: number, to: number): boolean => {
    for (let k = from; k < to; k++) if (before[DS_BASE + k] !== after[DS_BASE + k]) return true;
    return false;
  };

  const check = (
    name: string,
    segment: number,
    address: number,
    args: () => number[],
    run: (context: Context) => Outcome,
    prepare: (m: DungeonMachine, n: () => number) => void,
    compareResult = false,
  ): { mismatches: string[]; tally: Tally } => {
    const mismatches: string[] = [];
    const tally: Tally = { trials: 0, draws: 0, keys: 0, stopped: 0, texts: 0, coins: 0, loot: 0, experience: 0, generated: 0 };
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      arrange(base, next);
      prepare(base, next);
      const interpretedDraws: Draw[] = [];
      const interpretedKeys: number[] = [];
      const interpretedGenerated: number[] = [];
      const interpretedRandom = randomSource(trial + 1);
      const interpretedKey = keySource(trial + 1);
      base.cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = calledNear(c) ? c.argument(1) : c.argument(0);
        if (calledNear(c)) c.r[4] = (c.r[4] + 2) & 0xffff;
        const value = interpretedRandom(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      base.cpu.hooks.set(READ_KEY, (c) => {
        const key = interpretedKey();
        interpretedKeys.push(key);
        c.r[0] = key & 0xff;
      });
      base.cpu.hooks.set(PAUSE, () => undefined);
      base.cpu.watches.set(base.cpu.physical(CODE_SEGMENT, RANDOM_ITEM - CODE_SEGMENT * 16), () => {
        interpretedGenerated.push(interpretedDraws.length);
      });
      const copy = base.cpu.memory.slice();
      const before = base.cpu.memory.slice();
      let stopped = false;
      let expected = 0;
      const given = args();
      const entryPoint = (sp - 2 * given.length - RETURN_BYTES) & 0xffff;
      const callerBp = base.cpu.r[5];
      const stackBase = base.cpu.s[2] * 16;
      const returnTo = [0, 0] as const;
      try {
        expected = callFar(base.cpu, segment, address, given, STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        stopped = true;
      }
      if (base.cpu.halted) stopped = true;
      base.cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineKeys: number[] = [];
      const engineRandom = randomSource(trial + 1);
      const engineKey = keySource(trial + 1);
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase,
        events,
        random: (most) => {
          const value = engineRandom(most);
          engineDraws.push([most, value]);
          return value;
        },
        ask: () => true,
        key: () => {
          const key = engineKey();
          engineKeys.push(key);
          return key;
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
      };
      let outcome: Outcome;
      try {
        outcome = run({ memory: copy, host, entry: entryPoint, bp: callerBp, ret: returnTo });
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        outcome = { ax: 0, over: true };
      }
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      tally.trials++;
      tally.draws += engineDraws.length;
      tally.keys += engineKeys.length;
      tally.stopped += outcome.over ? 1 : 0;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      tally.generated += interpretedGenerated.length;
      const mem = base.cpu.memory;
      for (let who = 0; who < 8; who++)
        if (changed(before, mem, PARTY_BASE + who * RECORD_SIZE + COIN_BYTE, PARTY_BASE + who * RECORD_SIZE + COIN_BYTE + 4)) {
          tally.coins++;
          break;
        }
      if (changed(before, mem, LOOT_COUNT, LOOT_COUNT + 2)) tally.loot++;
      for (let who = 0; who < 8; who++)
        if (changed(before, mem, PARTY_BASE + who * RECORD_SIZE + EXPERIENCE_BYTE, PARTY_BASE + who * RECORD_SIZE + EXPERIENCE_BYTE + 3)) {
          tally.experience++;
          break;
        }
      if (stopped !== outcome.over)
        mismatches.push(
          `${name} trial ${trial}: the program ${stopped ? 'stopped' : 'went on'} and the engine ${outcome.over ? 'stopped' : 'went on'}`,
        );
      else if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`${name} trial ${trial}: draws differ`);
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`${name} trial ${trial}: keys differ`);
      else if (
        outcome.frame !== undefined &&
        frameDifference(base.cpu.memory, copy, stackBase, entryPoint, outcome.frame, given.length) >= 0
      )
        mismatches.push(`${name} trial ${trial}: stack frame differs`);
      else if (compareResult && !stopped && outcome.ax !== expected)
        mismatches.push(`${name} trial ${trial}: returned ${outcome.ax} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return { mismatches, tally };
  };

  const reward =
    (which: RewardEntry, args: () => number[]) =>
    (context: Context): Outcome => {
      const result = runReward(lifted!, which, context.host, args(), context.entry, context.bp, context.ret);
      const fn = lifted!.script.functions[lifted!.script.entries[which]];
      return { ax: result.value, over: result.halted, ...(fn.stack && fn.bp !== undefined ? { frame: fn.bp } : {}) };
    };

  const entry = (which: RewardEntry): { segment: number; address: number } => ({
    segment: REWARD_ENTRIES[which].segment,
    address: REWARD_ENTRIES[which].offset,
  });

  it('lifts every function of the reward step', () => {
    expect(lifted).toBeDefined();
    expect(Object.keys(lifted!.failures)).toEqual([]);
    const experience = JSON.stringify(lifted!.script.functions[lifted!.script.entries.experience]);
    expect(experience).toContain('"udivide"');
    expect(experience).toContain('"uremainder"');
  });

  it('adds coins to a character in the four kinds like the program', () => {
    let who = 0;
    let low = 0;
    let high = 0;
    const { mismatches, tally } = check(
      'coins',
      0x0fb6,
      0x057e,
      () => [who, low, high],
      (context) => ({ ax: giveCoins(view(context.memory), who, low, high), over: false }),
      (_m, next) => {
        who = next() % 9;
        const roll = next() % 6;
        low = roll === 0 ? next() & 0xffff : roll === 1 ? next() % 300 : next() % 6000;
        high = roll === 0 ? next() & 0xffff : roll === 5 ? 0xffff : next() % 4 === 0 ? 1 : 0;
      },
      true,
    );
    expect(mismatches).toEqual([]);
    expect(tally.coins).toBeGreaterThan(tally.trials / 2);
  }, 300_000);

  it('forgets what a fighter was holding like the program', () => {
    let who = 0;
    const { mismatches } = check(
      'forget',
      entry('forget').segment,
      entry('forget').address,
      () => [who],
      reward('forget', () => [who]),
      (_m, next) => {
        who = next() % 8;
      },
    );
    expect(mismatches).toEqual([]);
  }, 300_000);

  it('hands out experience to the party like the program', () => {
    const { mismatches, tally } = check(
      'experience',
      entry('experience').segment,
      entry('experience').address,
      () => [],
      reward('experience', () => []),
      () => undefined,
    );
    expect(mismatches).toEqual([]);
    expect(tally.experience).toBeGreaterThan(tally.trials / 4);
    expect(tally.stopped).toBeGreaterThan(0);
  }, 300_000);

  it('collects an item into the loot list like the program', () => {
    let item = 0;
    const { mismatches, tally } = check(
      'collect',
      entry('collect').segment,
      entry('collect').address,
      () => [item],
      reward('collect', () => [item]),
      (_m, next) => {
        item = next() % 4 === 0 ? next() & 0xff : next() % 70;
      },
    );
    expect(mismatches).toEqual([]);
    expect(tally.loot).toBe(tally.trials);
  }, 300_000);

  it('pays coins for a defeated monster like the program, draw for draw', () => {
    let amount = 0;
    let chance = 0;
    const { mismatches, tally } = check(
      'pay',
      entry('coins').segment,
      entry('coins').address,
      () => [amount, chance],
      reward('coins', () => [amount, chance]),
      (_m, next) => {
        amount = AMOUNT_CHOICES[next() % AMOUNT_CHOICES.length];
        chance = [0, 50, 128, 200, 255, next() & 0xff][next() % 6];
      },
    );
    expect(mismatches).toEqual([]);
    expect(tally.coins).toBeGreaterThan(tally.trials / 4);
    expect(tally.texts).toBeGreaterThan(0);
  }, 300_000);

  it('turns the items a monster carries into loot like the program', () => {
    let pointer = 0;
    const { mismatches, tally } = check(
      'carried',
      entry('carried').segment,
      entry('carried').address,
      () => [pointer],
      reward('carried', () => [pointer]),
      (_m, next) => {
        pointer = MONSTER_TABLE + (next() % MONSTER_KINDS) * MONSTER_SIZE + 0x34;
      },
    );
    expect(mismatches).toEqual([]);
    expect(tally.loot).toBeGreaterThan(tally.trials / 4);
    expect(tally.generated).toBeGreaterThan(0);
  }, 300_000);

  it('collects the loot of the defeated monsters like the program', () => {
    let chance = 0;
    const { mismatches, tally } = check(
      'loot',
      entry('loot').segment,
      entry('loot').address,
      () => [chance],
      reward('loot', () => [chance]),
      (_m, next) => {
        chance = [0, 50, 128, 200, 255, next() & 0xff][next() % 6];
      },
    );
    expect(mismatches).toEqual([]);
    expect(tally.loot).toBeGreaterThan(tally.trials / 4);
    expect(tally.generated).toBeGreaterThan(0);
    expect(tally.coins).toBeGreaterThan(0);
  }, 600_000);

  it('runs the whole reward step like the program', () => {
    const { mismatches, tally } = check(
      'step',
      entry('step').segment,
      entry('step').address,
      () => [],
      reward('step', () => []),
      () => undefined,
    );
    expect(mismatches).toEqual([]);
    expect(tally.stopped).toBeGreaterThan(0);
    expect(tally.coins).toBeGreaterThan(0);
    expect(tally.loot).toBeGreaterThan(0);
    expect(tally.experience).toBeGreaterThan(0);
    expect(tally.texts).toBeGreaterThan(0);
  }, 900_000);

  describe('inside the dungeon loop', () => {
    const data = dos ? loadGameData(images) : undefined;

    interface Mark {
      memory: Uint8Array;
      events: number;
      draws: number;
      keys: number;
      sp: number;
      bp: number;
      stack: number;
      ret: readonly [number, number];
    }

    const fight = (seed: number, life: number, flag: number | undefined) => {
      const files = dos!;
      const characters = data!.startParty.dos!.characters;
      const next = sequence(seed * 97 + 5);
      const draws: Draw[] = [];
      const random = randomSource(seed + 1000);
      const take = (most: number): number => {
        const value = random(most);
        draws.push([most, value]);
        return value;
      };
      const loop = new DungeonLoop({
        exe: files.read('wc.exe'),
        letter: 0,
        map: files.read('dmapa.src').slice(0, 900),
        extras: files.read('hardataa.src'),
        settings: files.read('ddata.src'),
        records: characters.map((c) => {
          const record = c.record.slice();
          record[24] = life;
          record[25] = life;
          for (let k = 0; k < 4; k++) record[COIN_BYTE + k] = next() % 3 === 0 ? 0 : next() & 0xff;
          for (let slot = 0; slot < 10; slot++) {
            const at = SLOT_BYTE + slot * 8;
            record[at] = ITEM_CHOICES[next() % ITEM_CHOICES.length];
            record[at + 6] = next() % 5;
            record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
          }
          return record;
        }),
        header: data!.startParty.dos!.header,
        random: take,
        files,
        entry: { columns: characters.map(() => 11), rows: characters.map(() => 4), facing: characters.map(() => 0) },
        inline: true,
      });
      loop.keyLog = [];
      loop.start();
      loop.snapshot();
      loop.press(KEY_A);
      const cpu = loop.machine.cpu;
      cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const near = calledNear(c);
        const most = near ? c.argument(1) : c.argument(0);
        if (near) c.r[4] = (c.r[4] + 2) & 0xffff;
        c.r[0] = take(most);
      });
      let entry: Mark | undefined;
      let exit: Mark | undefined;
      let generator: Mark | undefined;
      const mark = (): Mark => ({
        memory: cpu.memory.slice(),
        events: loop.machine.events.length,
        draws: draws.length,
        keys: loop.keyLog!.length,
        sp: cpu.r[4],
        bp: cpu.r[5],
        stack: cpu.s[2] * 16,
        ret: [cpu.read16(cpu.s[2], cpu.r[4]), cpu.read16(cpu.s[2], cpu.r[4] + 2)],
      });
      cpu.landings.set(STEP_ENTRY, (c) => {
        entry = mark();
        const sp = c.r[4];
        const target = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
        c.landings.set(target, () => {
          exit = mark();
        });
      });
      cpu.landings.set(RANDOM_ITEM, () => {
        if (entry !== undefined && exit === undefined && generator === undefined) generator = mark();
      });
      loop.press(KEY_F);
      if (flag !== undefined) cpu.write8(DS, LOSS_FLAG, flag);
      loop.press(KEY_Y);
      for (let k = 0; k < 8 && entry === undefined; k++) loop.press(0x0d);
      if (entry !== undefined) for (let k = 0; k < 4 && exit === undefined && cpu.read8(DS, LOSS_FLAG) !== 0xff; k++) loop.press(0x0d);
      return { loop, entry, exit, generator, draws, events: loop.machine.events };
    };

    it('runs the reward step of real fights in the loop like the engine, from the state the program had on entry', () => {
      const mismatches: string[] = [];
      const tally = { entered: 0, returned: 0, ended: 0, generated: 0, coins: 0, loot: 0, experience: 0 };
      for (let seed = 1; seed <= LOOP_CASES; seed++) {
        const life = [1, 255, 1, 200, 30, 255][seed % 6];
        const flag = [undefined, 0, 255, 1, 0x81, undefined][(seed + 1) % 6];
        let result = fight(seed, life, flag);
        for (let attempt = 1; attempt < 12 && result.entry === undefined; attempt++) result = fight(seed + 1000 * attempt, life, flag);
        const { loop, entry, exit, generator, draws, events } = result;
        if (entry === undefined) continue;
        tally.entered++;
        const cpu = loop.machine.cpu;
        const finish = exit ?? {
          memory: cpu.memory,
          events: events.length,
          draws: draws.length,
          keys: loop.keyLog!.length,
          sp: cpu.r[4],
        };
        const copy = entry.memory.slice();
        const log: Event[] = [];
        const taken = draws.slice(entry.draws, finish.draws);
        const keys = loop.keyLog!.slice(entry.keys, finish.keys);
        let drawn = 0;
        let pressed = 0;
        const host: Host = {
          memory: copy,
          base: DS_BASE,
          stackBase: entry.stack,
          events: log,
          random: (most) => {
            const [asked, value] = taken[drawn++] ?? [-1, 0];
            if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
            return value;
          },
          ask: () => true,
          key: () => keys[pressed++] ?? 0,
          paint: (offset, value) => {
            copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
          },
        };
        let over: boolean;
        try {
          over = runReward(lifted!, 'step', host, [], entry.sp, entry.bp, entry.ret).halted;
        } catch (error) {
          if (error instanceof ScriptError) over = true;
          else throw error;
        }
        if (generator !== undefined) tally.generated++;
        if (exit !== undefined) tally.returned++;
        else if (over) tally.ended++;
        const differs = stackSparingDifference(finish.memory, copy, entry.sp);
        if (differs >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${differs.toString(16)}`);
        if (JSON.stringify(log) !== JSON.stringify(events.slice(entry.events, finish.events)))
          mismatches.push(`seed ${seed}: events differ`);
        if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
        if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
        if (exit === undefined && !over) mismatches.push(`seed ${seed}: the program did not return and the engine did`);
        if (changed(entry.memory, finish.memory, LOOT_COUNT, LOOT_COUNT + 2)) tally.loot++;
        for (let who = 0; who < 8; who++) {
          if (
            changed(entry.memory, finish.memory, PARTY_BASE + who * RECORD_SIZE + COIN_BYTE, PARTY_BASE + who * RECORD_SIZE + COIN_BYTE + 4)
          ) {
            tally.coins++;
            break;
          }
        }
        for (let who = 0; who < 8; who++) {
          if (
            changed(
              entry.memory,
              finish.memory,
              PARTY_BASE + who * RECORD_SIZE + EXPERIENCE_BYTE,
              PARTY_BASE + who * RECORD_SIZE + EXPERIENCE_BYTE + 3,
            )
          ) {
            tally.experience++;
            break;
          }
        }
      }
      expect(mismatches).toEqual([]);
      expect(tally.entered).toBe(LOOP_CASES);
      expect(tally.returned).toBeGreaterThan(0);
      expect(tally.ended).toBeGreaterThan(0);
      expect(tally.generated).toBeGreaterThan(0);
      expect(tally.coins).toBeGreaterThan(0);
      expect(tally.loot).toBeGreaterThan(0);
      expect(tally.experience).toBeGreaterThan(0);
    }, 900_000);
  });
});
