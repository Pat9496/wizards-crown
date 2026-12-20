import { describe, expect, it } from 'vitest';
import { atariDungeonTexts, dosDungeonTexts } from '../src/data/dungeonTexts.ts';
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

describe('dungeon texts', () => {
  const data = loadGameData(findImages());
  it('are read for DOS and Atari ST, with the same count in most dungeons', () => {
    expect(data.dungeons.length).toBe(DUNGEON_COUNT);
    for (const d of data.dungeons) {
      expect(Object.keys(d.texts).sort()).toEqual(['atari-st', 'dos'].filter((v) => data.versions.includes(v as 'dos')).sort());
    }
    if (!data.versions.includes('dos') || !data.versions.includes('atari-st')) return;
    const same = data.dungeons.filter((d) => d.texts.dos?.length === d.texts['atari-st']?.length).length;
    expect(same).toBe(10);
    expect(data.dungeons[0].texts.dos?.length).toBe(41);
    expect(data.dungeons[0].texts.dos?.[0]).toBe('Psst. Do you want to buy a magic dagger for 500 copper (y/n)?');
  });
});
