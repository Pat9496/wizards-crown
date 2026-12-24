import { describe, expect, it } from 'vitest';
import { applyRewards, coinGifts, collectRewards } from '../src/game/rewards.ts';
import { COIN_OFFSET, EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const character = (inUse: number) => {
  const record = new Uint8Array(162);
  record[31] = inUse;
  for (let slot = 0; slot < 10; slot++) record[ITEM_OFFSET + slot * 8] = EMPTY_SLOT;
  return record;
};

describe('coin gifts', () => {
  it('pays nothing for an amount of 0', () => {
    expect(coinGifts(0, 255, [character(1)], () => 0)).toEqual([]);
  });
  it('stops at the first kind whose roll misses the chance', () => {
    expect(coinGifts(10, 50, [character(1)], () => 200)).toEqual([]);
  });
  it('pays every kind when the rolls are low, to a character in use', () => {
    const gifts = coinGifts(10, 100, [character(0), character(1)], (most) => (most === 7 ? 1 : 4));
    expect(gifts.map((gift) => gift.kind)).toEqual([0, 1, 2, 3]);
    expect(gifts.every((gift) => gift.character === 1 && gift.count === 4)).toBe(true);
  });
  it('shifts the roll down by the amount divided by 100', () => {
    const rolls = (most: number) => (most === 255 ? 254 : 0);
    expect(coinGifts(99, 255, [character(1)], rolls)).toEqual([]);
    expect(coinGifts(300, 255, [character(1)], rolls).map((gift) => gift.kind)).toEqual([0, 1, 2]);
  });
});

describe('rewards', () => {
  const stats = new Uint8Array(35);
  stats[16] = 10;
  stats[31] = 9;
  it('collects the items a monster carries and its coins', () => {
    const rewards = collectRewards([stats], [character(1)], () => 0);
    expect(rewards.items).toEqual([9]);
    expect(rewards.coins.length).toBe(4);
  });
  it('adds coins up to 250 and gives items to the first character with room', () => {
    const records = [character(0), character(1)];
    records[1][COIN_OFFSET] = 245;
    const left = applyRewards(records, { coins: [{ character: 1, kind: 0, count: 20 }], items: [9] }, () => 1);
    expect(records[1][COIN_OFFSET]).toBe(250);
    expect(records[1][ITEM_OFFSET]).toBe(9);
    expect(records[0][ITEM_OFFSET]).toBe(EMPTY_SLOT);
    expect(left).toEqual([]);
  });
  it('hands back items that nobody can carry', () => {
    const full = character(1);
    for (let slot = 0; slot < 10; slot++) full[ITEM_OFFSET + slot * 8] = 1;
    expect(applyRewards([full], { coins: [], items: [9] }, () => 1)).toEqual([9]);
  });
});
