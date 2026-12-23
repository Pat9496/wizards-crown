import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { crowd } from '../src/game/crowd.ts';

const exe = findImages().dos?.read('wc.exe');

describe.skipIf(!exe)('the crowded square', () => {
  it('prints the fixed lines when the draw is high', () => {
    expect(crowd(exe!, () => 200)).toEqual([
      'There are many people in the square.',
      'The Party spends some time watching and',
      'listening to the crowds.',
    ]);
  });
  it('prints one of the three crowd rumours when the draw is low', () => {
    const lines = crowd(exe!, (most) => (most === 255 ? 10 : 1));
    expect(lines[1]).toContain('Someone whispers');
    expect(lines[2]).toContain('Thieves Guild');
  });
  it('reaches every rumour', () => {
    const seen = new Set<string>();
    for (const pick of [0, 1, 2]) seen.add(crowd(exe!, (most) => (most === 255 ? 0 : pick))[1]);
    expect(seen.size).toBe(3);
  });
});
