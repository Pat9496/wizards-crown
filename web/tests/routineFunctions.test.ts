import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { Cpu } from '../src/game/cpu86.ts';
import { DungeonMachine, type Event } from '../src/game/dungeonMachine.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { Runner, ScriptError } from '../src/game/dungeon/routines/runner.ts';
import { extractDos } from '../src/game/dungeon/routines/extract.ts';
import type { Script } from '../src/game/dungeon/routines/script.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const TRIALS = process.env.WC_PARITY_FULL ? 600 : 80;
const SELECTOR = 0x7311;
const SPEED = 0x6df5;
const KEYS = [0x78, 0x0d, 0x61, 0x31, 0x20, 0x79, 0x6e];
const TEXT_AT = 0xa000;

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function divide(dividend: number, divisor: number, unsigned = false): { quotient: number; remainder: number } {
  const cpu = new Cpu();
  cpu.memory.set(
    [
      0xb8,
      dividend & 0xff,
      (dividend >> 8) & 0xff,
      0xbb,
      divisor & 0xff,
      (divisor >> 8) & 0xff,
      ...(unsigned ? [0x31, 0xd2, 0xf7, 0xf3] : [0x99, 0xf7, 0xfb]),
    ],
    0x1000,
  );
  cpu.s[1] = 0x100;
  cpu.s[2] = 0x200;
  cpu.s[3] = 0x300;
  cpu.r[4] = 0x1000;
  cpu.ip = 0;
  for (let k = 0; k < 4; k++) cpu.step();
  return { quotient: cpu.r[0], remainder: cpu.r[2] };
}

function scriptDivision(dividend: number, divisor: number, unsigned = false): { quotient: number; remainder: number } {
  const script: Script = {
    entries: { x: 'f' },
    functions: {
      f: {
        params: 2,
        body: [
          {
            k: 'call',
            t: 0,
            fn: unsigned ? 'udivide' : 'divide',
            args: [
              { k: 'arg', i: 0 },
              { k: 'arg', i: 1 },
            ],
          },
          {
            k: 'call',
            t: 1,
            fn: unsigned ? 'uremainder' : 'remainder',
            args: [
              { k: 'arg', i: 0 },
              { k: 'arg', i: 1 },
            ],
          },
          { k: 'store', w: 2, at: { k: 'n', v: 0 }, v: { k: 't', i: 0 } },
          { k: 'store', w: 2, at: { k: 'n', v: 2 }, v: { k: 't', i: 1 } },
          { k: 'ret' },
        ],
      },
    },
  };
  const memory = new Uint8Array(SEGMENT_SIZE);
  new Runner(script, { memory, base: 0, events: [], random: () => 0, ask: () => true, key: () => 0 }).run('x', [dividend, divisor]);
  return { quotient: memory[0] | (memory[1] << 8), remainder: memory[2] | (memory[3] << 8) };
}

describe('signed division in scripts', () => {
  it('gives the quotient and remainder of the 8086 instruction', () => {
    const next = sequence(3);
    const edges = [0, 1, 0xffff, 0x7fff, 0x8000, 0x8001, 2, 0xfffe];
    const pairs: [number, number][] = [];
    for (const a of edges) for (const b of edges) pairs.push([a, b]);
    for (let k = 0; k < 4000; k++) pairs.push([next() & 0xffff, [1, 2, 3, 4, 7, 0xffff, 0xfffc][next() % 7] ?? next() & 0xffff]);
    for (let k = 0; k < 2000; k++) pairs.push([next() & 0xffff, next() & 0xffff]);
    for (const [a, b] of pairs) {
      if (b === 0) {
        expect(() => scriptDivision(a, b)).toThrow(ScriptError);
        continue;
      }
      expect(scriptDivision(a, b), `${a} / ${b}`).toEqual(divide(a, b));
    }
  });
});

describe('unsigned division in scripts', () => {
  it('gives the quotient and remainder of the 8086 instruction', () => {
    const next = sequence(11);
    const edges = [0, 1, 0xffff, 0x7fff, 0x8000, 0x8001, 2, 0xfffe];
    const pairs: [number, number][] = [];
    for (const a of edges) for (const b of edges) pairs.push([a, b]);
    for (let k = 0; k < 4000; k++) pairs.push([next() & 0xffff, [1, 2, 3, 4, 7, 0xffff, 0xfffc][next() % 7] ?? next() & 0xffff]);
    for (let k = 0; k < 2000; k++) pairs.push([next() & 0xffff, next() & 0xffff]);
    for (const [a, b] of pairs) {
      if (b === 0) {
        expect(() => scriptDivision(a, b, true)).toThrow(ScriptError);
        continue;
      }
      expect(scriptDivision(a, b, true), `${a} / ${b}`).toEqual(divide(a, b, true));
    }
  });
});

describe('square routine functions against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const records = start?.characters.map((c) => c.record);
  let keys: () => number = () => 0x78;

  const build = (): DungeonMachine =>
    new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: records!,
      header: start!.header,
      random: () => 0,
      ask: () => true,
      key: () => keys(),
    });

  const script = (): Script => extractDos(exe!, records!, start!.header, (name) => dos!.read(name)).script;

  const compare = (
    name: string,
    physical: number,
    segment: number,
    offset: number,
    prepare: (machine: DungeonMachine, next: () => number) => number[],
    compareResult: boolean,
  ): string[] => {
    const functions = script();
    const label = `f_${physical.toString(16).padStart(5, '0')}`;
    expect(functions.functions[label], `${label} lifted`).toBeDefined();
    const standalone: Script = { entries: { x: label }, functions: functions.functions };
    const mismatches: string[] = [];
    const machine = build();
    machine.placeParty();
    const snapshot = machine.cpu.memory.slice();
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      machine.cpu.memory.set(snapshot);
      machine.events.length = 0;
      const args = prepare(machine, next);
      const copy = machine.cpu.memory.slice();
      const stream = sequence(trial + 91);
      keys = () => KEYS[stream() % KEYS.length];
      const expected = callFar(machine.cpu, segment, offset, args, 5_000_000);
      const mirror = sequence(trial + 91);
      const events: Event[] = [];
      let actual: number;
      try {
        actual = new Runner(standalone, {
          memory: copy,
          base: DS_BASE,
          events,
          random: () => 0,
          ask: () => true,
          key: () => KEYS[mirror() % KEYS.length],
        }).run('x', args);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        mismatches.push(`${name} trial ${trial}: ${error.message}`);
        continue;
      }
      let differs = -1;
      for (let k = 0; k < SEGMENT_SIZE; k++)
        if (machine.cpu.memory[DS_BASE + k] !== copy[DS_BASE + k]) {
          differs = k;
          break;
        }
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(machine.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      else if (compareResult && actual !== expected) mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return mismatches;
  };

  it('compares strings without regard to case like the program', () => {
    if (!dos) return;
    const letters = 'abcXYZ09 ._-@[`{'.split('').map((c) => c.charCodeAt(0));
    const mismatches = compare(
      'compare',
      0x21dfe,
      0x2100,
      0xdfe,
      (machine, next) => {
        const memory = machine.cpu.memory;
        const first = TEXT_AT;
        const second = TEXT_AT + 0x100;
        const length = next() % 6;
        const same = next() % 3 !== 0;
        for (let k = 0; k <= length; k++) {
          const letter = k === length ? 0 : letters[next() % letters.length];
          memory[DS_BASE + first + k] = letter;
          const folded = same && k < length ? (next() % 2 ? letter ^ 0x20 : letter) : k === length ? 0 : letters[next() % letters.length];
          memory[DS_BASE + second + k] = k === length && same ? 0 : folded;
        }
        if (next() % 4 === 0) memory[DS_BASE + second + (next() % (length + 1))] = letters[next() % letters.length];
        return [first, second];
      },
      true,
    );
    expect(mismatches).toEqual([]);
  }, 120_000);

  it('dispatches the door lock levels like the program', () => {
    if (!dos) return;
    const mismatches = compare(
      'levels',
      0x1cc7f,
      0x1cc7,
      0x000f,
      (_machine, next) => {
        return [5 + (next() % 4)];
      },
      false,
    );
    expect(mismatches).toEqual([]);
  }, 120_000);

  it('waits and calls through the table in the data segment like the program', () => {
    if (!dos) return;
    const mismatches = compare(
      'table',
      0x1a011,
      0x1a01,
      0x1,
      (machine, next) => {
        const memory = machine.cpu.memory;
        memory[DS_BASE + SELECTOR] = 1 + (next() % 12);
        memory[DS_BASE + SPEED] = next() % 4;
        memory[DS_BASE + 0x6de3] = next() & 0x1f;
        memory[DS_BASE + 0x6df1] = next() % 2 === 0 ? 0xff : next() & 0x3;
        memory[DS_BASE + 0x8c64] = next() & 1;
        return [];
      },
      false,
    );
    expect(mismatches).toEqual([]);
  }, 300_000);

  it('waits without touching the data segment', () => {
    if (!dos) return;
    const machine = build();
    machine.placeParty();
    const snapshot = machine.cpu.memory.slice();
    for (let trial = 0; trial < 40; trial++) {
      const next = sequence(trial + 5);
      machine.cpu.memory.set(snapshot);
      machine.cpu.memory[DS_BASE + SPEED] = next() % 6;
      const before = machine.cpu.memory.slice();
      callFar(machine.cpu, 0, 0xfef4, [next() % 2], 5_000_000);
      for (let k = 0; k < SEGMENT_SIZE; k++)
        if (machine.cpu.memory[DS_BASE + k] !== before[DS_BASE + k]) throw new Error(`data segment differs at 0x${k.toString(16)}`);
    }
  }, 120_000);
});
