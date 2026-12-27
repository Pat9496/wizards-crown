import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine, type Event } from '../src/game/dungeonMachine.ts';
import { Runner, ScriptError } from '../src/game/dungeon/routines/runner.ts';
import { TYPE_TABLE } from '../src/game/dungeonSquares.ts';
import { ROUTINE_COUNTS, extractDos } from '../tools/extractRoutines.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const PARTY_BASE = 0x6df7;
const KEYS = [0x61, 0x78, 0x0d, 0x79, 0x6e, 0x31, 0x20];
const TRIALS = process.env.WC_PARITY_FULL ? 24 : 4;

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

describe('routines of the DOS program as scripts', () => {
  const images = findImages();
  const dos = images.dos;
  it('behave like the program on the same memory, wherever the library covers them', () => {
    if (!dos) return;
    const start = loadGameData(images).startParty.dos!;
    const records = start.characters.map((c) => c.record);
    const exe = dos.read('wc.exe');
    const { script, failures } = extractDos(exe, records, start.header, (name) => dos.read(name));
    const total = ROUTINE_COUNTS.reduce((a, b) => a + b, 0);
    expect(Object.keys(script.entries).length + Object.keys(failures).length).toBe(total);
    expect(failures).toEqual({});
    const framed = new Set<string>();
    const compared = new Set<string>();
    const needs = new Map<string, number>();
    const exercised = new Map<string, number>();
    const mismatches: string[] = [];
    ROUTINE_COUNTS.forEach((count, letter) => {
      const name = String.fromCharCode(97 + letter);
      for (let routine = 0; routine < count; routine++) {
        const label = `${name.toUpperCase()}${routine}`;
        if (!script.entries[label]) continue;
        for (let trial = 0; trial < TRIALS; trial++) {
          const make = () => {
            const random = sequence(trial + 1);
            const key = sequence(trial + 101);
            return {
              random: (most: number) => random() % (most + 1),
              key: () => KEYS[key() % KEYS.length],
              ask: () => trial % 2 === 0,
            };
          };
          const oracle = make();
          const machine = new DungeonMachine({
            exe,
            letter,
            map: dos.read(`dmap${name}.src`),
            extras: dos.read(`hardata${name}.src`),
            settings: dos.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
            records,
            header: start.header,
            random: oracle.random,
            ask: oracle.ask,
            key: oracle.key,
          });
          const noise = sequence(trial + 7);
          const story = new Uint8Array(18).map((_, k) => (trial % 4 === 0 ? 0 : trial % 4 === 1 ? 1 : noise() & (k % 2 ? 3 : 0xff)));
          machine.loadStory(story);
          if (trial % 4 >= 2) machine.loadCounters(new Uint8Array(105).map(() => noise() & 7));
          if (trial % 4 >= 2)
            records.forEach((record, k) => {
              const changed = record.slice();
              for (let slot = 0; slot < 10; slot++) {
                const roll = noise();
                changed[0x52 + slot * 8] = roll % 3 === 0 ? 0xff : roll % 0x40;
                changed[0x52 + slot * 8 + 7] = (roll >> 8) & 0xff;
              }
              machine.writeRecord(k, changed);
            });
          machine.place(5, 5, 0);
          const settings = machine.settings();
          const tiles: number[] = [];
          for (let type = 0; type < 256; type++) if (settings[TYPE_TABLE + type] === routine) tiles.push(type);
          const tile = tiles.length ? tiles[trial % tiles.length] : 3;
          const copy = machine.cpu.memory.slice();
          const entry = (machine.cpu.r[4] - 2 * 2 - 4) & 0xffff;
          const stackBase = machine.cpu.s[2] * 16;
          const callerBp = machine.cpu.r[5];
          try {
            machine.run(routine, tile, 0);
          } catch {
            continue;
          }
          const mirror = make();
          const events: Event[] = [];
          const runner = new Runner(script, {
            memory: copy,
            base: DS_BASE,
            stackBase,
            events,
            random: mirror.random,
            ask: mirror.ask,
            key: mirror.key,
          });
          try {
            runner.run(label, [tile, PARTY_BASE], entry, callerBp);
          } catch (error) {
            if (!(error instanceof ScriptError)) throw error;
            const missing = /^Unknown function (\w+)$/.exec(error.message)?.[1];
            if (missing) needs.set(missing, (needs.get(missing) ?? 0) + 1);
            else mismatches.push(`${label} trial ${trial}: ${error.message}`);
            continue;
          }
          if (copy[DS_BASE + 0x7311] === 0) events.push({ kind: 'leave' });
          if (runner.halted) events.push({ kind: 'ending' });
          compared.add(label);
          const fn = script.functions[script.entries[label]];
          if (fn.stack && fn.bp !== undefined) {
            framed.add(label);
            const low = stackBase + ((entry - fn.bp) & 0xffff);
            const high = stackBase + entry + 4 + 4;
            for (let k = low; k < high; k++) {
              if (machine.cpu.memory[k] !== copy[k]) {
                mismatches.push(
                  `${label} trial ${trial}: stack differs at ${k - stackBase}: program ${machine.cpu.memory[k]} engine ${copy[k]}`,
                );
                break;
              }
            }
          }
          for (const name of runner.calls.keys()) exercised.set(name, (exercised.get(name) ?? 0) + 1);
          const after = machine.cpu.memory;
          let differs = -1;
          for (let k = 0; k < SEGMENT_SIZE; k++) {
            if (after[DS_BASE + k] !== copy[DS_BASE + k]) {
              differs = k;
              break;
            }
          }
          if (JSON.stringify(events) !== JSON.stringify(machine.events))
            mismatches.push(`${label} trial ${trial}: events ${JSON.stringify(events)} against ${JSON.stringify(machine.events)}`);
          else if (differs >= 0)
            mismatches.push(
              `${label} trial ${trial}: memory differs at 0x${differs.toString(16)}: program ${after[DS_BASE + differs]} engine ${copy[DS_BASE + differs]}`,
            );
        }
      }
    });
    console.log(
      `scripts compared ${compared.size}, missing library ${[...needs].map(([k, v]) => `${k}:${v}`).join(' ')}, exercised ${[...exercised]
        .filter(([k]) => k.startsWith('lib_') || k === 'heap_free')
        .map(([k, v]) => `${k}:${v}`)
        .join(' ')}`,
    );
    console.log(`framed routines compared ${[...framed].sort().join(' ')}`);
    expect(mismatches.slice(0, 20)).toEqual([]);
    expect(compared.size).toBeGreaterThan(0);
  }, 120_000);
});
