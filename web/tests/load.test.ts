import { describe, expect, it } from 'vitest';
import { findImages, versions } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { GRID_CELLS, MAP_COUNT } from '../src/game/model.ts';

describe('loadGameData', () => {
  const images = findImages();
  const data = loadGameData(images);
  it('reads the seven maps and encounter tables', () => {
    expect(data.versions).toEqual(versions(images));
    expect(data.maps.length).toBe(MAP_COUNT);
    expect(data.encounters.length).toBe(MAP_COUNT);
    for (const m of data.maps) expect(m.tiles.length).toBe(GRID_CELLS);
  });
  it('finds every version agreeing on the maps', () => {
    expect(data.differences.filter((d) => d.kind === 'map')).toEqual([]);
  });
  it('finds each map marked on exactly two cells, except 0 and 3', () => {
    expect(data.maps.map((m) => m.marked.reduce((a, b) => a + b, 0))).toEqual([0, 2, 2, 0, 2, 2, 2]);
  });
  it('finds DOS differing from Atari ST and C64 on three cells of one encounter table, and takes the DOS values', () => {
    if (data.versions.length < 3) return;
    expect(data.differences.map((d) => [d.kind, d.index, d.cell, d.chosen])).toEqual([
      ['encounter', 1, 23, 19],
      ['encounter', 1, 567, 31],
      ['encounter', 1, 763, 33],
    ]);
    expect(data.encounters[1][567]).toBe(31);
  });
  it('reads the three dungeon messages from every version, which differ only in wording', () => {
    expect(data.messages.length).toBe(3);
    const norm = (rows: string[]) =>
      rows
        .join(' ')
        .toUpperCase()
        .replace(/[^A-Z ]/g, '')
        .replace(/\s+/g, ' ')
        .trim();
    for (const message of data.messages) {
      const texts = Object.values(message.variants).map((rows) => norm(rows));
      const words = (t: string) => new Set(t.split(' '));
      for (const t of texts) {
        const a = words(texts[0]);
        const b = words(t);
        const shared = [...a].filter((w) => b.has(w)).length;
        expect(shared / Math.max(a.size, b.size)).toBeGreaterThan(0.85);
      }
    }
    expect(data.messages[0].text[0].toUpperCase()).toBe(" A VOICE FILLS THE ROOM, 'WHAT IS THIS?");
  });
});
