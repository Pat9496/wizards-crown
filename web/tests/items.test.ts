import { describe, expect, it } from 'vitest';
import { atariItems, dosItems, dosItemTable, ITEM_COUNT } from '../src/data/items.ts';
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
    expect(dosItems(exe)[0]).toEqual({ name: 'KEY', hands: 2, value: 10000, category: 3, power: 4 });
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
    const differing = data.items.filter((i) => JSON.stringify(i.variants.dos) !== JSON.stringify(i.variants['atari-st']));
    expect(differing.map((i) => i.variants.dos!.name + '/' + i.variants['atari-st']!.name)).toEqual(['BRIGANDINE/BRIGANTINE']);
  });
});
