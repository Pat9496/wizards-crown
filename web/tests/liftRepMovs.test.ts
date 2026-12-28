import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { callNear } from '../src/game/dosMachine.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const PATCH_AT = 0x8b0;
const SOURCE = 0x7900;
const TARGET = 0x7a00;
const FINAL_SI = 0x78e4;
const FINAL_DI = 0x78e6;
const FINAL_CX = 0x78e8;
const AREA = 0x100;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

const word = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff];

const copy = (count: number, wide: boolean): number[] => [
  0xb9,
  ...word(count),
  0xbe,
  ...word(SOURCE),
  0xbf,
  ...word(TARGET),
  0xfc,
  0xf3,
  wide ? 0xa5 : 0xa4,
  0x89,
  0x36,
  ...word(FINAL_SI),
  0x89,
  0x3e,
  ...word(FINAL_DI),
  0x89,
  0x0e,
  ...word(FINAL_CX),
  0xc3,
];

describe.skipIf(!findImages().dos)('a repeated string copy with a known count lifted from the program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const original = dos?.read('wc.exe');

  const lift = (code: number[]) => {
    const exe = original!.slice();
    const header = ((exe[8] | (exe[9] << 8)) * 16) | 0;
    exe.set(code, header + PATCH_AT);
    const records = start!.characters.map((c) => c.record);
    const result = extractFunctions(exe, records, start!.header, (name) => dos!.read(name), { copy: { segment: 0, offset: PATCH_AT } });
    return { exe, records, ...result };
  };

  const run = (count: number, wide: boolean): string[] => {
    const { exe, records, script, failures } = lift(copy(count, wide));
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
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      machine.cpu.memory.set(snapshot);
      const memory = machine.cpu.memory;
      for (let k = 0; k < AREA; k++) {
        memory[DS_BASE + SOURCE + k] = next() & 0xff;
        memory[DS_BASE + TARGET + k] = next() & 0xff;
      }
      const lifted = memory.slice();
      machine.cpu.s[0] = 0x2225;
      callNear(machine.cpu, 0, PATCH_AT, [], 100_000);
      const host: Host = { memory: lifted, base: DS_BASE, events: [], random: () => 0, ask: () => true, key: () => 0 };
      new Runner(script, host).run('copy', []);
      for (let k = 0; k < 0x10000; k++)
        if (memory[DS_BASE + k] !== lifted[DS_BASE + k]) {
          mismatches.push(`trial ${trial}: ${count} ${wide ? 'words' : 'bytes'}: memory differs at 0x${k.toString(16)}`);
          break;
        }
      if (mismatches.length >= 5) break;
    }
    return mismatches;
  };

  it('copies words like the program', () => {
    for (const count of [0, 1, 4, 9, 32]) expect(run(count, true)).toEqual([]);
  }, 600_000);

  it('copies bytes like the program', () => {
    for (const count of [0, 1, 5, 17, 32]) expect(run(count, false)).toEqual([]);
  }, 600_000);

  it('leaves a copy of more than 32 units to the program', () => {
    expect(Object.keys(lift(copy(33, true)).failures)).toEqual(['copy']);
  }, 600_000);
});
