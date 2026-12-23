import { describe, expect, it } from 'vitest';
import { addCoins, haggleFactor, sellItem, sellValue } from '../src/game/market.ts';
import { COIN_OFFSET, EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const prices = { items: [10, 300, 1000, 50], spells: [200, 100] };
const slot = (bytes: number[]) => Uint8Array.from([...bytes, 255, 255, 255, 255, 255, 255, 255, 255].slice(0, 8));
const member = (inUse = 1) => {
  const r = new Uint8Array(162);
  r[31] = inUse;
  for (let s = 0; s < 10; s++) r[ITEM_OFFSET + s * 8] = EMPTY_SLOT;
  return r;
};

describe('the haggling factor', () => {
  it('is at least 32 and follows the best haggler in use', () => {
    expect(haggleFactor([member()])).toBe(32);
    const best = member();
    best[49 + 19] = 90;
    const weak = member();
    weak[49 + 19] = 40;
    const away = member(0);
    away[49 + 19] = 200;
    expect(haggleFactor([weak, best, away])).toBe(90);
  });
});

describe('the price a merchant pays', () => {
  it('is the item value times the factor over 256', () => {
    expect(sellValue(slot([2]), prices, 128)).toBe(500);
  });
  it('adds a modifier item, a spell and a bonus', () => {
    expect(sellValue(slot([0, 3, 1, 255, 2, 3]), { items: [256, 0, 0, 256], spells: [0, 256] }, 256)).toBe(256 + 256 + 256 + 120);
  });
  it('skips the spell and the bonus for an item whose second byte is a modifier of 0x80 or more', () => {
    expect(sellValue(slot([0, 0x8d, 1, 255, 2, 3]), { items: [256, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 256], spells: [0, 256] }, 256)).toBe(
      512,
    );
  });
  it('is shifted down by the penalty', () => {
    expect(sellValue(slot([2]), prices, 256, 2)).toBe(250);
  });
});

describe('adding coins', () => {
  it('writes the largest kinds first', () => {
    const r = member();
    r[COIN_OFFSET] = 5;
    addCoins(r, 1237);
    expect([r[37], r[38], r[39], r[40]]).toEqual([2, 4, 2, 1]);
  });
  it('limits a kind to 255', () => {
    const r = member();
    addCoins(r, 300000);
    expect(r[40]).toBe(255);
  });
});

describe('selling an item', () => {
  it('empties the slot and pays the seller', () => {
    const r = member();
    r.fill(255, ITEM_OFFSET + 1, ITEM_OFFSET + 8);
    r[ITEM_OFFSET] = 2;
    const paid = sellItem([r], 0, 0, prices, 0);
    expect(paid).toBe(125);
    expect(r[ITEM_OFFSET]).toBe(EMPTY_SLOT);
    expect(r[COIN_OFFSET + 2]).toBe(1);
  });
  it('refuses an empty slot', () => {
    expect(sellItem([member()], 0, 0, prices)).toBeUndefined();
  });
});
