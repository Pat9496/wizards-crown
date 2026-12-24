import { describe, expect, it } from 'vitest';
import { nearSquares } from '../src/game/formation.ts';
import { gameKey } from '../src/ui/keys.ts';

describe('nearSquares', () => {
  const map = new Uint8Array(25);
  it('lists the nearest open squares first, starting with the origin', () => {
    const found = nearSquares(map, 5, { x: 2, y: 2 }, 5);
    expect(found[0]).toEqual({ x: 2, y: 2 });
    expect(found).toHaveLength(5);
  });
  it('skips walls and taken squares and never leaves the map', () => {
    const walled = map.slice();
    walled[2 * 5 + 3] = 1;
    const found = nearSquares(walled, 5, { x: 2, y: 2 }, 30, new Set([12]));
    expect(found.some((s) => s.x === 3 && s.y === 2)).toBe(false);
    expect(found.some((s) => s.x === 2 && s.y === 2)).toBe(false);
    expect(found.every((s) => s.x >= 0 && s.y >= 0 && s.x < 5 && s.y < 5)).toBe(true);
  });
});

describe('gameKey', () => {
  it('turns keys into the codes the program reads', () => {
    expect(gameKey('a')).toBe(0x61);
    expect(gameKey('Enter')).toBe(13);
    expect(gameKey('ArrowUp')).toBe(0xc8);
    expect(gameKey('Shift')).toBeUndefined();
  });
});
