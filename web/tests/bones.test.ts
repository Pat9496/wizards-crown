import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { bones, giveEntry } from '../src/game/bones.ts';
import { randomItems } from '../src/game/lootRoll.ts';

const holder = (inUse: number) => {
  const r = new Uint8Array(162);
  r[31] = inUse;
  for (let s = 0; s < 10; s++) r[82 + s * 8] = 0xff;
  return r;
};

describe('random items from the original generator', () => {
  const dos = findImages().dos;
  const exe = dos?.read('wc.exe');
  const dice = () => {
    let state = 12345;
    return (most: number) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      return (state >> 8) % (most + 1);
    };
  };
  it('creates items with a valid type and an empty fixed part', () => {
    if (!exe) return;
    const items = randomItems(exe, dice(), 40);
    expect(items).toHaveLength(40);
    for (const item of items) {
      expect(item).toHaveLength(8);
      expect(item[0] & 0x80).toBe(0);
      expect(item[0]).toBeLessThan(58);
      expect(item[7]).toBe(0);
    }
  });
  it('is repeatable for the same dice', () => {
    if (!exe) return;
    expect(randomItems(exe, dice(), 5)).toEqual(randomItems(exe, dice(), 5));
  });
  it('hands the bones items out once and keeps what does not fit', () => {
    if (!exe) return;
    const records = [holder(0), holder(1)];
    const story = new Uint8Array(18);
    const first = bones(records, story, exe, dice());
    expect(first.taken).toBe(true);
    expect(first.found).toHaveLength(20);
    expect(first.left).toHaveLength(10);
    expect(story[12]).toBe(1);
    expect(bones(records, story, exe, dice()).taken).toBe(false);
  });
  it('gives an entry to the first member in use with room', () => {
    const records = [holder(0), holder(1)];
    expect(giveEntry(records, Uint8Array.from([5, 254, 255, 255, 255, 255, 1, 0]))).toBe(true);
    expect(records[1][82]).toBe(5);
    expect(records[0][82]).toBe(0xff);
  });
});
