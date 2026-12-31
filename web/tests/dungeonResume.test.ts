import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { withChanges, keepChange } from '../src/game/dungeonChanges.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import type { DungeonEntry } from '../src/game/model.ts';
import { resumeEntry, withPosition } from '../src/ui/dungeonExplore.ts';

const images = findImages();
const dos = images.dos;
const data = dos ? loadGameData(images) : undefined;
const KEY_A = 0x61;
const KEY_UP = 0x38;
const KEY_TURN = 0x3e;

function loopFor(letter: string, entry: DungeonEntry, records: Uint8Array[], changes = {}): DungeonLoop {
  const files = withChanges(dos!, changes);
  const lower = letter.toLowerCase();
  const start = data!.startParty.dos!;
  const settings = files.read(`ddat${lower}.src`);
  return new DungeonLoop({
    exe: dos!.read('wc.exe'),
    letter: letter.charCodeAt(0) - 65,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: settings.slice(),
    records,
    header: start.header,
    random: () => 0,
    files,
    entry,
  });
}

describe.skipIf(!dos)('resuming inside a dungeon from the kept records, map and settings', () => {
  it('puts the party back on the square and facing it was saved on', () => {
    const start = data!.startParty.dos!;
    const records = start.characters.slice(0, 2).map((character) => character.record);
    const first = loopFor('A', data!.dungeonEntries.dos!.A[0], records);
    first.start();
    first.snapshot();
    first.press(KEY_A);
    first.press(KEY_UP);
    first.press(KEY_TURN);
    const before = first.snapshot();
    const saved = records.map((_, k) => withPosition(records[k], first.machine.record(k)));
    const changes = keepChange({}, 0, first.machine.map(), first.machine.settings(dos!.read('ddata.src').length));

    const second = loopFor('A', resumeEntry(saved), saved, changes);
    second.start();
    second.snapshot();
    second.press(KEY_A);
    const after = second.snapshot();
    expect([after.column, after.row, after.facing]).toEqual([before.column, before.row, before.facing]);
    expect([...second.machine.map()]).toEqual([...first.machine.map()]);
  });
});
