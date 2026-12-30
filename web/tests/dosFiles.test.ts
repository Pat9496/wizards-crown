import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadMachine, callFar } from '../src/game/dosMachine.ts';
import { installDosEnvironment } from '../src/game/dosEnvironment.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { ENGINE_LIBRARY } from '../src/game/dungeon/routines/library.ts';
import { Runner } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';

const DS_BASE = 0x2225 * 16;
const FULL = Boolean(process.env.WC_PARITY_FULL);
const TRIALS = FULL ? 3000 : 400;
const OPERATIONS = 10;
const NAMES = ['dmapa.src', 'ddata.src', 'hardataa.src'];
const NAME_AREA = 0x9000;
const BUFFER_AREA = 0xa000;
const WATCHED: [number, number][] = [
  [0, 0x100],
  [0x6b00, 0x6e00],
  [NAME_AREA, 0xe000],
];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

describe.skipIf(!findImages().dos)('the DOS file calls of the program against the engine', () => {
  const dos = findImages().dos;
  const exe = dos?.read('wc.exe');
  const files = { read: (name: string): Uint8Array => dos!.read(name) };

  it('open, read, seek, device information and close leave the same bytes and results', () => {
    const tally = { discards: 0, opens: 0, reads: 0, seeks: 0, devices: 0, closes: 0, bytes: 0, mismatches: [] as string[] };
    for (let trial = 1; trial <= TRIALS && tally.mismatches.length < 8; trial++) {
      const next = sequence(trial);
      const machine = loadMachine(exe!);
      installDosEnvironment(machine, files, { start: 0xe800, end: 0xf000 });
      const memory = machine.memory;
      for (let at = NAME_AREA; at < 0xe000; at++) memory[DS_BASE + at] = next() & 0xff;
      const engineMemory = memory.slice();
      const host = {
        memory: engineMemory,
        base: DS_BASE,
        events: [],
        random: () => 0,
        ask: () => true,
        key: () => 0,
        dos: new DosFiles(files),
      };
      const runner = new Runner({ entries: {}, functions: {} }, host);
      const handles: number[] = [];
      const compare = (label: string, ax: number, bx: number | undefined): void => {
        if (host.dos.secondary !== undefined && bx !== undefined && (host.dos.secondary & 0xffff) !== (bx & 0xffff))
          tally.mismatches.push(`trial ${trial} ${label}: bx ${bx} against ${host.dos.secondary}`);
        for (const [from, to] of WATCHED)
          for (let at = from; at < to; at++)
            if (memory[DS_BASE + at] !== engineMemory[DS_BASE + at]) {
              tally.mismatches.push(
                `trial ${trial} ${label}: byte 0x${at.toString(16)} ${memory[DS_BASE + at]} against ${engineMemory[DS_BASE + at]}`,
              );
              return;
            }
        void ax;
      };
      for (let step = 0; step < OPERATIONS; step++) {
        const kind = handles.length === 0 ? 0 : next() % 8;
        try {
          if (kind === 0) {
            const at = NAME_AREA + (next() % 0x400) * 2;
            const name = NAMES[next() % NAMES.length];
            const text = next() % 3 === 0 ? `\\x\\${name.toUpperCase()}` : name;
            for (let k = 0; k <= text.length; k++) {
              const byte = k < text.length ? text.charCodeAt(k) : 0;
              memory[DS_BASE + at + k] = byte;
              engineMemory[DS_BASE + at + k] = byte;
            }
            const expected = callFar(machine, 0, 0x12d0, [at, next() & 0xff]);
            const actual = ENGINE_LIBRARY.lib_012d0(runner, [at, 0]);
            if (expected !== actual) tally.mismatches.push(`trial ${trial} open: ${expected} against ${actual}`);
            handles.push(expected);
            tally.opens++;
            compare('open', expected, undefined);
          } else if (kind === 1 || kind === 2) {
            const handle = handles[next() % handles.length];
            const at = BUFFER_AREA + (next() % 0x1000);
            const count = next() % 0x900;
            const expected = callFar(machine, 0, 0x12f3, [handle, at, count]);
            const actual = ENGINE_LIBRARY.lib_012f3(runner, [handle, at, count]);
            if (expected !== actual) tally.mismatches.push(`trial ${trial} read: ${expected} against ${actual}`);
            tally.reads++;
            tally.bytes += actual;
            compare('read', expected, undefined);
          } else if (kind === 3) {
            const handle = handles[next() % handles.length];
            const low = next() & 0xffff;
            const high = next() % 4 === 0 ? 0xffff : 0;
            const origin = next() % 4;
            const expected = callFar(machine, 0, 0x1423, [handle, low, high, origin]);
            const expectedLow = machine.r[3];
            const actual = ENGINE_LIBRARY.lib_01423(runner, [handle, low, high, origin]);
            if (expected !== actual) tally.mismatches.push(`trial ${trial} seek: ${expected} against ${actual}`);
            tally.seeks++;
            compare('seek', expected, expectedLow);
          } else if (kind === 4) {
            const handle = handles[next() % handles.length];
            const at = BUFFER_AREA + (next() % 0x1000);
            const expected = callFar(machine, 0, 0x1707, [handle, at]);
            const expectedBx = machine.r[3];
            const actual = ENGINE_LIBRARY.lib_01707(runner, [handle, at]);
            if (expected !== actual) tally.mismatches.push(`trial ${trial} device: ${expected} against ${actual}`);
            tally.devices++;
            compare('device', expected, expectedBx);
          } else if (kind === 6 || kind === 7) {
            const at = BUFFER_AREA + (next() % 0x1000);
            const other = BUFFER_AREA + (next() % 0x1000);
            const expected = kind === 6 ? callFar(machine, 0, 0x1309, [at]) : callFar(machine, 0, 0x1346, [at, other]);
            const expectedBx = machine.r[3];
            const actual = (kind === 6 ? ENGINE_LIBRARY.lib_01309 : ENGINE_LIBRARY.lib_01346)(runner, [at, other]);
            if (expected !== actual)
              tally.mismatches.push(`trial ${trial} ${kind === 6 ? 'delete' : 'rename'}: ${expected} against ${actual}`);
            tally.discards++;
            compare('discard', expected, expectedBx);
          } else {
            const index = next() % handles.length;
            const handle = handles[index];
            const expected = callFar(machine, 0, 0x12e3, [handle]);
            const expectedBx = machine.r[3];
            const actual = ENGINE_LIBRARY.lib_012e3(runner, [handle]);
            if (expected !== actual) tally.mismatches.push(`trial ${trial} close: ${expected} against ${actual}`);
            handles.splice(index, 1);
            tally.closes++;
            compare('close', expected, expectedBx);
          }
        } catch (error) {
          if (error instanceof ScriptError) {
            tally.mismatches.push(`trial ${trial} step ${step}: ${error.message}`);
            break;
          }
          throw error;
        }
      }
    }
    console.log(`dos file calls: ${TRIALS} trials, ${JSON.stringify({ ...tally, mismatches: tally.mismatches.length })}`);
    expect(tally.mismatches).toEqual([]);
    expect(tally.reads).toBeGreaterThan(0);
    expect(tally.seeks).toBeGreaterThan(0);
    expect(tally.discards).toBeGreaterThan(0);
  }, 600_000);
});
