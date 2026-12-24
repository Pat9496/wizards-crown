import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { dungeonLetter, keepChange, withChanges } from '../src/game/dungeonChanges.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import type { FileSource } from '../src/game/dosEnvironment.ts';

const images = findImages();
const dos = images.dos;
const data = dos ? loadGameData(images) : undefined;
const KEY_A = 0x61;
const KEY_YES = 0x79;
const KEY_NORTH = 0x38;

function source(files: Record<string, number[]>): FileSource {
  return {
    read(name: string): Uint8Array {
      const bytes = files[name.toLowerCase()];
      if (!bytes) throw new Error(`no ${name}`);
      return Uint8Array.from(bytes);
    },
  };
}

describe('the changes kept for a dungeon', () => {
  it('names the twelve dungeons A to L and nothing else', () => {
    expect([0, 4, 11].map(dungeonLetter)).toEqual(['A', 'E', 'L']);
    expect([-1, 12, 1.5].map(dungeonLetter)).toEqual([undefined, undefined, undefined]);
  });

  it('keeps a copy of the map and settings and leaves the other dungeons alone', () => {
    const map = Uint8Array.of(1, 2);
    const first = keepChange({}, 1, map, Uint8Array.of(7));
    map[0] = 99;
    expect([...first.B.map]).toEqual([1, 2]);
    const second = keepChange(first, 2, Uint8Array.of(3), Uint8Array.of(4));
    expect(Object.keys(second)).toEqual(['B', 'C']);
    expect(Object.keys(first)).toEqual(['B']);
    expect(keepChange(first, 12, map, map)).toBe(first);
  });

  it('puts the kept bytes over the start of the dungeon files and keeps the rest of each file', () => {
    const files = withChanges(
      source({ 'dmapb.src': [0, 0, 0, 0], 'ddatb.src': [5, 5, 5, 5, 5], 'dmapc.src': [1, 1], 'wc.exe': [9] }),
      keepChange({}, 1, Uint8Array.of(8, 8), Uint8Array.of(6, 6, 6)),
    );
    expect([...files.read('dmapb.src')]).toEqual([8, 8, 0, 0]);
    expect([...files.read('ddatb.src')]).toEqual([6, 6, 6, 5, 5]);
    expect([...files.read('DMAPB.SRC')]).toEqual([8, 8, 0, 0]);
    expect([...files.read('dmapc.src')]).toEqual([1, 1]);
    expect([...files.read('wc.exe')]).toEqual([9]);
  });

  it('never makes a file longer than it is', () => {
    const files = withChanges(source({ 'dmapa.src': [0, 0] }), keepChange({}, 0, Uint8Array.of(1, 2, 3, 4), Uint8Array.of()));
    expect([...files.read('dmapa.src')]).toEqual([1, 2]);
  });

  it('passes on a missing file as the original source does', () => {
    expect(() => withChanges(source({}), {}).read('dmapa.src')).toThrow();
  });
});

function build(letter: string, files: FileSource, column: number, row: number, facing: number): DungeonLoop {
  const start = data!.startParty.dos!;
  const index = letter.charCodeAt(0) - 65;
  const lower = letter.toLowerCase();
  const base = data!.dungeonEntries.dos![letter][0];
  return new DungeonLoop({
    exe: dos!.read('wc.exe'),
    letter: index,
    map: dos!.read(`dmap${lower}.src`).slice(0, 900),
    extras: dos!.read(`hardata${lower}.src`),
    settings: dos!.read(`ddat${lower}.src`),
    records: start.characters.map((c) => c.record),
    header: start.header,
    random: () => 0,
    files,
    entry: {
      columns: base.columns.map(() => column),
      rows: base.rows.map(() => row),
      facing: base.facing.map(() => facing),
    },
  });
}

function press(loop: DungeonLoop, ...keys: number[]) {
  for (const key of keys) loop.press(key);
  return loop.snapshot();
}

describe.skipIf(!dos)('a dungeon that was left and is entered again', () => {
  it('is read from the kept map and settings instead of the files', () => {
    const files = dos!;
    const map = files.read('dmapb.src').slice(0, 900);
    const settings = files.read('ddatb.src');
    map[15 * 30 + 15] ^= 0x3f;
    settings[3] ^= 0xff;
    const loop = build('B', withChanges(files, keepChange({}, 1, map, settings)), 0, 1, 0);
    loop.start();
    loop.snapshot();
    press(loop, KEY_A);
    expect(loop.machine.map()[15 * 30 + 15]).toBe(map[15 * 30 + 15]);
    expect(loop.machine.settings(settings.length)[3]).toBe(settings[3]);
  }, 120000);

  it('keeps the map the program saved when the stairs are taken and finds it again on the way back', () => {
    const files = dos!;
    const first = build('E', files, 20, 10, 0);
    first.start();
    first.snapshot();
    press(first, KEY_A);
    const edited = first.machine.map();
    edited[15 * 30 + 15] ^= 0x3f;
    first.machine.loadState(edited, first.machine.settings(files.read('ddate.src').length));
    press(first, KEY_NORTH);
    const gone = press(first, KEY_YES);
    expect(gone.events.some((event) => event.kind === 'save')).toBe(true);
    const kept = first.machine.map();
    expect(kept[15 * 30 + 15]).toBe(edited[15 * 30 + 15]);
    const changes = keepChange({}, 4, kept, first.machine.settings(files.read('ddate.src').length));
    const again = build('E', withChanges(files, changes), 20, 10, 0);
    again.start();
    again.snapshot();
    press(again, KEY_A);
    expect(again.machine.map()[15 * 30 + 15]).toBe(edited[15 * 30 + 15]);
    expect(files.read('dmape.src')[15 * 30 + 15]).not.toBe(edited[15 * 30 + 15]);
  }, 120000);

  it('loads the kept map of the dungeon the stairs lead to', () => {
    const files = dos!;
    const target = files.read('dmapd.src').slice(0, 900);
    target[15 * 30 + 15] ^= 0x3f;
    const loop = build('E', withChanges(files, keepChange({}, 3, target, files.read('ddatd.src'))), 20, 10, 0);
    loop.start();
    loop.snapshot();
    press(loop, KEY_A, KEY_NORTH, KEY_YES, KEY_A);
    expect(loop.snapshot().dungeon).toBe(3);
    expect(loop.machine.map()[15 * 30 + 15]).toBe(target[15 * 30 + 15]);
  }, 120000);
});
