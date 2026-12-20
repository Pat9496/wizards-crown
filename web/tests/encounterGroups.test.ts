import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { MONSTER_COUNT } from '../src/data/monsters.ts';

const data = loadGameData(findImages());

describe('the monster groups of the real game', () => {
  it('hold 81 groups that name only monsters of the table', () => {
    for (const groups of Object.values(data.encounterGroups)) {
      expect(groups.length).toBe(81);
      for (const group of groups) {
        expect(group.monsters.length).toBe(group.sizes.length);
        for (const monster of group.monsters) expect(monster).toBeLessThan(MONSTER_COUNT);
      }
    }
  });
  it('are the same in every version', () => {
    const all = Object.values(data.encounterGroups);
    for (const groups of all) expect(groups).toEqual(all[0]);
  });
  it('begin with the first two records of the DOS file', () => {
    const first = Object.values(data.encounterGroups)[0];
    expect(first[0]).toEqual({ monsters: [8, 8], sizes: [5, 5] });
    expect(first[1]).toEqual({ monsters: [0], sizes: [4] });
  });
});
