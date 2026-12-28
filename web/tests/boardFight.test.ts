import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { BOARD_FUNCTIONS, liftBoardFight, liftFightLoop, runBoardFunction, type BoardScripts } from '../src/game/dungeon/boardFight.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Script, Stmt } from '../src/game/dungeon/routines/script.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = Number(process.env.WC_BOARD_TRIALS ?? (process.env.WC_PARITY_FULL ? 3000 : 400));
const ONLY = process.env.WC_BOARD_ONLY;
const FIRST = Number(process.env.WC_BOARD_FROM ?? 0);
const RECORD_SIZE = 162;
const PARTY_BASE = 0x6df7;
const FIGHTERS = 0x7c58;
const FIGHTER_SIZE = 50;
const MONSTER_TABLE_POINTER = 0x7c56;
const MONSTER_TABLE = 0x9400;
const MONSTER_SIZE = 56;
const MONSTER_KINDS = 8;
const SIDES = 0x82d4;
const OPPONENTS = 0x82f4;
const STEP_LIMIT = 30_000_000;
const STACK_FLOOR = 0xe800;
const SLOT_BYTE = 0x52;
const RETURN_BYTES = 4;
const PROGRAM_MODE = 0x6df2;
const LOOT_COUNT = 0x8b2c;
const PICK_UP = new Set(['f_05430', 'f_05568']);

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function randomSource(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => next() % (most + 1);
}

function keySource(seed: number): () => number {
  const next = sequence(seed * 31 + 7);
  return () => next() & 0xff;
}

function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < STACK_FLOOR; k++) if (a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

const BOARD_ENTRY = 0x6a0f;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_N = 0x6e;
const PARTY_SIZES = [1, 3, 5, 8, 2, 4, 6, 7];
const FIGHTS = 6;
const KEYS_PER_FIGHT = 500;
const SAMPLES_PER_FIGHT = 3;
const FIGHT_KEYS = [0x0d, 0x31, 0x32, 0x78, 0x79, 0x20, 0x61, 0x6e, 0x38, 0x6b, 0x69, 0x6a, 0x6c, 0x1b, 0x66, 0x63, 0x73, 0x74];
const VOID_RETURNS = new Set(['f_08e4c', 'f_1088b', 'f_0bba8', 'f_0beec', 'f_0bf93']);
const MUTATION_FIRST = 0x7a80;
const MUTATION_LAST = 0x8400;

interface Sample {
  data: Uint8Array;
  registers: Uint16Array;
  segments: Uint16Array;
  args: number[];
}

function returns(script: Script, name: string, seen = new Set<string>()): boolean | undefined {
  if (seen.has(name)) return undefined;
  seen.add(name);
  const fn = script.functions[name];
  if (!fn) return false;
  let all: boolean | undefined;
  const visit = (body: readonly Stmt[]): void => {
    for (const stmt of body) {
      if (stmt.k === 'ret') all = (all ?? true) && stmt.v !== undefined;
      if (stmt.k === 'call' && /^j_/.test(stmt.fn)) {
        const inner = returns(script, stmt.fn, seen);
        if (inner !== undefined) all = (all ?? true) && inner;
      }
      if (stmt.k === 'if') {
        visit(stmt.yes);
        visit(stmt.no);
      }
      if (stmt.k === 'switch') {
        stmt.cases.forEach(visit);
        visit(stmt.otherwise);
      }
      if (stmt.k === 'loop') visit(stmt.body);
    }
  };
  visit(fn.body);
  return all;
}

const ITEM_CHOICES = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];

describe.skipIf(!findImages().dos)('the board fight functions against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const records = start?.characters.map((c) => c.record) ?? [];
  const lifted: BoardScripts | undefined = dos ? liftBoardFight(exe!, records, start!.header, (name) => dos.read(name)) : undefined;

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

  const samples = new Map<string, Sample[]>();
  let general: Sample | undefined;

  const capture = (seed: number): void => {
    const next = sequence(seed * 97 + 5);
    const size = PARTY_SIZES[seed % PARTY_SIZES.length];
    const characters = start!.characters.slice(0, size);
    const header = start!.header.slice();
    header[0] = size;
    const random = randomSource(seed + 1000);
    const loop = new DungeonLoop({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src').slice(0, 900),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: characters.map((c) => {
        const record = c.record.slice();
        for (let slot = 0; slot < 10; slot++) {
          const at = SLOT_BYTE + slot * 8;
          record[at] = ITEM_CHOICES[next() % ITEM_CHOICES.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
        return record;
      }),
      header,
      random,
      files: dos!,
      entry: { columns: characters.map(() => 11), rows: characters.map(() => 4), facing: characters.map(() => 0) },
      inline: true,
    });
    loop.start();
    loop.snapshot();
    loop.press(KEY_A);
    const cpu = loop.machine.cpu;
    const counts = new Map<string, number>();
    for (const [which, spec] of Object.entries(BOARD_FUNCTIONS)) {
      cpu.watches.set(spec.physical, (c) => {
        const taken = counts.get(which) ?? 0;
        if (taken >= SAMPLES_PER_FIGHT) return;
        counts.set(which, taken + 1);
        const nearCall = c.read8(c.s[1], (c.ip - 4) & 0xffff) === 0x0e && c.argument(0) === c.s[1];
        const offset = nearCall ? 1 : 0;
        const args = Array.from({ length: spec.params }, (_, k) => c.argument(offset + k));
        const sample: Sample = {
          data: c.memory.slice(DS_BASE, DS_BASE + SEGMENT_SIZE),
          registers: Uint16Array.from(c.r),
          segments: Uint16Array.from(c.s),
          args,
        };
        if (nearCall) {
          sample.registers[4] = (sample.registers[4] + 2) & 0xffff;
        }
        samples.set(which, [...(samples.get(which) ?? []), sample]);
      });
    }
    cpu.watches.set(BOARD_ENTRY, (c) => {
      general ??= {
        data: c.memory.slice(DS_BASE, DS_BASE + SEGMENT_SIZE),
        registers: Uint16Array.from(c.r),
        segments: Uint16Array.from(c.s),
        args: [],
      };
    });
    loop.press(KEY_F);
    loop.press(KEY_N);
    const keys = sequence(seed * 131 + 9);
    for (let k = 0; k < KEYS_PER_FIGHT; k++) {
      try {
        loop.press(FIGHT_KEYS[keys() % FIGHT_KEYS.length]);
      } catch {
        break;
      }
    }
  };

  if (dos) for (let seed = 1; seed <= FIGHTS; seed++) capture(seed);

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
    }
    memory[DS_BASE + MONSTER_TABLE_POINTER] = MONSTER_TABLE & 0xff;
    memory[DS_BASE + MONSTER_TABLE_POINTER + 1] = MONSTER_TABLE >> 8;
    for (let kind = 0; kind < MONSTER_KINDS; kind++) {
      const at = MONSTER_TABLE + kind * MONSTER_SIZE;
      for (let k = 0; k < MONSTER_SIZE; k++) put(at + k, next() % 4 === 0 ? 0 : next());
    }
    for (let k = 0x7a80; k < 0x7c56; k++) put(k, next() % 4 === 0 ? next() : next() % 40);
    for (let k = 0x8290; k < 0x8400; k++) put(k, next() % 4 === 0 ? next() : next() % 40);
    for (let k = 0; k < 32; k++) {
      const at = FIGHTERS + k * FIGHTER_SIZE;
      for (let j = 0; j < FIGHTER_SIZE; j++) put(at + j, next() % 5 === 0 ? 0 : next() % 3 === 0 ? next() : next() % 40);
      put(at, k < 8 ? next() % 8 : next() % MONSTER_KINDS);
      put(at + 3, [0, 1, 2, 3, 3, 3, next()][next() % 7]);
    }
    for (let k = 0; k < 32; k++) {
      put(SIDES + k, next() % 7 === 0 ? next() : k < 8 ? 0 : 1);
      put(OPPONENTS + k, next() % 4 === 0 ? 0x80 | next() : next() % 32);
    }
  };

  interface Tally {
    trials: number;
    compared: number;
    draws: number;
    stopped: number;
    texts: number;
    slow: number;
    active: number;
    oracle: number;
    valued: boolean;
    samples: number;
  }

  const check = (which: string, count: number): { mismatches: string[]; tally: Tally } => {
    const mismatches: string[] = [];
    const tally: Tally = {
      trials: 0,
      compared: 0,
      draws: 0,
      stopped: 0,
      texts: 0,
      slow: 0,
      active: 0,
      oracle: 0,
      valued: false,
      samples: samples.get(which)?.length ?? 0,
    };
    const spec = BOARD_FUNCTIONS[which];
    const valued = returns(lifted!.script, lifted!.script.entries[which]) === true && !VOID_RETURNS.has(which);
    tally.valued = valued;
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    const registers0 = Uint16Array.from(base.cpu.r);
    const segments0 = Uint16Array.from(base.cpu.s);
    for (let trial = FIRST; trial < count; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r.set(registers0);
      base.cpu.s.set(segments0);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      const own = samples.get(which) ?? [];
      const sample = own.length > 0 && trial % 4 !== 3 ? own[trial % own.length] : trial % 2 === 0 ? general : undefined;
      let given: number[];
      if (sample === undefined) {
        arrange(base, next);
        given = Array.from({ length: spec.params }, () => (next() % 3 === 0 ? next() % STACK_FLOOR : next() % 32));
        if (PICK_UP.has(which)) {
          const memory = base.cpu.memory;
          memory[DS_BASE + PROGRAM_MODE] = [1, 3, 5, 1, 3][next() % 5];
          memory[DS_BASE + LOOT_COUNT] = next() % 3 === 0 ? next() : next() % 12;
          memory[DS_BASE + LOOT_COUNT + 1] = 0;
          const pointer = (): number =>
            next() % 5 === 0 ? next() % STACK_FLOOR : PARTY_BASE + (next() % 8) * RECORD_SIZE + SLOT_BYTE + (next() % 10) * 8;
          const who = next() % 3 === 0 ? 8 + (next() % 3) : next() % 8;
          given = which === 'f_05430' ? [who, pointer(), next() % 10] : [pointer(), who];
        }
      } else {
        base.cpu.memory.set(sample.data, DS_BASE);
        base.cpu.r.set(sample.registers);
        base.cpu.s.set(sample.segments);
        const real = own.includes(sample) && trial % 2 === 0;
        given = real
          ? sample.args.slice()
          : Array.from({ length: spec.params }, (_, k) =>
              next() % 4 === 0 ? next() % STACK_FLOOR : own.includes(sample) && next() % 2 === 0 ? sample.args[k] : next() % 32,
            );
        if (!real)
          for (let edits = 1 + (next() % 12); edits > 0; edits--) {
            const at = MUTATION_FIRST + (next() % (MUTATION_LAST - MUTATION_FIRST));
            base.cpu.memory[DS_BASE + at] = next() % 3 === 0 ? next() & 0xff : next() % 40;
          }
      }
      const entrySp = base.cpu.r[4];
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
      const before = base.cpu.memory.slice();
      const copy = base.cpu.memory.slice();
      let expected = 0;
      let stopped = false;
      let stoppedBy = '';
      const entryPoint = (entrySp - 2 * given.length - RETURN_BYTES) & 0xffff;
      const callerBp = base.cpu.r[5];
      const stackBase = base.cpu.s[2] * 16;
      try {
        expected = callFar(base.cpu, spec.target.segment, spec.target.offset, given, STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        if (/did not finish/.test(error.message)) {
          tally.slow++;
          tally.trials++;
          continue;
        }
        if (/is not supported|Unknown opcode/.test(error.message)) {
          tally.oracle++;
          tally.trials++;
          continue;
        }
        stopped = true;
        stoppedBy = error.message;
      }
      base.cpu.r[4] = entrySp;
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
        randomItem: () => {
          throw new ScriptError('A random item is left to the host');
        },
      };
      let outcome: { ax: number; over: boolean };
      let reason = '';
      try {
        const result = runBoardFunction(lifted!, which, host, given, entryPoint, callerBp);
        outcome = { ax: result.value, over: result.halted };
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        reason = error.message;
        outcome = { ax: 0, over: true };
      }
      tally.trials++;
      tally.draws += engineDraws.length;
      if (!outcome.over && (engineDraws.length > 0 || events.length > 0 || firstDifference(before, copy) >= 0)) tally.active++;
      tally.stopped += outcome.over ? 1 : 0;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      if (stopped !== outcome.over)
        mismatches.push(
          `${which} trial ${trial}: the program ${stopped ? 'stopped ' + stoppedBy : 'went on'} ${reason} args ${given.join(',')}`,
        );
      else if (stopped) continue;
      else if (differs >= 0)
        mismatches.push(
          `${which} trial ${trial}: memory differs at 0x${differs.toString(16)} (program ${base.cpu.memory[DS_BASE + differs]}, engine ${copy[DS_BASE + differs]}, args ${given.join(',')})`,
        );
      else if (painted >= 0) mismatches.push(`${which} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${which} trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws))
        mismatches.push(
          `${which} trial ${trial}: draws differ args ${given.join(',')} engine ${JSON.stringify(engineDraws)} program ${JSON.stringify(interpretedDraws)}`,
        );
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`${which} trial ${trial}: keys differ`);
      else if (valued && outcome.ax !== (expected & 0xffff))
        mismatches.push(`${which} trial ${trial}: returned ${outcome.ax} against ${expected & 0xffff} args ${given.join(',')}`);
      else tally.compared++;
      if (mismatches.length >= 5) break;
    }
    return { mismatches, tally };
  };

  it('lifts every function of the first layers without failures', () => {
    expect(lifted).toBeDefined();
    expect(lifted!.failures).toEqual({});
    expect(Object.keys(lifted!.script.entries).sort()).toEqual(Object.keys(BOARD_FUNCTIONS).sort());
  }, 600_000);

  it('lifts the whole fight loop with every helper provided', () => {
    const loop = liftFightLoop(exe!, records, start!.header, (name) => dos!.read(name));
    expect(loop.failures).toEqual({});
    expect(loop.functions).toBeGreaterThan(1000);
    expect(loop.unprovided).toEqual([]);
    expect(loop.left).toEqual([]);
  }, 600_000);

  it('captures real calls of functions that the program enters by a near call after pushing the code segment', () => {
    for (const which of ['f_06f18', 'f_06ff3', 'f_06eab', 'f_08be2', 'f_0d4b9']) expect(samples.get(which)?.length ?? 0).toBeGreaterThan(0);
    expect(general).toBeDefined();
  });

  for (const which of Object.keys(BOARD_FUNCTIONS)) {
    if (ONLY && !which.includes(ONLY)) continue;
    it(`runs ${which} like the program`, () => {
      const { mismatches, tally } = check(which, TRIALS);
      expect(tally.compared + tally.oracle + tally.slow + tally.stopped).toBe(tally.trials);
      expect(tally.compared).toBeGreaterThan(tally.trials * 0.8);
      expect(mismatches).toEqual([]);
    }, 600_000);
  }
});
