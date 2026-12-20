import { describe, expect, it } from 'vitest';
import {
  c64DungeonSettings,
  DUNGEON_EXTRAS_BYTES,
  DUNGEON_SETTINGS_BYTES,
  dungeonExtras,
  dungeonSettings,
} from '../src/data/dungeonData.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { GRID_CELLS } from '../src/game/model.ts';

describe('dungeon data readers', () => {
  it('split the extras into two 30 by 30 layers and 320 bytes of records', () => {
    const bytes = new Uint8Array(DUNGEON_EXTRAS_BYTES + 1);
    bytes[0] = 1;
    bytes[GRID_CELLS] = 2;
    bytes[2 * GRID_CELLS] = 3;
    const extras = dungeonExtras(bytes);
    expect(extras.layers.map((l) => l.length)).toEqual([GRID_CELLS, GRID_CELLS]);
    expect([extras.layers[0][0], extras.layers[1][0], extras.records[0]]).toEqual([1, 2, 3]);
    expect(extras.records.length).toBe(320);
    expect(() => dungeonExtras(new Uint8Array(100))).toThrow();
  });
  it('keep the first 288 bytes of the dungeon data, after the load address on the C64', () => {
    const bytes = new Uint8Array(DUNGEON_SETTINGS_BYTES + 3);
    bytes[0] = 9;
    bytes[2] = 7;
    expect(dungeonSettings(bytes)[0]).toBe(9);
    expect(c64DungeonSettings(bytes)[0]).toBe(7);
    expect(() => dungeonSettings(new Uint8Array(10))).toThrow();
  });
});

describe('dungeon data', () => {
  const data = loadGameData(findImages());
  it('is read from every version you have', () => {
    for (const d of data.dungeons) {
      expect(Object.keys(d.settings).sort()).toEqual([...data.versions].sort());
      for (const s of Object.values(d.settings)) expect(s.length).toBe(DUNGEON_SETTINGS_BYTES);
      expect(Object.keys(d.extras).sort()).toEqual(data.versions.filter((v) => v !== 'c64').sort());
    }
  });
  it('agrees between DOS and Atari ST in the extras, except 6 bytes of dungeon A and 1 of C', () => {
    if (!data.versions.includes('dos') || !data.versions.includes('atari-st')) return;
    const differing = data.dungeons.map((d) => {
      const a = d.extras.dos;
      const b = d.extras['atari-st'];
      if (!a || !b) return -1;
      let n = 0;
      for (let k = 0; k < 2; k++) for (let i = 0; i < GRID_CELLS; i++) if (a.layers[k][i] !== b.layers[k][i]) n++;
      for (let i = 0; i < a.records.length; i++) if (a.records[i] !== b.records[i]) n++;
      return n;
    });
    expect(differing).toEqual([6, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  });
  it('agrees between DOS and Atari ST in the dungeon data of nine dungeons', () => {
    if (!data.versions.includes('dos') || !data.versions.includes('atari-st')) return;
    const same = data.dungeons.filter(
      (d) => d.settings.dos && d.settings['atari-st'] && d.settings.dos.every((v, i) => v === d.settings['atari-st']?.[i]),
    );
    expect(same.length).toBe(9);
  });
});
