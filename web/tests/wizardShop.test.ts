import { describe, expect, it } from 'vitest';
import { canImprove, improve, wizardOffer } from '../src/game/wizardShop.ts';
import { EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const character = (gold: number, inUse = 1) => {
  const r = new Uint8Array(162);
  r[31] = inUse;
  r[40] = gold;
  for (let s = 0; s < 10; s++) r.fill(255, ITEM_OFFSET + s * 8, ITEM_OFFSET + s * 8 + 8);
  return r;
};
const weapon = (r: Uint8Array, slot: number, part: number) => {
  r[ITEM_OFFSET + slot * 8] = 26;
  r[ITEM_OFFSET + slot * 8 + 1] = part;
};

describe('which items can be improved', () => {
  it('are those with a modifier from 62 to 80 that is not the last of its five', () => {
    const slot = (part: number) => Uint8Array.from([26, part, 255, 255, 255, 255, 1, 0]);
    expect([61, 62, 65, 66, 67, 80, 81, 255].map((p) => canImprove(slot(p)))).toEqual([false, true, true, false, true, true, false, false]);
    expect(canImprove(Uint8Array.from([EMPTY_SLOT, 62]))).toBe(false);
  });
});

describe('the Wizard shop', () => {
  it('collects 50 gold from the characters in order and lists the items it can improve', () => {
    const a = character(30);
    const b = character(40);
    const away = character(99, 0);
    weapon(b, 2, 62);
    const offer = wizardOffer([a, b, away]);
    expect(offer).toEqual({ payments: [30, 20, 0], candidates: [{ character: 1, slot: 2 }] });
  });
  it('turns the customer away when the party has under 50 gold', () => {
    expect(wizardOffer([character(20), character(29)])).toBe('poor');
  });
  it('improves the chosen item by one step and takes the gold', () => {
    const a = character(30);
    const b = character(40);
    weapon(b, 2, 62);
    const records = [a, b];
    const offer = wizardOffer(records);
    if (offer === 'poor') throw new Error('offer expected');
    expect(improve(records, offer, { character: 1, slot: 2 })).toBe(true);
    expect([b[ITEM_OFFSET + 17], a[40], b[40]]).toEqual([63, 0, 20]);
  });
  it('refuses an item that was not offered', () => {
    const a = character(60);
    weapon(a, 0, 66);
    const offer = wizardOffer([a]);
    if (offer === 'poor') throw new Error('offer expected');
    expect(improve([a], offer, { character: 0, slot: 0 })).toBe(false);
    expect(a[40]).toBe(60);
  });
});
