import { describe, expect, it } from 'vitest';
import { fightGroup, groupSize } from '../src/game/fightGroup.ts';

describe('group size', () => {
  it('is a draw from 0 to the number plus 1 plus half the number on the map', () => {
    expect(groupSize(5, () => 0)).toBe(3);
    expect(groupSize(5, (most) => most)).toBe(8);
  });
  it('is exactly the number in a dungeon', () => {
    expect(groupSize(5, () => 3, true)).toBe(5);
  });
});

describe('a fight with an encounter group', () => {
  const record = new Uint8Array(162);
  record[21] = 80;
  record[25] = 200;
  record[49] = 200;
  const stats = new Uint8Array(35);
  stats[2] = 2;
  it('names the fighters in the log and ends with a result', () => {
    const result = fightGroup(
      [record],
      ['HERO'],
      { monsters: [0, 255, 255, 255], sizes: [1, 0, 0, 0] },
      [{ name: 'RAT', stats }],
      [],
      () => 0,
    );
    expect(['won', 'lost', 'going']).toContain(result.outcome);
    expect(result.lines.every((line) => line.startsWith('HERO') || line.startsWith('RAT'))).toBe(true);
    expect(result.party).toHaveLength(1);
  });
  it('skips unknown monster numbers', () => {
    const result = fightGroup(
      [record],
      ['HERO'],
      { monsters: [9, 255, 255, 255], sizes: [1, 0, 0, 0] },
      [{ name: 'RAT', stats }],
      [],
      () => 0,
    );
    expect(result.outcome).toBe('won');
    expect(result.lines).toEqual([]);
  });
});
