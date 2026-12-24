import { describe, expect, it } from 'vitest';
import { carriedCoins, carriedSlots, carriedItems, characterSheet } from '../src/game/partyView.ts';
import { COIN_OFFSET, EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const record = () => {
  const r = new Uint8Array(162);
  for (let slot = 0; slot < 10; slot++) r[ITEM_OFFSET + slot * 8] = EMPTY_SLOT;
  return r;
};

describe('party sheet', () => {
  it('lists coins by kind and says when there are none', () => {
    const r = record();
    expect(carriedCoins(r)).toBe('no coins');
    r[COIN_OFFSET] = 5;
    r[COIN_OFFSET + 2] = 2;
    expect(carriedCoins(r)).toBe('5 copper, 2 electrum');
  });
  it('lists carried items and marks the ones in use', () => {
    const r = record();
    r[ITEM_OFFSET] = 3;
    r[ITEM_OFFSET + 8] = 4;
    r[ITEM_OFFSET + 15] = 0x80;
    expect(carriedItems(r, (n) => `item ${n}`)).toEqual(['item 3', 'item 4 (in use)']);
  });
  it('puts the status line first', () => {
    const r = record();
    r[25] = 7;
    r[24] = 9;
    expect(characterSheet(r, 'HERO', () => '?').split('\n')[0]).toContain('life 7/9');
  });
  it('lists the slots that hold an item with their numbers', () => {
    const r = record();
    r[ITEM_OFFSET + 16] = 5;
    expect(carriedSlots(r, (n) => `item ${n}`)).toEqual([{ slot: 2, label: 'item 5' }]);
  });
});
