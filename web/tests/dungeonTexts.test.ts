import { describe, expect, it } from 'vitest';
import { atariDungeonTexts, c64DungeonTexts, dosDungeonTexts } from '../src/data/dungeonTexts.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DUNGEON_COUNT } from '../src/game/model.ts';

describe('dungeon text readers', () => {
  it('split DOS text on 0x86, drop control codes and the high bit, and stop at the end mark', () => {
    const bytes = Uint8Array.from([0xc8, 0xe9, 0x82, 0xa1, 0x86, 0xc2, 0xf9, 0xe5, 0x86, 0x1a, 0x41]);
    expect(dosDungeonTexts(bytes)).toEqual(['Hi!', 'Bye']);
  });
  it('split Atari ST text on NUL and join wrapped lines with a space', () => {
    const bytes = Uint8Array.from([...Buffer.from('ONE\r\nTWO'), 0, ...Buffer.from('THREE'), 0]);
    expect(atariDungeonTexts(bytes)).toEqual(['ONE TWO', 'THREE']);
  });
});

describe('c64DungeonTexts', () => {
  it('reads the NUL-ended screen-code messages of the run that has the most words, and drops what follows the last NUL', () => {
    const screen = (text: string) => [...text].map((c) => (c >= 'A' && c <= 'Z' ? c.charCodeAt(0) - 64 : c.charCodeAt(0)));
    const bytes = Uint8Array.from([0, 0, 0xa9, 0x60, ...screen('YOU SEE A DOOR.'), 0, ...screen('IT IS OPEN.'), 0, ...screen('JU'), 0x1c]);
    expect(c64DungeonTexts(bytes)).toEqual(['YOU SEE A DOOR.', 'IT IS OPEN.']);
  });
});

describe('dungeon texts', () => {
  const data = loadGameData(findImages());
  it('are read for DOS and Atari ST, with the same count in most dungeons', () => {
    expect(data.dungeons.length).toBe(DUNGEON_COUNT);
    for (const d of data.dungeons) {
      expect(Object.keys(d.texts).sort()).toEqual([...data.versions].sort());
    }
    if (data.versions.includes('c64') && data.versions.includes('atari-st')) {
      for (const d of data.dungeons)
        expect(Math.abs((d.texts.c64?.length ?? 0) - (d.texts['atari-st']?.length ?? 0))).toBeLessThanOrEqual(1);
      expect(data.dungeons[1].texts.c64?.[0]).toBe('YOU FIND AN EMPTY BOTTLE.');
    }
    if (!data.versions.includes('dos') || !data.versions.includes('atari-st')) return;
    const same = data.dungeons.filter((d) => d.texts.dos?.length === d.texts['atari-st']?.length).length;
    expect(same).toBe(10);
    expect(data.dungeons[0].texts.dos?.length).toBe(41);
    expect(data.dungeons[0].texts.dos?.[0]).toBe('Psst. Do you want to buy a magic dagger for 500 copper (y/n)?');
  });
});
