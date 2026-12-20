import { describe, expect, it } from 'vitest';
import { c64Monsters, dosMonsters, MONSTER_COUNT, MONSTER_STATS } from '../src/data/monsters.ts';
import { itemRecord, monsterStats, type Item, type Monster } from '../src/game/model.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';

describe('monster tables', () => {
  it('read 76 DOS records of a 21-byte name and 35 stat bytes, dropping the article', () => {
    const raw = new Uint8Array(MONSTER_COUNT * 56);
    raw.set(new TextEncoder().encode('THIEF'), 0);
    raw.set(new TextEncoder().encode('AN OGRE'), 56);
    raw[21] = 8;
    const table = dosMonsters(raw);
    expect(table.length).toBe(MONSTER_COUNT);
    expect(table[0].name).toBe('THIEF');
    expect(table[1].name).toBe('OGRE');
    expect(table[0].stats.length).toBe(MONSTER_STATS);
    expect(table[0].stats[0]).toBe(8);
  });
  it('refuse a table of the wrong size', () => {
    expect(() => dosMonsters(new Uint8Array(100))).toThrow();
    expect(() => c64Monsters(new Uint8Array(100))).toThrow();
  });
  it('choose the stats of the version asked for, else the default', () => {
    const monster: Monster = { name: 'X', stats: Uint8Array.of(1), variants: { dos: Uint8Array.of(1), 'atari-st': Uint8Array.of(2) } };
    expect(monsterStats(monster)[0]).toBe(1);
    expect(monsterStats(monster, 'atari-st')[0]).toBe(2);
    expect(monsterStats(monster, 'c64')[0]).toBe(1);
  });
});

describe('loaded monsters', () => {
  const data = loadGameData(findImages());
  it('are the same 76 creatures in every version', () => {
    expect(data.monsters.length).toBe(MONSTER_COUNT);
    expect(data.monsters[0].name).toBe('THIEF');
    expect(data.monsters[75].name).toBe('TARMON');
    for (const m of data.monsters) expect(Object.keys(m.variants).length).toBe(data.versions.length);
  });
  it('differ between versions in a few stat bytes, mostly byte 18', () => {
    if (data.versions.length < 3) return;
    const diffs = new Map<number, number>();
    for (const m of data.monsters) {
      const [a, b] = [m.variants.dos!, m.variants['atari-st']!];
      a.forEach((v, j) => v !== b[j] && diffs.set(j, (diffs.get(j) ?? 0) + 1));
    }
    expect([...diffs.keys()].sort((x, y) => x - y)).toEqual([3, 10, 18, 27]);
    expect(diffs.get(18)).toBe(16);
  });
});

describe('itemRecord', () => {
  const item: Item = {
    name: 'KEY',
    hands: 1,
    value: 10,
    category: 2,
    power: 0,
    variants: { 'atari-st': { name: 'KEY', hands: 1, value: 12, category: 2, power: 0 } },
  };
  it('takes the default record, or the record of the chosen version when it has one', () => {
    expect(itemRecord(item).value).toBe(10);
    expect(itemRecord(item, 'atari-st').value).toBe(12);
    expect(itemRecord(item, 'c64').value).toBe(10);
  });
});
