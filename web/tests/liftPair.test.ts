import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { callNear } from '../src/game/dosMachine.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const PATCH_AT = 0x8b0;
const CALLEE_AT = PATCH_AT + 0x40;
const A_LOW = 0x78e0;
const A_HIGH = 0x78e2;
const B_LOW = 0x78e4;
const B_HIGH = 0x78e6;
const R_LOW = 0x78e8;
const R_HIGH = 0x78ea;
const FLAG = 0x78ec;
const COUNT = 0x78ee;
const TOTAL = 0x78f0;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const EDGES = [0, 1, 2, 0x7fff, 0x8000, 0xfffe, 0xffff];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

const word = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff];
const loadAx = (at: number): number[] => [0xa1, ...word(at)];
const loadBx = (at: number): number[] => [0x8b, 0x1e, ...word(at)];
const storeAx = (at: number): number[] => [0xa3, ...word(at)];
const storeBx = (at: number): number[] => [0x89, 0x1e, ...word(at)];
const storeConstant = (at: number, value: number): number[] => [0xc7, 0x06, ...word(at), ...word(value)];
const relative = (from: number, to: number): number[] => word(to - from);

function pairCallee(low: number[], high: number[]): number[] {
  return [
    ...loadAx(A_LOW),
    ...loadBx(A_HIGH),
    ...low,
    ...high,
    0x72,
    0x07,
    ...storeConstant(FLAG, 0),
    0xc3,
    ...storeConstant(FLAG, 1),
    0xc3,
  ];
}

function pairProgram(callee: number[]): { entry: number[]; callee: number[] } {
  const entry = [0xe8, 0, 0, ...storeAx(R_LOW), ...storeBx(R_HIGH), 0xc3];
  entry.splice(1, 2, ...relative(PATCH_AT + 3, CALLEE_AT));
  return { entry, callee };
}

const SUBTRACT = pairProgram(pairCallee([0x2b, 0x06, ...word(B_LOW)], [0x1b, 0x1e, ...word(B_HIGH)]));
const ADD = pairProgram(pairCallee([0x03, 0x06, ...word(B_LOW)], [0x13, 0x1e, ...word(B_HIGH)]));

const SUM = [
  ...loadAx(COUNT),
  0x85,
  0xc0,
  0x74,
  0x0b,
  0x01,
  0x06,
  ...word(TOTAL),
  0xff,
  0x0e,
  ...word(COUNT),
  0xe8,
  ...relative(PATCH_AT + 18, PATCH_AT),
  0xc3,
];

describe.skipIf(!findImages().dos)('register pairs, carries and recursion lifted from the program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const original = dos?.read('wc.exe');

  const run = (
    parts: Array<[number, number[]]>,
    prepare: (memory: Uint8Array, next: () => number) => void,
    watched: number[],
  ): string[] => {
    const exe = original!.slice();
    const header = ((exe[8] | (exe[9] << 8)) * 16) | 0;
    for (const [at, code] of parts) exe.set(code, header + at);
    const records = start!.characters.map((c) => c.record);
    const { script, failures } = extractFunctions(exe, records, start!.header, (name) => dos!.read(name), {
      entry: { segment: 0, offset: PATCH_AT },
    });
    expect(failures).toEqual({});
    const machine = new DungeonMachine({
      exe,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records,
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
    const snapshot = machine.cpu.memory.slice();
    const mismatches: string[] = [];
    for (let trial = 0; trial < TRIALS && mismatches.length < 5; trial++) {
      const next = sequence(trial + 1);
      machine.cpu.memory.set(snapshot);
      prepare(machine.cpu.memory, next);
      const copy = machine.cpu.memory.slice();
      machine.cpu.s[0] = 0x2225;
      callNear(machine.cpu, 0, PATCH_AT, [], 1_000_000);
      const host: Host = { memory: copy, base: DS_BASE, events: [], random: () => 0, ask: () => true, key: () => 0 };
      new Runner(script, host).run('entry', []);
      for (const at of watched) {
        const program = machine.cpu.memory[DS_BASE + at] | (machine.cpu.memory[DS_BASE + at + 1] << 8);
        const engine = copy[DS_BASE + at] | (copy[DS_BASE + at + 1] << 8);
        if (program !== engine) mismatches.push(`trial ${trial}: word 0x${at.toString(16)} program ${program}, engine ${engine}`);
      }
    }
    return mismatches;
  };

  const operands = (memory: Uint8Array, next: () => number): void => {
    const pick = (): number => (next() % 3 === 0 ? EDGES[next() % EDGES.length] : next() & 0xffff);
    for (const [at, value] of [
      [A_LOW, pick()],
      [A_HIGH, pick()],
      [B_LOW, pick()],
      [B_HIGH, pick()],
    ])
      memory.set(word(value), DS_BASE + at);
  };

  it('returns bx next to ax from a called function, and carries a borrow into the high word', () => {
    expect(
      run(
        [
          [PATCH_AT, SUBTRACT.entry],
          [CALLEE_AT, SUBTRACT.callee],
        ],
        operands,
        [R_LOW, R_HIGH, FLAG],
      ),
    ).toEqual([]);
  }, 600_000);

  it('carries an addition into the high word and branches on the carry out', () => {
    expect(
      run(
        [
          [PATCH_AT, ADD.entry],
          [CALLEE_AT, ADD.callee],
        ],
        operands,
        [R_LOW, R_HIGH, FLAG],
      ),
    ).toEqual([]);
  }, 600_000);

  it('lifts a function that calls itself', () => {
    expect(
      run(
        [[PATCH_AT, SUM]],
        (memory, next) => {
          memory.set(word(next() % 40), DS_BASE + COUNT);
          memory.set(word(next() & 0xff), DS_BASE + TOTAL);
        },
        [COUNT, TOTAL],
      ),
    ).toEqual([]);
  }, 600_000);
});
