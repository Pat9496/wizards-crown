import { describe, expect, it } from 'vitest';
import { atariPages } from '../src/data/screens.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { ENDING_COUNT } from '../src/game/model.ts';

describe('atariPages', () => {
  it('splits on NUL into pages of rows', () => {
    const bytes = Uint8Array.from([...Buffer.from('ONE\r\nTWO'), 0, ...Buffer.from('THREE'), 0]);
    expect(atariPages(bytes)).toEqual([['ONE', 'TWO'], ['THREE']]);
  });
});

describe('endings', () => {
  const data = loadGameData(findImages());
  it('are three pages from every version', () => {
    expect(data.endings.length).toBe(ENDING_COUNT);
    for (const e of data.endings) expect(Object.keys(e.variants).sort()).toEqual([...data.versions].sort());
  });
  it('tell the same story in every version, apart from wording', () => {
    const words = (rows: string[]) =>
      rows
        .join(' ')
        .toUpperCase()
        .replace(/[^A-Z ]/g, '')
        .split(/\s+/)
        .filter(Boolean);
    for (const e of data.endings.slice(0, 2))
      for (const rows of Object.values(e.variants)) {
        const w = words(rows);
        expect(w.slice(0, 5)).toEqual(words(e.text).slice(0, 5));
        expect(Math.abs(w.length - words(e.text).length)).toBeLessThan(10);
      }
    expect(words(data.endings[0].text).slice(0, 4)).toEqual(['AS', 'YOU', 'WALK', 'THROUGH']);
  });
});
