import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { installDosEnvironment } from '../src/game/dosEnvironment.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { fightSetup, SETUP_BOARD_CALL, SETUP_ENTRY, type SetupEnvironment } from '../src/game/dungeon/fightSetup.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { DataSegment } from '../src/game/dungeon/routines/library.ts';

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
const GROUP = 0x9000;
const POSITIONS = 0x9100;
const MONSTER_TABLE = 0x9400;
const MONSTER_RECORDS = 76;
const DUNGEON_SELECTOR = 0x7311;
const VIDEO_MODE = 0x20d8;
const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const DOS_FLAGS = 0x6d0b;
const DOS_ERROR = 0x59;
const ERROR_FLAG = 0x8c67;
const RESULT = 0x82ca;
const READ_KEY = 0x6724;
const MALLOC = 0x21736;
const STEP_LIMIT = 300_000;
const STACK_WINDOW = 0x400;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const KEY_A = 0x61;
const NAME_TABLE = 0x117;
const NAME_STRIDE = 0x12;
const NAME_COUNT = 0x1e;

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

function stackSparingDifference(a: Uint8Array, b: Uint8Array, stack: number): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) {
    const skipped = k >= ((stack - STACK_WINDOW) & 0xffff) && k < ((stack + 0x40) & 0xffff);
    if (!skipped && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  }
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

describe.skipIf(!findImages().dos)('the fight setup against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const files = {
    read: (name: string): Uint8Array => dos!.read(name),
  };
  const open = (name: string): Uint8Array | undefined => {
    try {
      return files.read(name);
    } catch {
      return undefined;
    }
  };

  let answerNow = true;

  const build = (): DungeonMachine => {
    const records = start!.characters.map((c) => c.record);
    const machine = new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records,
      header: start!.header,
      random: () => 0,
      ask: () => answerNow,
    });
    installDosEnvironment(machine.cpu, files, { start: 0x9500, end: 0xe000 });
    return machine;
  };

  const arrange = (m: DungeonMachine, next: () => number): void => {
    const ds = view(m.cpu.memory);
    for (let c = 0; c < 8; c++) {
      const base = PARTY_BASE + c * RECORD_SIZE;
      ds.write(base + 0x1f, 1, [0, 1, 1, 1, 1, 2, 3, 5][next() % 8]);
      for (let k = 0x4f; k < 0x52; k++) ds.write(base + k, 1, next() & 0xff);
    }
    ds.write(DUNGEON_SELECTOR, 1, 1 + (next() % 12));
    for (let k = 0; k < 4; k++) {
      const absent = next() % 4 === 0;
      const kind = next() % 40 === 0 ? MONSTER_RECORDS + (next() % 50) : next() % MONSTER_RECORDS;
      ds.write(GROUP + k, 1, absent ? 0x80 | (next() & 0x7f) : kind);
      ds.write(GROUP + 4 + k, 1, next() % 5 === 0 ? next() % 31 : next() % 9);
    }
    for (let k = 0; k < 48; k++) ds.write(POSITIONS + k, 1, next() & 0xff);
    for (let k = 0; k < 32 * FIGHTER_SIZE; k++) ds.write(FIGHTERS + k, 1, next() & 0xff);
    for (let k = 0; k < 10; k++) ds.write(RESULT + k, 1, next() & 0xff);
    ds.write(ERROR_FLAG, 1, next() & 0xff);
    ds.write(DOS_ERROR, 2, next() & 0xffff);
    ds.write(DOS_FLAGS, 1, next() & 0xfd);
    ds.write(VIDEO_MODE, 2, [0xffff, 0x48, 0x81, 1, 2, 3, 4, 0x84][next() % 8]);
    ds.write(WINDOW_ROW, 2, next() % 30);
    ds.write(WINDOW_COLUMN, 2, 0x20 + (next() % 12));
    ds.write(0x226e, 1, next() & 0xff);
    for (let k = 0; k < SEGMENT_SIZE; k++) m.cpu.memory[VIDEO_BASE + k] = next() & 0xff;
  };

  const tableComplete = (memory: Uint8Array): boolean => {
    for (let k = 0; k < NAME_COUNT; k++) if (memory[DS_BASE + NAME_TABLE + k * NAME_STRIDE] === 0) return false;
    return true;
  };

  interface Tally {
    trials: number;
    draws: number;
    keys: number;
    stopped: number;
    quick: number;
    board: number;
    texts: number;
    refused: number;
    listed: number;
    unallocated: number;
  }

  it('sets up a fight in a dungeon like the program, from randomised memory', () => {
    const mismatches: string[] = [];
    const tally: Tally = { trials: 0, draws: 0, keys: 0, stopped: 0, quick: 0, board: 0, texts: 0, refused: 0, listed: 0, unallocated: 0 };
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    const spOffset = base.cpu.physical(base.cpu.s[2], sp) - DS_BASE;
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      arrange(base, next);
      if (!tableComplete(base.cpu.memory)) {
        tally.refused++;
        continue;
      }
      answerNow = next() % 2 === 0;
      const allocation = next() % 20 === 0 ? 0 : MONSTER_TABLE;
      const interpretedDraws: Draw[] = [];
      const interpretedKeys: number[] = [];
      const interpretedRandom = randomSource(trial + 1);
      const interpretedKey = keySource(trial + 1);
      base.cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = c.farArgument(0);
        const value = interpretedRandom(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      base.cpu.hooks.set(READ_KEY, (c) => {
        const key = interpretedKey();
        interpretedKeys.push(key);
        c.r[0] = key & 0xff;
      });
      base.cpu.hooks.set(MALLOC, (c) => {
        c.r[0] = allocation;
      });
      let reachedBoard = false;
      base.cpu.hooks.set(SETUP_BOARD_CALL, (c) => {
        reachedBoard = true;
        c.halted = true;
      });
      const copy = base.cpu.memory.slice();
      let stopped = false;
      let expected = 0;
      try {
        expected = callFar(base.cpu, SETUP_ENTRY.segment, SETUP_ENTRY.offset, [GROUP, POSITIONS], STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        stopped = true;
      }
      if (base.cpu.halted && !reachedBoard) stopped = true;
      base.cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineKeys: number[] = [];
      const engineRandom = randomSource(trial + 1);
      const engineKey = keySource(trial + 1);
      const answer = answerNow;
      const env: SetupEnvironment = Object.assign(view(copy), {
        emit: (event: Event) => {
          events.push(event);
        },
        key: () => {
          const key = engineKey();
          engineKeys.push(key);
          return key;
        },
        random: (most: number) => {
          const value = engineRandom(most);
          engineDraws.push([most, value]);
          return value;
        },
        ask: () => answer,
        allocate: () => allocation,
        files: { open },
      });
      let ax = 0;
      let board = false;
      let over = false;
      try {
        const done = fightSetup(env, GROUP, POSITIONS);
        ax = done.ax;
        board = done.board;
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        over = true;
      }
      const differs = stackSparingDifference(base.cpu.memory, copy, spOffset);
      const painted = screenDifference(base.cpu.memory, copy);
      tally.trials++;
      tally.draws += engineDraws.length;
      tally.keys += engineKeys.length;
      tally.stopped += over ? 1 : 0;
      if (!over) tally.quick += board ? 0 : 1;
      if (!over) tally.board += board ? 1 : 0;
      if (!over && allocation === 0) tally.unallocated++;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      if (!over && base.cpu.read8(DS, FIGHTERS + 8 * FIGHTER_SIZE) < 4) tally.listed++;
      if (stopped !== over)
        mismatches.push(`trial ${trial}: the program ${stopped ? 'stopped' : 'went on'} and the engine ${over ? 'stopped' : 'went on'}`);
      else if (!over && reachedBoard !== board) mismatches.push(`trial ${trial}: board ${reachedBoard} against ${board}`);
      else if (differs >= 0) mismatches.push(`trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`trial ${trial}: draws differ`);
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`trial ${trial}: keys differ`);
      else if (!over && !board && ax !== expected) mismatches.push(`trial ${trial}: returned ${ax} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    expect(mismatches).toEqual([]);
    expect(tally.trials).toBeGreaterThan(TRIALS / 2);
    expect(tally.quick).toBeGreaterThan(0);
    expect(tally.board).toBeGreaterThan(0);
    expect(tally.stopped).toBeGreaterThan(0);
    expect(tally.texts).toBeGreaterThan(0);
    expect(tally.draws).toBeGreaterThan(0);
    expect(tally.keys).toBeGreaterThan(0);
    expect(tally.listed).toBeGreaterThan(0);
    expect(tally.unallocated).toBeGreaterThan(0);
  }, 900_000);

  describe('inside the dungeon loop', () => {
    interface Mark {
      memory: Uint8Array;
      events: number;
      draws: number;
      keys: number;
      allocations: number;
      sp: number;
    }

    const encounter = (seed: number, answerKey: number) => {
      const characters = start!.characters;
      const draws: Draw[] = [];
      const random = randomSource(seed + 1000);
      const take = (most: number): number => {
        const value = random(most);
        draws.push([most, value]);
        return value;
      };
      const loop = new DungeonLoop({
        exe: dos!.read('wc.exe'),
        letter: 0,
        map: dos!.read('dmapa.src').slice(0, 900),
        extras: dos!.read('hardataa.src'),
        settings: dos!.read('ddata.src'),
        records: characters.map((c) => {
          const record = c.record.slice();
          record[24] = 255;
          record[25] = 255;
          return record;
        }),
        header: start!.header,
        random: take,
        files: dos!,
        entry: { columns: characters.map(() => 11), rows: characters.map(() => 4), facing: characters.map(() => 0) },
        inline: true,
      });
      loop.keyLog = [];
      loop.waitLog = [];
      loop.start();
      loop.snapshot();
      loop.press(KEY_A);
      const cpu = loop.machine.cpu;
      const allocations: number[] = [];
      const original = cpu.hooks.get(MALLOC);
      cpu.hooks.set(MALLOC, (c) => {
        original?.(c);
        allocations.push(c.r[0]);
      });
      let entry: Mark | undefined;
      let exit: Mark | undefined;
      let board: Mark | undefined;
      let arguments_: [number, number] = [0, 0];
      const mark = (): Mark => ({
        memory: cpu.memory.slice(),
        events: loop.machine.events.length,
        draws: draws.length,
        keys: loop.keyLog!.length,
        allocations: allocations.length,
        sp: cpu.physical(cpu.s[2], cpu.r[4]) - DS_BASE,
      });
      cpu.landings.set(SETUP_ENTRY.segment * 16 + SETUP_ENTRY.offset, (c) => {
        entry = mark();
        const at = c.r[4];
        arguments_ = [c.read16(c.s[2], at + 4), c.read16(c.s[2], at + 6)];
        const target = c.physical(c.read16(c.s[2], at + 2), c.read16(c.s[2], at));
        c.landings.set(target, () => {
          exit = mark();
        });
        c.landings.set(SETUP_BOARD_CALL, () => {
          board = mark();
        });
      });
      loop.press(KEY_F);
      if (entry !== undefined) loop.press(answerKey);
      return { loop, entry, exit, board, draws, allocations, arguments: arguments_ };
    };

    it('sets up real encounters in the loop like the engine, from the state the program had on entry', () => {
      const mismatches: string[] = [];
      const tally = { entered: 0, returned: 0, boards: 0, texts: 0 };
      for (let seed = 1; seed <= LOOP_CASES; seed++) {
        const key = seed % 2 === 0 ? KEY_Y : KEY_N;
        let result = encounter(seed, key);
        for (let attempt = 1; attempt < 12 && result.entry === undefined; attempt++) result = encounter(seed + 1000 * attempt, key);
        const { loop, entry, exit, board, draws, allocations } = result;
        if (entry === undefined) continue;
        tally.entered++;
        const finish = board ?? exit;
        if (finish === undefined) {
          mismatches.push(`seed ${seed}: the program did not finish the setup`);
          continue;
        }
        const events = loop.machine.events;
        const waits = new Set(loop.waitLog);
        const expectedEvents = events.slice(entry.events, finish.events).filter((_, k) => !waits.has(entry.events + k));
        const answered = expectedEvents.filter((event) => event.kind === 'question');
        const copy = entry.memory.slice();
        const log: Event[] = [];
        const taken = draws.slice(entry.draws, finish.draws);
        const keys = loop.keyLog!.slice(entry.keys, finish.keys - 1);
        let drawn = 0;
        let pressed = 0;
        let allocated = entry.allocations;
        const env: SetupEnvironment = Object.assign(view(copy), {
          emit: (event: Event) => {
            log.push(event);
          },
          key: () => keys[pressed++] ?? 0,
          random: (most: number) => {
            const [asked, value] = taken[drawn++] ?? [-1, 0];
            if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
            return value;
          },
          ask: () => {
            const last = answered[answered.length - 1];
            return last !== undefined && last.kind === 'question' ? last.answer : false;
          },
          allocate: () => allocations[allocated++] ?? 0,
          files: { open },
        });
        let outcome: { ax: number; board: boolean };
        try {
          outcome = fightSetup(env, result.arguments[0], result.arguments[1]);
        } catch (error) {
          if (!(error instanceof ScriptError)) throw error;
          mismatches.push(`seed ${seed}: the engine stopped where the program went on`);
          continue;
        }
        if (board === undefined && exit !== undefined) tally.returned++;
        if (board !== undefined) tally.boards++;
        if ((board !== undefined) !== outcome.board) mismatches.push(`seed ${seed}: board ${board !== undefined} against ${outcome.board}`);
        if (exit !== undefined && outcome.ax !== loop.machine.cpu.read16(DS, RESULT) && outcome.ax !== RESULT)
          mismatches.push(`seed ${seed}: returned ${outcome.ax}`);
        const differs = stackSparingDifference(finish.memory, copy, finish.sp);
        if (differs >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${differs.toString(16)} (stack 0x${finish.sp.toString(16)})`);
        if (JSON.stringify(log) !== JSON.stringify(expectedEvents)) mismatches.push(`seed ${seed}: events differ`);
        if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
        if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
        tally.texts += log.filter((event) => event.kind === 'text').length;
      }
      expect(mismatches).toEqual([]);
      expect(tally.entered).toBe(LOOP_CASES);
      expect(tally.returned).toBeGreaterThan(0);
      expect(tally.boards).toBeGreaterThan(0);
      expect(tally.texts).toBeGreaterThan(0);
    }, 900_000);
  });
});
