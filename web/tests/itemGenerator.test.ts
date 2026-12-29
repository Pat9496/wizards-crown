import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { extractFunctions, type FunctionTarget } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const STEP_LIMIT = 5_000_000;
const STACK_FLOOR = 0xe800;
const CODE_SEGMENT = 0x15ce;
const RETURN_BYTES = 4;
const STALE_BYTES = 0x500;
const LOOT_LIST = 0x832c;
const LOOT_COUNT = 0x8b2c;
const LOOT_BYTES = 8 * 40;

const entry = (physical: number): FunctionTarget => ({ segment: CODE_SEGMENT, offset: physical - CODE_SEGMENT * 16 });

const TARGETS = {
  generator: entry(0x17435),
  roll: entry(0x179bc),
  pick: entry(0x179f4),
  table: entry(0x17a44),
  kind: entry(0x17a75),
  luck: entry(0x17a9f),
  chance: entry(0x17ac7),
} as const;

type Name = keyof typeof TARGETS;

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

function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < STACK_FLOOR; k++) if (a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

describe.skipIf(!findImages().dos)('the random item generator and its helpers against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const records = start?.characters.map((c) => c.record) ?? [];
  const lifted = dos ? extractFunctions(exe!, records, start!.header, (name) => dos.read(name), TARGETS) : undefined;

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

  const functionOf = (name: Name) => lifted!.script.functions[lifted!.script.entries[name]];

  const check = (
    name: Name,
    compareResult: boolean,
    count = TRIALS,
  ): { mismatches: string[]; draws: number; produced: Set<number>; stopped: number; written: number } => {
    const mismatches: string[] = [];
    const produced = new Set<number>();
    let draws = 0;
    let stopped = 0;
    let written = 0;
    const fn = functionOf(name);
    const target = TARGETS[name];
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    const stackBase = base.cpu.s[2] * 16;
    const callerBp = base.cpu.r[5];
    for (let trial = 0; trial < count; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      for (let k = 1; k <= STALE_BYTES; k++) base.cpu.memory[stackBase + ((sp - k) & 0xffff)] = next() & 0xff;
      const put = (offset: number, value: number): void => {
        base.cpu.memory[DS_BASE + offset] = value & 0xff;
      };
      const count16 = next() % 5 === 0 ? next() % 30 : next() % 6;
      put(LOOT_COUNT, count16);
      put(LOOT_COUNT + 1, 0);
      for (let k = 0; k < LOOT_BYTES; k++) put(LOOT_LIST + k, next());
      const loot = base.cpu.memory.slice(DS_BASE + LOOT_LIST, DS_BASE + LOOT_LIST + LOOT_BYTES);
      const given = Array.from({ length: fn.params }, () => (next() % 3 === 0 ? next() & 0xffff : next() % 12));
      const interpretedDraws: Draw[] = [];
      const interpretedRandom = randomSource(trial + 1);
      base.cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = c.farArgument(0);
        const value = interpretedRandom(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      base.cpu.hooks.set(0xfef4, () => undefined);
      const copy = base.cpu.memory.slice();
      const entryPoint = (sp - 2 * given.length - RETURN_BYTES) & 0xffff;
      let expected = 0;
      let programStopped = false;
      try {
        expected = callFar(base.cpu, target.segment, target.offset, given, STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        programStopped = true;
      }
      base.cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineRandom = randomSource(trial + 1);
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
        key: () => 0,
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
      };
      let ax = 0;
      let engineStopped: boolean;
      let reason = '';
      try {
        const runner = new Runner(lifted!.script, host);
        ax = runner.run(name, given, entryPoint, callerBp);
        engineStopped = runner.halted;
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        reason = error.message;
        engineStopped = true;
      }
      draws += engineDraws.length;
      if (programStopped) stopped++;
      for (let k = 0; k < LOOT_BYTES; k++)
        if (base.cpu.memory[DS_BASE + LOOT_LIST + k] !== loot[k]) {
          written++;
          break;
        }
      for (let k = 0; k < 8; k++) produced.add(base.cpu.memory[DS_BASE + LOOT_LIST + (count16 % 40) * 8 + k]);
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      if (programStopped !== engineStopped)
        mismatches.push(`${name} trial ${trial}: the program ${programStopped ? 'stopped' : 'went on'} ${reason}`);
      else if (programStopped) continue;
      else if (differs >= 0)
        mismatches.push(
          `${name} trial ${trial}: memory differs at 0x${differs.toString(16)} (program ${base.cpu.memory[DS_BASE + differs]}, engine ${copy[DS_BASE + differs]})`,
        );
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`${name} trial ${trial}: draws differ`);
      else if (compareResult && ax !== expected) mismatches.push(`${name} trial ${trial}: returned ${ax} against ${expected}`);
      else if (fn.stack) {
        const low = (entryPoint - (fn.bp ?? 0)) & 0xffff;
        const high = entryPoint + RETURN_BYTES + 2 * given.length;
        for (let k = low; k < high; k++)
          if (base.cpu.memory[stackBase + k] !== copy[stackBase + k]) {
            mismatches.push(`${name} trial ${trial}: stack frame differs at 0x${k.toString(16)}`);
            break;
          }
      }
      if (mismatches.length >= 5) break;
    }
    return { mismatches, draws, produced, stopped, written };
  };

  it('lifts the generator, which keeps its frame in the stack segment, and its six helpers', () => {
    expect(lifted).toBeDefined();
    expect(lifted!.failures).toEqual({});
    for (const name of Object.keys(TARGETS) as Name[]) expect(lifted!.script.entries[name]).toBeDefined();
    expect(functionOf('generator').stack).toBe(true);
    expect(JSON.stringify(lifted!.script.functions)).not.toContain('lib_17435');
  });

  for (const name of Object.keys(TARGETS) as Name[]) {
    it(`runs ${name} like the program, from random memory and random stale stack bytes`, () => {
      const { mismatches, draws, produced, stopped, written } = check(name, name !== 'generator');
      console.log(`item ${name}: ${TRIALS} trials, ${draws} draws, ${written} changed the loot list, ${stopped} stopped by the program`);
      expect(mismatches).toEqual([]);
      expect(draws).toBeGreaterThan(0);
      if (name === 'generator') expect(written).toBeGreaterThan(TRIALS / 2);
      expect(produced.size).toBeGreaterThan(0);
    }, 3_600_000);
  }
});
