import { describe, expect, it } from 'vitest';
import { brew } from '../src/game/alchemist.ts';
import { COIN_OFFSET, EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const alchemist = () => {
  const r = new Uint8Array(162);
  for (let s = 0; s < 10; s++) r[ITEM_OFFSET + s * 8] = EMPTY_SLOT;
  r[49 + 23] = 90;
  r[COIN_OFFSET] = 200;
  r[COIN_OFFSET + 1] = 20;
  return r;
};

describe('the alchemist', () => {
  it('needs the alchemy skill', () => {
    const r = alchemist();
    r[49 + 23] = 0;
    expect(brew(r, 0, () => 0)).toEqual({ kind: 'noSkill' });
  });
  it('needs a free slot and enough money', () => {
    const full = alchemist();
    for (let s = 0; s < 10; s++) full[ITEM_OFFSET + s * 8] = 1;
    expect(brew(full, 0, () => 0)).toEqual({ kind: 'full' });
    const poor = alchemist();
    poor[COIN_OFFSET] = 0;
    poor[COIN_OFFSET + 1] = 0;
    expect(brew(poor, 0, () => 0)).toEqual({ kind: 'poor' });
  });
  it('makes a vial with the spell when the skill beats the roll and the difficulty', () => {
    const r = alchemist();
    expect(brew(r, 2, () => 10)).toEqual({ kind: 'made', spell: 10 });
    expect([r[ITEM_OFFSET], r[ITEM_OFFSET + 2], r[ITEM_OFFSET + 3], r[ITEM_OFFSET + 6]]).toEqual([4, 10, 0x80, 1]);
  });
  it('still takes the money when the potion fails', () => {
    const r = alchemist();
    expect(brew(r, 8, () => 60)).toEqual({ kind: 'failed' });
    expect(r[ITEM_OFFSET]).toBe(EMPTY_SLOT);
    expect(r[COIN_OFFSET] + r[COIN_OFFSET + 1] * 10).toBeLessThan(400);
  });
});
