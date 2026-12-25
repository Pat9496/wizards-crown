import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import type { Version } from '../src/data/images.ts';
import { monsterStats } from '../src/game/model.ts';
import { withChosenMonsters, withMonsterStats } from '../src/game/monsterFiles.ts';
import { TacticalBattle } from '../src/game/tacticalBattle.ts';

const RECORD = 56;
const NAME = 21;
const DS = 0x2225;
const BUFFER_POINTER = 0x7c56;

function fakeFile(): Uint8Array {
  const file = new Uint8Array(76 * RECORD);
  for (let k = 0; k < 76; k++) {
    file.fill(65 + (k % 26), k * RECORD, k * RECORD + NAME);
    file.fill(200, k * RECORD + NAME, (k + 1) * RECORD);
  }
  return file;
}

describe('replacing the stats in the DOS monster file', () => {
  const stats = Array.from({ length: 76 }, (_, k) => new Uint8Array(35).fill(k + 1));
  const base = { read: (name: string) => (name.toLowerCase() === 'monsrec.dat' ? fakeFile() : Uint8Array.of(7, 7)) };

  it('keeps the names and swaps the 35 stat bytes of every record', () => {
    const out = withMonsterStats(base, stats).read('monsrec.dat');
    expect(out).toHaveLength(76 * RECORD);
    for (let k = 0; k < 76; k++) {
      expect([...out.subarray(k * RECORD, k * RECORD + NAME)]).toEqual([...fakeFile().subarray(k * RECORD, k * RECORD + NAME)]);
      expect([...out.subarray(k * RECORD + NAME, (k + 1) * RECORD)]).toEqual([...stats[k]]);
    }
  });
  it('leaves every other file as it is and does not touch the original', () => {
    const files = withMonsterStats(base, stats);
    expect([...files.read('wc.exe')]).toEqual([7, 7]);
    expect(files.read('MONSREC.DAT')[NAME]).toBe(1);
    expect(base.read('monsrec.dat')[NAME]).toBe(200);
  });
  it('refuses stats or a file of the wrong size', () => {
    expect(() => withMonsterStats(base, stats.slice(1))).toThrow();
    expect(() => withMonsterStats(base, [...stats.slice(1), new Uint8Array(34)])).toThrow();
    expect(() => withMonsterStats({ read: () => new Uint8Array(10) }, stats).read('monsrec.dat')).toThrow();
  });
});

describe('choosing the monster stats when the file is read', () => {
  const stats = Array.from({ length: 76 }, (_, k) => new Uint8Array(35).fill(k + 1));
  const base = { read: (name: string) => (name.toLowerCase() === 'monsrec.dat' ? fakeFile() : Uint8Array.of(7, 7)) };

  it('swaps the stats whenever a choice is made and gives the file as it is when none is', () => {
    let chosen: Uint8Array[] | undefined;
    const files = withChosenMonsters(base, () => chosen);
    expect(files.read('monsrec.dat')[NAME]).toBe(200);
    chosen = stats;
    expect(files.read('monsrec.dat')[NAME]).toBe(1);
    expect(files.read('MONSREC.DAT')[RECORD + NAME]).toBe(2);
    chosen = undefined;
    expect(files.read('monsrec.dat')[NAME]).toBe(200);
  });
  it('does not ask for a choice for the other files', () => {
    let asked = 0;
    const files = withChosenMonsters(base, () => (asked++, stats));
    expect([...files.read('wc.exe')]).toEqual([7, 7]);
    expect(asked).toBe(0);
  });
});

const images = findImages();
const dos = images.dos;

describe.skipIf(!dos)('the monster stats in the interpreter', () => {
  const data = loadGameData(images);
  const VERSIONS: Version[] = ['dos', 'atari-st', 'c64'];

  it('reads the DOS file as 76 records of a 21-byte name and the 35 stat bytes the engine holds', () => {
    const file = dos!.read('monsrec.dat');
    expect(file).toHaveLength(76 * RECORD);
    data.monsters.forEach((monster, k) => {
      expect([...file.subarray(k * RECORD + NAME, (k + 1) * RECORD)]).toEqual([...(monster.variants.dos ?? monster.stats)]);
    });
  });

  function begin(files: { read(name: string): Uint8Array }, monsters: number[] = [12, 3]): TacticalBattle {
    const map = dos!.read('dmapa.src');
    const records = data.startParty.dos!.characters.map((character, i) => {
      const record = character.record.slice();
      record[79] = 4 + (i % 2);
      record[80] = 4 + ((i >> 1) % 3);
      record[81] = 2;
      return record;
    });
    const battle = new TacticalBattle({
      exe: dos!.read('wc.exe'),
      letter: 0,
      map,
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records,
      header: data.startParty.dos!.header,
      random: () => 0,
      files,
      group: { monsters, sizes: monsters.map(() => 1) },
      positions: {
        x: Array.from({ length: 24 }, (_, i) => 10 + (i % 2)),
        y: Array.from({ length: 24 }, (_, i) => 4 + ((i >> 1) % 3)),
      },
      terrain: dos!.read('batterr.dst'),
      column: 4,
      row: 4,
    });
    battle.start();
    return battle;
  }

  function loaded(battle: TacticalBattle, slot: number): number[] {
    const cpu = battle.machine.cpu;
    const base = cpu.read16(DS, BUFFER_POINTER) + slot * RECORD;
    return Array.from({ length: RECORD }, (_, k) => cpu.read8(DS, base + k));
  }

  it('holds the DOS records in memory by default and starts the fight', () => {
    const battle = begin(dos!);
    expect(battle.finished).toBe(false);
    [12, 3].forEach((monster, slot) => {
      const expected = [...dos!.read('monsrec.dat').subarray(monster * RECORD, (monster + 1) * RECORD)];
      expect(loaded(battle, slot)).toEqual(expected);
    });
  });
  it('holds the DOS records byte for byte when the DOS version is chosen', () => {
    const chosen = withMonsterStats(
      dos!,
      data.monsters.map((monster) => monsterStats(monster, 'dos')),
    );
    expect([...chosen.read('monsrec.dat')]).toEqual([...dos!.read('monsrec.dat')]);
  });
  for (const version of VERSIONS.filter((v) => v !== 'dos' && data.versions.includes(v)))
    it(`holds the stats of the ${version} version in memory and starts the fight`, () => {
      const chosen = data.monsters.map((monster) => monsterStats(monster, version));
      const differing = chosen.flatMap((stats, k) =>
        [...stats].some((byte, b) => byte !== data.monsters[k].variants.dos?.[b]) ? [k] : [],
      );
      expect(differing.length).toBeGreaterThan(1);
      const group = differing.slice(0, 2);
      const battle = begin(withMonsterStats(dos!, chosen), group);
      expect(battle.finished).toBe(false);
      group.forEach((monster, slot) => {
        const record = loaded(battle, slot);
        expect(record.slice(0, NAME)).toEqual([...dos!.read('monsrec.dat').subarray(monster * RECORD, monster * RECORD + NAME)]);
        expect(record.slice(NAME)).toEqual([...chosen[monster]]);
        expect(record.slice(NAME)).not.toEqual([...data.monsters[monster].variants.dos!]);
      });
    });
});
