import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { installDosEnvironment } from '../src/game/dosEnvironment.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { SETUP_BOARD_CALL, SETUP_ENTRY } from '../src/game/dungeon/fightSetup.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { DataSegment } from '../src/game/dungeon/routines/library.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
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
const STEP_LIMIT = 3_000_000;
const STACK_WINDOW = 0x400;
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

describe.skipIf(!findImages().dos)('the lifted fight setup against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const files = { read: (name: string): Uint8Array => dos!.read(name) };
  const lifted = dos
    ? extractFunctions(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
        { setup: SETUP_ENTRY },
        [SETUP_ENTRY.segment * 16 + SETUP_ENTRY.offset],
      )
    : undefined;
  let answerNow = true;

  const build = (): DungeonMachine => {
    const machine = new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: start!.characters.map((c) => c.record),
      header: start!.header,
      random: () => 0,
      ask: () => answerNow,
    });
    installDosEnvironment(machine.cpu, files, { start: 0x9500, end: 0xe000 });
    return machine;
  };

  const arrange = (m: DungeonMachine, next: () => number, outdoor: boolean): void => {
    const ds = view(m.cpu.memory);
    for (let c = 0; c < 8; c++) {
      const base = PARTY_BASE + c * RECORD_SIZE;
      ds.write(base + 0x1f, 1, [0, 1, 1, 1, 1, 2, 3, 5][next() % 8]);
      for (let k = 0x4f; k < 0x52; k++) ds.write(base + k, 1, next() & 0xff);
    }
    ds.write(DUNGEON_SELECTOR, 1, outdoor ? 0 : 1 + (next() % 12));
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
    limited: number;
    declined: Record<string, number>;
    quick: number;
    board: number;
    refused: number;
  }

  const prove = (outdoor: boolean): Tally & { mismatches: string[] } => {
    const mismatches: string[] = [];
    const tally: Tally = { trials: 0, draws: 0, keys: 0, stopped: 0, limited: 0, declined: {}, quick: 0, board: 0, refused: 0 };
    const script = structuredClone(lifted!.script);
    const boardCalls = Object.keys(script.functions).filter((name) => name.endsWith(SETUP_BOARD_CALL.toString(16).padStart(5, '0')));
    expect(boardCalls.length).toBeGreaterThan(0);
    for (const name of boardCalls) script.functions[name].body = [{ k: 'halt' }];
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    const bp = base.cpu.r[5];
    const stackBase = base.cpu.s[2] * 16;
    const spOffset = base.cpu.physical(base.cpu.s[2], sp) - DS_BASE;
    let opened: number[] = [];
    const inner = base.cpu.interrupt;
    base.cpu.interrupt = (c, number) => {
      inner?.(c, number);
      if (number === 0x21 && c.r[0] >> 8 === 0x3d && (c.flags & 1) === 0) opened.push(c.r[0]);
    };
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.r[5] = bp;
      base.cpu.halted = false;
      base.events.length = 0;
      opened = [];
      arrange(base, next, outdoor);
      if (!tableComplete(base.cpu.memory)) {
        tally.refused++;
        continue;
      }
      answerNow = next() % 2 === 0;
      const answer = answerNow;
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
      let limited = false;
      let expected = 0;
      try {
        expected = callFar(base.cpu, SETUP_ENTRY.segment, SETUP_ENTRY.offset, [GROUP, POSITIONS], STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        limited = true;
      }
      if (base.cpu.halted && !reachedBoard) stopped = true;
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
        stepLimit: STEP_LIMIT,
        events,
        random: (most) => {
          const value = engineRandom(most);
          engineDraws.push([most, value]);
          return value;
        },
        ask: () => answer,
        key: () => {
          const key = engineKey();
          engineKeys.push(key);
          return key;
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
        dos: new DosFiles(files, opened[0] ?? 5),
        allocate: () => allocation,
      };
      const runner = new Runner(script, host);
      let ax = 0;
      let over = false;
      try {
        ax = runner.run('setup', [GROUP, POSITIONS], (sp - 8) & 0xffff, bp, [0, 0]);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        over = true;
        tally.declined[error.message] = (tally.declined[error.message] ?? 0) + 1;
      }
      const board = runner.halted;
      const differs = stackSparingDifference(base.cpu.memory, copy, spOffset);
      const painted = screenDifference(base.cpu.memory, copy);
      tally.trials++;
      tally.draws += engineDraws.length;
      tally.keys += engineKeys.length;
      if (limited) {
        tally.limited++;
        continue;
      }
      if (over) {
        tally.stopped += stopped ? 1 : 0;
        continue;
      }
      tally.board += board ? 1 : 0;
      tally.quick += board ? 0 : 1;
      if (stopped) mismatches.push(`trial ${trial}: the program stopped and the engine went on`);
      else if (reachedBoard !== board) mismatches.push(`trial ${trial}: board ${reachedBoard} against ${board}`);
      else if (differs >= 0) mismatches.push(`trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`trial ${trial}: draws differ`);
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`trial ${trial}: keys differ`);
      else if (!board && (ax & 0xffff) !== (expected & 0xffff)) mismatches.push(`trial ${trial}: returned ${ax} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return { ...tally, mismatches };
  };

  it('lifts the setup', () => {
    expect(lifted!.failures).toEqual({});
    expect(Object.keys(lifted!.script.entries)).toEqual(['setup']);
  });

  it('matches the program in a dungeon', () => {
    const tally = prove(false);
    console.log('dungeon', JSON.stringify({ ...tally, mismatches: undefined }));
    expect(tally.mismatches).toEqual([]);
  }, 900_000);

  it('matches the program outdoors', () => {
    const tally = prove(true);
    console.log('outdoor', JSON.stringify({ ...tally, mismatches: undefined }));
    expect(tally.mismatches).toEqual([]);
  }, 900_000);
});
