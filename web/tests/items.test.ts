import { describe, expect, it } from 'vitest';
import { atariItems, dosItems, dosItemTable, dosWeaponStats, ITEM_COUNT } from '../src/data/items.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';

function atariTable(): Uint8Array {
  const raw = new Uint8Array(ITEM_COUNT * 25);
  raw.set(new TextEncoder().encode('DAGGER'), 0);
  raw.set([1, 0x32, 0, 0, 5], 20);
  return raw;
}

describe('item tables', () => {
  it('read an Atari ST record of a 20-byte name, hands, a 16-bit value, a category and a power', () => {
    const items = atariItems(atariTable());
    expect(items.length).toBe(ITEM_COUNT);
    expect(items[0]).toEqual({ name: 'DAGGER', hands: 1, value: 50, category: 0, power: 5 });
  });
  it('find the DOS table by its first four names', () => {
    const exe = new Uint8Array(26 * ITEM_COUNT + 100);
    const names = ['KEY', 'WAND', 'TORCH', 'SCROLL'];
    names.forEach((n, k) => exe.set(new TextEncoder().encode(n), 50 + k * 26));
    exe.set([2, 0x10, 0x27, 3, 4], 50 + 21);
    expect(dosItemTable(exe)).toBe(50);
    expect(dosItems(exe)[0]).toMatchObject({ name: 'KEY', hands: 2, value: 10000, category: 3, power: 4 });
  });
  it('read the five protection values, the damage and the damage kind of a DOS record', () => {
    const exe = new Uint8Array(26 * ITEM_COUNT + 100);
    ['KEY', 'WAND', 'TORCH', 'SCROLL'].forEach((n, k) => exe.set(new TextEncoder().encode(n), 50 + k * 26));
    exe.set([20, 5, 5, 5, 3, 4, 2], 50 + 13);
    expect(dosWeaponStats(exe)[0]).toEqual({ protection: [20, 5, 5, 5, 3], damage: 4, kind: 2 });
  });
  it('refuse a table that is not there', () => {
    expect(() => dosItemTable(new Uint8Array(500))).toThrow();
    expect(() => atariItems(new Uint8Array(10))).toThrow();
  });
});

describe('loaded items', () => {
  const data = loadGameData(findImages());
  it('hold 90 items, the same in DOS and the Atari ST but for a spelling', () => {
    expect(data.items.length).toBe(ITEM_COUNT);
    expect(data.items[0].name).toBe('KEY');
    expect(data.items[26]).toMatchObject({ name: 'DAGGER', value: 50, power: 5 });
    if (!data.items[0].variants.dos || !data.items[0].variants['atari-st']) return;
    const bare = (v: object | undefined): string => JSON.stringify({ ...v, size: undefined });
    const differing = data.items.filter((i) => bare(i.variants.dos) !== bare(i.variants['atari-st']));
    expect(differing.map((i) => i.variants.dos!.name + '/' + i.variants['atari-st']!.name)).toEqual(['BRIGANDINE/BRIGANTINE']);
  });
});

describe('DOS weapon stats', () => {
  const dos = findImages().dos;
  it('give the dagger damage 4 of kind 2 and the mace damage 7 of kind 0', () => {
    if (!dos) return;
    const stats = dosWeaponStats(dos.read('wc.exe'));
    expect(stats[26]).toMatchObject({ damage: 4, kind: 2 });
    expect(stats[37]).toMatchObject({ damage: 7, kind: 0 });
    expect(stats[22].protection).toEqual([20, 5, 5, 5, 3]);
  });
});

describe('loaded item effects', () => {
  it('hold the DOS damage, kind and protection of every item', () => {
    const images = findImages();
    if (!images.dos) return;
    const effects = loadGameData(images).itemEffects.dos!;
    expect(effects).toHaveLength(ITEM_COUNT);
    expect(effects[26]).toMatchObject({ damage: 4, kind: 2 });
  });
});

describe('loaded spell prices', () => {
  it('hold one price per spell of the DOS program', () => {
    const images = findImages();
    if (!images.dos) return;
    const prices = loadGameData(images).spellPrices.dos!;
    expect(prices).toHaveLength(24);
    expect(prices[0]).toBe(100);
    expect(prices[2]).toBe(50);
    expect(loadGameData(images).spellNames.dos!.slice(0, 3)).toEqual(['COUNTER MAGIC', 'FOXFIRE', 'INVISIBILITY']);
  });
});

describe('loaded skill table', () => {
  it('holds 30 skill names and their training costs', () => {
    const images = findImages();
    if (!images.dos) return;
    const skills = loadGameData(images).skills.dos!;
    expect(skills.names).toHaveLength(30);
    expect(skills.names[15]).toBe('First Aid');
    expect(skills.costs[1]).toBe(4);
    expect(skills.costs[28]).toBe(1);
  });
});

describe('weapon and armour stats in every version', () => {
  const images = findImages();
  const data = loadGameData(images);
  it('are read from the Atari ST and C64 item tables', () => {
    for (const version of ['atari-st', 'c64'] as const) {
      const stats = data.itemEffects[version];
      if (!stats) continue;
      expect(stats).toHaveLength(90);
      expect(stats[26]).toEqual({ protection: [0, 0, 0, 0, 0], damage: 4, kind: 2 });
      expect(stats[57]).toEqual({ protection: [8, 12, 9, 0, 0], damage: 0, kind: 0 });
    }
  });
  it('agree between the versions that are present', () => {
    const versions = (['dos', 'atari-st', 'c64'] as const).filter((v) => data.itemEffects[v]);
    if (versions.length < 2) return;
    const first = data.itemEffects[versions[0]]!;
    for (const version of versions.slice(1)) expect(data.itemEffects[version]).toEqual(first);
  });
});

describe('spell rules in every version', () => {
  const data = loadGameData(findImages());
  it('are read from the ST and C64 programs', () => {
    for (const version of ['atari-st', 'c64'] as const) {
      const rules = data.spellRules[version];
      if (!rules) continue;
      expect(rules).toHaveLength(24);
      expect(rules[16]).toEqual({ cost: 4, difficulty: 60, targeted: true });
      expect(rules[4]).toEqual({ cost: 1, difficulty: 0, targeted: true });
      expect(rules[3].cost).toBe(255);
    }
  });
  it('the ST and C64 agree with each other', () => {
    const st = data.spellRules['atari-st'];
    const c64 = data.spellRules.c64;
    if (!st || !c64) return;
    const different = st.flatMap((rule, k) => (JSON.stringify(rule) === JSON.stringify(c64[k]) ? [] : [k]));
    expect(different).toEqual([19]);
  });
});

describe('spell names in every version', () => {
  const data = loadGameData(findImages());
  it('are read from the ST text and the C64 program', () => {
    for (const version of ['atari-st', 'c64'] as const) {
      const names = data.spellNames[version];
      if (!names) continue;
      expect(names).toHaveLength(24);
      expect(names[0]).toBe('COUNTER MAGIC');
      expect(names[16]).toBe('LIGHTNING BOLT');
      expect(names[3]).toBe('WARDS');
    }
  });
});

describe('skill costs in the Atari ST version', () => {
  const data = loadGameData(findImages());
  it('are in the DOS skill order with the extra ST skill removed', () => {
    const st = data.skills['atari-st'];
    const dos = data.skills.dos;
    if (!st || !dos) return;
    expect(st.costs).toHaveLength(30);
    expect(st.costs).toEqual(dos.costs);
  });
});

describe('spell prices and skill costs in every version', () => {
  const data = loadGameData(findImages());
  it('agree with the DOS ones', () => {
    for (const version of ['atari-st', 'c64'] as const) {
      if (data.spellPrices.dos && data.spellPrices[version]) expect(data.spellPrices[version]).toEqual(data.spellPrices.dos);
      if (data.skills.dos && data.skills[version]) expect(data.skills[version].costs).toEqual(data.skills.dos.costs);
    }
  });
});
