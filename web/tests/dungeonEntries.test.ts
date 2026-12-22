import { describe, expect, it } from 'vitest';
import { dosDungeonEntries } from '../src/data/dungeonEntries.ts';
import { findImages } from '../src/data/files.ts';

describe('dungeon entries', () => {
  it('refuse a program that is not the DOS one', () => {
    expect(() => dosDungeonEntries(new Uint8Array(500))).toThrow();
  });
  const dos = findImages().dos;
  it('put the party of dungeon A on its open squares facing east', () => {
    if (!dos) return;
    const entries = dosDungeonEntries(dos.read('wc.exe'));
    expect(entries.A).toEqual([
      { columns: [2, 2, 1, 1, 1, 0, 0, 0], rows: [14, 15, 13, 14, 15, 13, 14, 15], facing: [2, 2, 2, 2, 2, 2, 2, 2] },
    ]);
    expect(entries.D).toHaveLength(4);
    expect(entries.B).toHaveLength(2);
  });
  it('put almost every entry square on open floor', () => {
    if (!dos) return;
    const entries = dosDungeonEntries(dos.read('wc.exe'));
    for (const letter of 'ABFLDGIJK') {
      const map = dos.read(`dmap${letter.toLowerCase()}.src`);
      for (const entry of entries[letter])
        entry.columns.forEach((x, k) => {
          expect(map[entry.rows[k] * 30 + x] & 0x3f).toBe(0);
        });
    }
  });
});
