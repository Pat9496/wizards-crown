import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import {
  liftQuickCombat,
  liftQuickStack,
  QUICK_ENTRIES,
  QUICK_STACK,
  runQuickCombat,
  type QuickEntry,
  type QuickScripts,
  type QuickStack,
} from '../src/game/dungeon/quickCombat.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const LOOP_CASES = process.env.WC_PARITY_FULL ? 24 : 6;
const MARKS_PER_FUNCTION = 24;
const RECORD_SIZE = 162;
const PARTY_BASE = 0x6df7;
const FIGHTERS = 0x7c58;
const FIGHTER_SIZE = 50;
const MONSTER_TABLE_POINTER = 0x7c56;
const MONSTER_TABLE = 0x9400;
const MONSTER_SIZE = 56;
const MONSTER_KINDS = 8;
const WORK_FIRST = 0x8298;
const SIDES = 0x82d4;
const OPPONENTS = 0x82f4;
const WORK_LAST = 0x8340;
const STEP_LIMIT = 30_000_000;
const STACK_FLOOR = 0xe800;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_A = 0x61;
const COIN_BYTE = 0x25;
const SLOT_BYTE = 0x52;

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function randomSource(seed: number, wild = true): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => {
    const roll = next();
    return wild && roll % 16 === 0 ? roll & 0xffff : roll % (most + 1);
  };
}

function keySource(seed: number): () => number {
  const next = sequence(seed * 31 + 7);
  return () => next() & 0xff;
}

function firstDifference(a: Uint8Array, b: Uint8Array, stack = SEGMENT_SIZE): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= stack) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

const PHYSICAL: Record<QuickEntry | QuickStack, number> = {
  opponent: 0x14670,
  monsterFighter: 0x14ff8,
  partyFighter: 0x150e3,
  bonus: 0x1523e,
  start: 0x13cd6,
  monsters: 0x13f5c,
  party: 0x141e6,
  list: 0x143f4,
  round: 0x1471a,
  draw: 0x14b7c,
  finish: 0x14dc0,
};
const STACK_LIMIT = 3_000_000;
const RETURN_BYTES = 4;
const CODE_SEGMENT = 0x13cd;

function frameDifference(
  scripts: QuickScripts,
  which: string,
  a: Uint8Array,
  b: Uint8Array,
  stackBase: number,
  entry: number,
  count: number,
): number {
  const fn = scripts.script.functions[scripts.script.entries[which]];
  if (fn === undefined || fn.bp === undefined || !fn.stack) return -1;
  const low = (entry - fn.bp) & 0xffff;
  const high = entry + RETURN_BYTES + 2 * count;
  for (let k = low; k < high; k++) if (a[stackBase + k] !== b[stackBase + k]) return k;
  return -1;
}

const ITEM_CHOICES = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];

describe.skipIf(!findImages().dos)('the quick combat helpers against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const records = start?.characters.map((c) => c.record) ?? [];
  const lifted: QuickScripts | undefined = dos ? liftQuickCombat(exe!, records, start!.header, (name) => dos.read(name)) : undefined;
  const stacked: QuickScripts | undefined = dos
    ? liftQuickStack(exe!, records, start!.header, (name: string) => dos.read(name))
    : undefined;

  const build = (): DungeonMachine =>
    new DungeonMachine({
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

  const arrange = (m: DungeonMachine, next: () => number): void => {
    const memory = m.cpu.memory;
    const put = (offset: number, value: number): void => {
      memory[DS_BASE + (offset & 0xffff)] = value & 0xff;
    };
    for (let who = 0; who < 8; who++) {
      const base = PARTY_BASE + who * RECORD_SIZE;
      for (let k = 0x0f; k < 0x2a; k++) put(base + k, next() % 3 === 0 ? 0 : next());
      for (let slot = 0; slot < 10; slot++) {
        const at = base + SLOT_BYTE + slot * 8;
        put(at, ITEM_CHOICES[next() % ITEM_CHOICES.length]);
        for (let k = 1; k < 8; k++) put(at + k, next());
      }
      put(base + COIN_BYTE, next());
    }
    memory[DS_BASE + MONSTER_TABLE_POINTER] = MONSTER_TABLE & 0xff;
    memory[DS_BASE + MONSTER_TABLE_POINTER + 1] = MONSTER_TABLE >> 8;
    for (let kind = 0; kind < MONSTER_KINDS; kind++) {
      const at = MONSTER_TABLE + kind * MONSTER_SIZE;
      for (let k = 0; k < MONSTER_SIZE; k++) put(at + k, next() % 4 === 0 ? 0 : next());
      put(at + 0x34, next() % 3 === 0 ? 0 : next() & 0x3f);
      put(at + 0x35, next() % 3 === 0 ? 0 : next());
    }
    for (let k = 0; k < 32; k++) {
      const at = FIGHTERS + k * FIGHTER_SIZE;
      for (let j = 0; j < FIGHTER_SIZE; j++) put(at + j, next() % 5 === 0 ? 0 : next());
      put(at, k < 8 ? next() % 8 : next() % MONSTER_KINDS);
      put(at + 3, [0, 1, 2, 3, 3, 3, next()][next() % 7]);
      put(at + 0x12, [0x33, 0x34, 0x35, next()][next() % 4]);
      put(at + 0x15, next() % 3 === 0 ? 6 : next());
    }
    for (let k = WORK_FIRST; k < WORK_LAST; k++) put(k, next() % 3 === 0 ? 0xff : next());
    for (let k = 0; k < 32; k++) {
      put(SIDES + k, next() % 7 === 0 ? next() : k < 8 ? 0 : 1);
      put(OPPONENTS + k, next() % 4 === 0 ? 0x80 | next() : next() % 32);
    }
  };

  interface Tally {
    trials: number;
    draws: number;
    stopped: number;
    texts: number;
  }

  const check = (
    name: string,
    which: string,
    args: () => number[],
    prepare: (n: () => number) => void,
    compareResult: boolean,
    scripts: QuickScripts | undefined = lifted,
    limit = STEP_LIMIT,
    count = TRIALS,
  ): { mismatches: string[]; tally: Tally } => {
    const mismatches: string[] = [];
    const tally: Tally = { trials: 0, draws: 0, stopped: 0, texts: 0 };
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    const known = PHYSICAL[which as QuickEntry | QuickStack];
    const compiled = scripts!.script.functions[scripts!.script.entries[which]];
    const segment = known === undefined ? compiled.segment! : CODE_SEGMENT;
    const physical = known ?? parseInt(scripts!.script.entries[which].slice(2), 16);
    const target = { segment, offset: physical - segment * 16 };
    for (let trial = 0; trial < count; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      arrange(base, next);
      prepare(next);
      const interpretedDraws: Draw[] = [];
      const interpretedKeys: number[] = [];
      const interpretedRandom = randomSource(trial + 1, scripts === lifted);
      const interpretedKey = keySource(trial + 1);
      base.cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = c.farArgument(0);
        const value = interpretedRandom(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      base.cpu.hooks.set(0x6724, (c) => {
        const key = interpretedKey();
        interpretedKeys.push(key);
        c.r[0] = key & 0xff;
      });
      base.cpu.hooks.set(0xfef4, () => undefined);
      base.cpu.hooks.set(HOOK_ADDRESSES.interrupt, (c) => {
        const number = c.argument(0) & 0xff;
        const at = c.argument(1);
        const regs = Array.from({ length: 6 }, (_, k) => c.read16(DS, at + 2 * k));
        if (number === 0x16 && regs[0] >> 8 === 0) {
          const key = interpretedKey();
          interpretedKeys.push(key);
          regs[0] = ((key & 0xff) << 8) | (key & 0xff);
        }
        regs.forEach((value, k) => c.write16(DS, at + 2 * k, value));
        base.events.push({ kind: 'interrupt', number });
        c.r[0] = 0x0242;
      });
      const copy = base.cpu.memory.slice();
      let stopped = false;
      let expected = 0;
      const given = args();
      const entryPoint = (sp - 2 * given.length - RETURN_BYTES) & 0xffff;
      const callerBp = base.cpu.r[5];
      const stackBase = base.cpu.s[2] * 16;
      try {
        expected = callFar(base.cpu, target.segment, target.offset, given, limit);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        if (/did not finish/.test(error.message)) {
          tally.trials++;
          continue;
        }
        stopped = true;
      }
      base.cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineKeys: number[] = [];
      const engineRandom = randomSource(trial + 1, scripts === lifted);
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
        randomItem: () => {
          throw new ScriptError('A random item is left to the host');
        },
      };
      let outcome: { ax: number; over: boolean };
      let reason = '';
      try {
        const result = runQuickCombat(scripts!, which, host, given, entryPoint, callerBp);
        outcome = { ax: result.value, over: result.halted };
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        reason = error.message;
        outcome = { ax: 0, over: true };
      }
      tally.trials++;
      tally.draws += engineDraws.length;
      tally.stopped += outcome.over ? 1 : 0;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      if (stopped !== outcome.over) mismatches.push(`${name} trial ${trial}: the program ${stopped ? 'stopped' : 'went on'} ${reason}`);
      else if (stopped) continue;
      else if (differs >= 0)
        mismatches.push(
          `${name} trial ${trial}: memory differs at 0x${differs.toString(16)} (program ${base.cpu.memory[DS_BASE + differs]}, engine ${copy[DS_BASE + differs]}, args ${given.join(',')})`,
        );
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws))
        mismatches.push(
          `${name} trial ${trial}: draws differ ${JSON.stringify(engineDraws)} against ${JSON.stringify(interpretedDraws)} args ${given.join(',')}`,
        );
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`${name} trial ${trial}: keys differ`);
      else if (frameDifference(scripts!, which, base.cpu.memory, copy, stackBase, entryPoint, given.length) >= 0)
        mismatches.push(
          `${name} trial ${trial}: stack frame differs at 0x${frameDifference(scripts!, which, base.cpu.memory, copy, stackBase, entryPoint, given.length).toString(16)} (program ${base.cpu.memory[stackBase + frameDifference(scripts!, which, base.cpu.memory, copy, stackBase, entryPoint, given.length)]}, engine ${copy[stackBase + frameDifference(scripts!, which, base.cpu.memory, copy, stackBase, entryPoint, given.length)]}, args ${given.join(',')})`,
        );
      else if (compareResult && !stopped && outcome.ax !== expected)
        mismatches.push(`${name} trial ${trial}: returned ${outcome.ax} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return { mismatches, tally };
  };

  it('lifts the four helpers that do not depend on stale stack bytes', () => {
    for (const which of Object.keys(QUICK_ENTRIES) as QuickEntry[]) {
      expect(QUICK_ENTRIES[which].segment).toBe(CODE_SEGMENT);
      expect(QUICK_ENTRIES[which].segment * 16 + QUICK_ENTRIES[which].offset).toBe(PHYSICAL[which]);
    }
    expect(lifted).toBeDefined();
    expect(Object.keys(lifted!.failures)).toEqual([]);
    expect(Object.keys(lifted!.script.entries).sort()).toEqual(Object.keys(QUICK_ENTRIES).sort());
  });

  it('lifts the rest of the quick combat as functions that keep their frames in the stack segment', () => {
    expect(stacked).toBeDefined();
    expect(stacked!.failures).toEqual({});
    expect(Object.keys(stacked!.script.entries).sort()).toEqual(Object.keys(QUICK_STACK).sort());
    for (const which of Object.keys(QUICK_STACK) as QuickStack[]) {
      expect(QUICK_STACK[which].segment * 16 + QUICK_STACK[which].offset).toBe(PHYSICAL[which]);
    }
    const bound = Object.keys(QUICK_STACK).filter((which) => stacked!.script.functions[stacked!.script.entries[which]].stack);
    expect(bound.sort()).toEqual(['list', 'monsters', 'party', 'round', 'start']);
  }, 300_000);

  it('picks an opponent for a fighter like the program, draw for draw', () => {
    let who = 0;
    const { mismatches, tally } = check(
      'opponent',
      'opponent',
      () => [who],
      (next) => {
        who = next() % 8 === 0 ? 0x80 + (next() % 8) : next() % 32;
      },
      true,
    );
    expect(mismatches).toEqual([]);
    expect(tally.draws).toBeGreaterThan(tally.trials / 2);
    expect(tally.stopped).toBeLessThan(tally.trials / 4);
  }, 300_000);

  it('works out the values of a monster fighter like the program', () => {
    let slot = 0;
    const { mismatches, tally } = check(
      'monsterFighter',
      'monsterFighter',
      () => [slot],
      (next) => {
        slot = 8 + (next() % 24);
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect(tally.trials).toBe(TRIALS);
  }, 300_000);

  it('works out the values of a party fighter like the program', () => {
    let slot = 0;
    const { mismatches, tally } = check(
      'partyFighter',
      'partyFighter',
      () => [slot],
      (next) => {
        slot = next() % 8;
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect(tally.trials).toBe(TRIALS);
  }, 300_000);

  it('adds a bonus to the values of a fighter like the program', () => {
    let slot = 0;
    let amount = 0;
    const { mismatches, tally } = check(
      'bonus',
      'bonus',
      () => [slot, amount],
      (next) => {
        slot = next() % 32;
        amount = [0, 0x10, 0x11, 0x20, 0x80, 0xf0, 0xff, next() & 0xff][next() % 8];
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect(tally.trials).toBe(TRIALS);
  }, 300_000);

  const STACK_CASES: Array<[QuickStack, (n: () => number) => number[]]> = [
    ['list', () => []],
    ['monsters', () => []],
    ['party', () => []],
    ['finish', () => []],
    ['draw', (n) => [n() % 32]],
    ['round', (n) => [n() % 32, n() % 32]],
    ['start', (n) => [n() % 4]],
  ];

  for (const [which, make] of STACK_CASES) {
    it(`runs the stack function ${which} like the program, frame and all`, () => {
      let given: number[] = [];
      const { mismatches, tally } = check(
        which,
        which,
        () => given,
        (next) => {
          given = make(next);
        },
        false,
        stacked,
        STACK_LIMIT,
      );
      console.log(`${which}: ${tally.trials} trials, ${tally.draws} draws, ${tally.stopped} stopped, ${tally.texts} texts`);
      expect(mismatches).toEqual([]);
      expect(tally.trials).toBe(TRIALS);
    }, 900_000);
  }

  it('runs every stack-mode helper of the quick combat like the program, frame and all', () => {
    const names = Object.keys(stacked!.script.functions).filter((name) => name.startsWith('s_'));
    expect(names.length).toBeGreaterThan(20);
    const trouble: string[] = [];
    for (const name of names) {
      const fn = stacked!.script.functions[name];
      stacked!.script.entries[name] = name;
      let given: number[] = [];
      const { mismatches } = check(
        name,
        name,
        () => given,
        (next) => {
          given = Array.from({ length: fn.params }, () => [next() % 32, next() % 8, next() & 0xff, next() & 0xffff][next() % 4]);
        },
        false,
        stacked,
        STACK_LIMIT,
        Math.max(50, TRIALS / 8),
      );
      if (mismatches.length > 0) trouble.push(`${name}: ${mismatches[0]}`);
    }
    expect(trouble).toEqual([]);
  }, 1_800_000);

  describe('inside the dungeon loop', () => {
    const data = dos ? loadGameData(images) : undefined;
    const COVERED = Object.fromEntries(
      (Object.keys(QUICK_ENTRIES) as QuickEntry[]).map((which) => [QUICK_ENTRIES[which].segment * 16 + QUICK_ENTRIES[which].offset, which]),
    ) as Record<number, QuickEntry>;

    interface Mark {
      which: QuickEntry;
      args: number[];
      before: Uint8Array;
      screen: Uint8Array;
      events: number;
      draws: number;
      sp: number;
      after?: { memory: Uint8Array; screen: Uint8Array; events: number; draws: number; ax: number };
    }

    const fight = (seed: number) => {
      const files = dos!;
      const characters = data!.startParty.dos!.characters;
      const next = sequence(seed * 97 + 5);
      const draws: Draw[] = [];
      const random = randomSource(seed + 1000, false);
      const loop = new DungeonLoop({
        exe: files.read('wc.exe'),
        letter: 0,
        map: files.read('dmapa.src').slice(0, 900),
        extras: files.read('hardataa.src'),
        settings: files.read('ddata.src'),
        records: characters.map((c) => {
          const record = c.record.slice();
          record[24] = 255;
          record[25] = 255;
          for (let slot = 0; slot < 10; slot++) {
            const at = SLOT_BYTE + slot * 8;
            record[at] = ITEM_CHOICES[next() % ITEM_CHOICES.length];
            record[at + 6] = next() % 5;
            record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
          }
          return record;
        }),
        header: data!.startParty.dos!.header,
        random: (most) => {
          const value = random(most);
          draws.push([most, value]);
          return value;
        },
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
        const most = c.farArgument(0);
        const value = random(most);
        draws.push([most, value]);
        c.r[0] = value;
      });
      const marks: Mark[] = [];
      const counts: Record<string, number> = {};
      for (const physical of Object.keys(COVERED).map(Number)) {
        const which = COVERED[physical];
        cpu.landings.set(physical, (c) => {
          counts[which] = (counts[which] ?? 0) + 1;
          if (counts[which] > MARKS_PER_FUNCTION) return;
          const sp = c.r[4];
          const mark: Mark = {
            which,
            args: [0, 1].map((i) => c.read16(c.s[2], sp + 4 + 2 * i)),
            before: c.memory.slice(DS_BASE, DS_BASE + SEGMENT_SIZE),
            screen: c.memory.slice(VIDEO_BASE, VIDEO_BASE + SEGMENT_SIZE),
            events: loop.machine.events.length,
            draws: draws.length,
            sp,
          };
          marks.push(mark);
          const back = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
          const previous = c.landings.get(back);
          c.landings.set(back, (cc) => {
            mark.after = {
              memory: cc.memory.slice(DS_BASE, DS_BASE + SEGMENT_SIZE),
              screen: cc.memory.slice(VIDEO_BASE, VIDEO_BASE + SEGMENT_SIZE),
              events: loop.machine.events.length,
              draws: draws.length,
              ax: cc.r[0],
            };
            cc.landings.delete(back);
            if (previous) cc.landings.set(back, previous);
          });
        });
      }
      loop.press(KEY_F);
      loop.press(KEY_Y);
      for (let k = 0; k < 12; k++) loop.press(0x0d);
      return { marks, draws, events: loop.machine.events, counts };
    };

    it('runs the helpers of real quick combats like the engine, from the state the program had at each call', () => {
      const mismatches: string[] = [];
      const seen: Record<string, number> = {};
      let fights = 0;
      for (let seed = 1; seed <= LOOP_CASES; seed++) {
        const { marks, draws, events } = fight(seed);
        if (marks.length > 0) fights++;
        for (const mark of marks) {
          if (!mark.after) continue;
          seen[mark.which] = (seen[mark.which] ?? 0) + 1;
          const copy = new Uint8Array(0x100000);
          copy.set(mark.before, DS_BASE);
          copy.set(mark.screen, VIDEO_BASE);
          const log: Event[] = [];
          const taken = draws.slice(mark.draws, mark.after.draws);
          let drawn = 0;
          const host: Host = {
            memory: copy,
            base: DS_BASE,
            events: log,
            random: (most) => {
              const [asked, value] = taken[drawn++] ?? [-1, 0];
              if (asked !== most) mismatches.push(`seed ${seed} ${mark.which}: draw ${drawn} asked for ${most} against ${asked}`);
              return value;
            },
            ask: () => true,
            key: () => 0,
            paint: (offset, value) => {
              copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
            },
            randomItem: () => {
              throw new ScriptError('A random item is left to the host');
            },
          };
          let result: number;
          try {
            result = runQuickCombat(lifted!, mark.which, host, mark.which === 'bonus' ? mark.args : [mark.args[0]]).value;
          } catch (error) {
            if (error instanceof ScriptError) {
              mismatches.push(`seed ${seed} ${mark.which}: the engine stopped`);
              continue;
            }
            throw error;
          }
          const differs = firstDifference(padded(mark.after.memory), copy, mark.sp);
          if (differs >= 0) mismatches.push(`seed ${seed} ${mark.which}: memory differs at 0x${differs.toString(16)}`);
          if (JSON.stringify(log) !== JSON.stringify(events.slice(mark.events, mark.after.events)))
            mismatches.push(`seed ${seed} ${mark.which}: events differ`);
          if (drawn !== taken.length) mismatches.push(`seed ${seed} ${mark.which}: ${drawn} draws against ${taken.length}`);
          if (mark.which === 'opponent' && result !== mark.after.ax)
            mismatches.push(`seed ${seed} opponent: returned ${result} against ${mark.after.ax}`);
          for (let k = 0; k < SEGMENT_SIZE; k++)
            if (copy[VIDEO_BASE + k] !== mark.after.screen[k]) {
              mismatches.push(`seed ${seed} ${mark.which}: screen differs at 0x${k.toString(16)}`);
              break;
            }
        }
      }
      expect(mismatches).toEqual([]);
      expect(fights).toBeGreaterThan(0);
      expect(seen['opponent']).toBeGreaterThan(0);
      expect(seen['monsterFighter']).toBeGreaterThan(0);
    }, 900_000);

    const padded = (segment: Uint8Array): Uint8Array => {
      const whole = new Uint8Array(0x100000);
      whole.set(segment, DS_BASE);
      return whole;
    };
  });
});
