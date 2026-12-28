import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { libraryProvides } from '../src/game/dungeon/routines/runner.ts';
import type { Script, Stmt } from '../src/game/dungeon/routines/script.ts';

const DS_BASE = 0x2225 * 16;
const PREPARATION = { segment: 0x12ae, offset: 0x454 };
const LOADERS = [0x18e4e, 0x18f4d];
const PREPARATION_ENTRY = PREPARATION.segment * 16 + PREPARATION.offset;
const FIGHT_LOOP_ENTRY = 0x6a0f;
const OPEN = 0x12d0;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_N = 0x6e;

function called(script: Script): Set<string> {
  const names = new Set<string>();
  const visit = (body: readonly Stmt[]): void => {
    for (const stmt of body) {
      if (stmt.k === 'call') names.add(stmt.fn);
      if (stmt.k === 'calltable') for (const target of Object.values(stmt.targets)) names.add(target);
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
  for (const fn of Object.values(script.functions)) visit(fn.body);
  return names;
}

describe.skipIf(!findImages().dos)('the board preparation after the quick combat answer n', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');

  it('lifts with the own file loaders, and still needs two loaders that return a second register', () => {
    const { script, failures, opaque } = extractFunctions(
      exe!,
      start!.characters.map((c) => c.record),
      start!.header,
      (name: string) => dos!.read(name),
      { preparation: PREPARATION },
      LOADERS,
    );
    expect(failures).toEqual({});
    const missing = [...called(script)].filter((name) => name.startsWith('lib_') && !libraryProvides(name)).sort();
    expect(missing).toEqual(['lib_18f4d', 'lib_21408']);
    expect(opaque.lib_18f4d).toMatch(/register bx is undefined/);
    expect(opaque.lib_21408).toMatch(/register bx is undefined/);
    expect(Object.keys(script.functions).length).toBeGreaterThan(60);
  });

  it('reads no key and changes nothing outside the data segment between its entry and the loop entry', () => {
    const size = 3;
    const header = start!.header.slice();
    header[0] = size;
    let state = 7;
    const random = (most: number): number => {
      state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
      return (state >>> 8) % (most + 1);
    };
    const characters = start!.characters.slice(0, size);
    const loop = new DungeonLoop({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src').slice(0, 900),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: characters.map((c) => c.record.slice()),
      header,
      random,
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
    let before: Uint8Array | undefined;
    let after: Uint8Array | undefined;
    let keysBefore = -1;
    let keysAfter = -1;
    let opens = 0;
    cpu.watches.set(PREPARATION_ENTRY, () => {
      before ??= cpu.memory.slice();
      keysBefore = loop.keyLog!.length;
    });
    cpu.watches.set(OPEN, () => {
      if (before && !after) opens++;
    });
    cpu.watches.set(FIGHT_LOOP_ENTRY, () => {
      if (!before) return;
      after ??= cpu.memory.slice();
      keysAfter = loop.keyLog!.length;
    });
    loop.press(KEY_F);
    loop.press(KEY_N);
    expect(before).toBeDefined();
    expect(after).toBeDefined();
    let outside = 0;
    for (let at = 0; at < before!.length; at++) if (before![at] !== after![at] && (at < DS_BASE || at >= DS_BASE + 0x10000)) outside++;
    expect(outside).toBe(0);
    expect(keysAfter).toBe(keysBefore);
    expect(opens).toBeGreaterThan(0);
  }, 120_000);
});
