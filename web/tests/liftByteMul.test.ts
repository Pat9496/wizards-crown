import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { callNear } from '../src/game/dosMachine.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const PATCH_AT = 0x8b0;
const SOURCE = 0x78e0;
const MULTIPLIER = 0x78e2;
const RESULT = 0x78e4;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

const word = (value: number): number[] => [value & 0xff, (value >> 8) & 0xff];

const BYTE_MULTIPLY = [0xa1, ...word(SOURCE), 0x8a, 0x0e, ...word(MULTIPLIER), 0xf6, 0xe1, 0xa3, ...word(RESULT), 0xc3];
const BYTE_MULTIPLY_BY_BH = [0xa1, ...word(SOURCE), 0x8b, 0x1e, ...word(MULTIPLIER), 0xf6, 0xe7, 0xa3, ...word(RESULT), 0xc3];

describe.skipIf(!findImages().dos)('a byte multiplication lifted from the program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const original = dos?.read('wc.exe');

  const run = (code: number[]): string[] => {
    const exe = original!.slice();
    const header = ((exe[8] | (exe[9] << 8)) * 16) | 0;
    exe.set(code, header + PATCH_AT);
    const records = start!.characters.map((c) => c.record);
    const { script, failures } = extractFunctions(exe, records, start!.header, (name) => dos!.read(name), {
      multiply: { segment: 0, offset: PATCH_AT },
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
    let highBytes = 0;
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      machine.cpu.memory.set(snapshot);
      const source = next() & 0xffff;
      const multiplier = next() & 0xffff;
      const memory = machine.cpu.memory;
      memory[DS_BASE + SOURCE] = source & 0xff;
      memory[DS_BASE + SOURCE + 1] = source >> 8;
      memory[DS_BASE + MULTIPLIER] = multiplier & 0xff;
      memory[DS_BASE + MULTIPLIER + 1] = multiplier >> 8;
      const copy = memory.slice();
      machine.cpu.s[0] = 0x2225;
      callNear(machine.cpu, 0, PATCH_AT, [], 100_000);
      const host: Host = { memory: copy, base: DS_BASE, events: [], random: () => 0, ask: () => true, key: () => 0 };
      new Runner(script, host).run('multiply', []);
      const program = memory[DS_BASE + RESULT] | (memory[DS_BASE + RESULT + 1] << 8);
      const engine = copy[DS_BASE + RESULT] | (copy[DS_BASE + RESULT + 1] << 8);
      if (source > 0xff) highBytes++;
      if (program !== engine)
        mismatches.push(`trial ${trial}: source ${source}, multiplier ${multiplier}: program ${program}, engine ${engine}`);
      if (mismatches.length >= 5) break;
    }
    expect(highBytes).toBeGreaterThan(TRIALS / 2);
    return mismatches;
  };

  it('multiplies the low byte of ax by a byte register like the program, whatever the high bytes hold', () => {
    expect(run(BYTE_MULTIPLY)).toEqual([]);
  }, 600_000);

  it('multiplies by the high half of bx like the program', () => {
    expect(run(BYTE_MULTIPLY_BY_BH)).toEqual([]);
  }, 600_000);
});
