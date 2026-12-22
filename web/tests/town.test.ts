import { describe, expect, it } from 'vitest';
import { buy, coinValue, freeSlot, giveItem, pay, tavern, temple } from '../src/game/town.ts';

function record(coins: number[], fatigue = 0, inUse = 1): Uint8Array {
  const r = new Uint8Array(162);
  r[31] = inUse;
  r[33] = fatigue;
  r.set(coins, 37);
  return r;
}

describe('coins', () => {
  it('count four denominations worth 1, 10, 100 and 1000', () => {
    expect(coinValue(record([3, 2, 1, 4]))).toBe(3 + 20 + 100 + 4000);
  });
  it('pay from the smallest coins and give change in the denominations used', () => {
    const r = record([5, 0, 2, 0]);
    expect(pay(r, 300)).toBe(false);
    expect(pay(r, 100)).toBe(true);
    expect([...r.subarray(37, 41)]).toEqual([5, 0, 1, 0]);
    expect(pay(r, 105)).toBe(true);
    expect([...r.subarray(37, 41)]).toEqual([0, 0, 0, 0]);
  });
  it('break a larger coin and leave the higher ones alone', () => {
    const r = record([0, 0, 1, 7]);
    expect(pay(r, 30)).toBe(true);
    expect([...r.subarray(37, 41)]).toEqual([0, 7, 0, 7]);
  });
  it('refuse a price above everything the character has', () => {
    const r = record([9, 9, 9, 0]);
    expect(pay(r, 1000)).toBe(false);
    expect([...r.subarray(37, 41)]).toEqual([9, 9, 9, 0]);
  });
});

describe('the tavern', () => {
  it('lowers the fatigue of every character in use by 1 for each 10 paid, as far as the money goes', () => {
    const paying = record([0, 3, 0, 0], 5);
    const idle = record([0, 5, 0, 0], 0);
    const away = record([0, 5, 0, 0], 4, 0);
    const second = record([0, 3, 0, 0], 2, 2);
    const result = tavern([paying, idle, away, second], () => 0);
    expect(result.rested).toEqual([0, 3]);
    expect(paying[33]).toBe(2);
    expect(coinValue(paying)).toBe(0);
    expect(away[33]).toBe(4);
  });
  it('tells a rumour only when the draw is 128 or more', () => {
    expect(tavern([], () => 127).rumour).toBeUndefined();
    expect(tavern([], (most) => (most === 255 ? 128 : 3)).rumour).toBe(3);
  });
});

describe('buying an item', () => {
  function empty(coins: number[]): Uint8Array {
    const r = record(coins);
    r.fill(0xff, 82);
    return r;
  }
  it('puts the item into the first free slot as an unequipped entry', () => {
    const r = empty([0, 0, 0, 0]);
    expect(freeSlot(r)).toBe(0);
    expect(giveItem(r, 26, 1)).toBe(true);
    expect([...r.subarray(82, 90)]).toEqual([26, 255, 255, 255, 255, 255, 1, 0]);
    expect(freeSlot(r)).toBe(1);
  });
  it('takes the price and gives the item', () => {
    const r = empty([0, 0, 3, 0]);
    expect(buy(r, 26, 1, 50)).toBe(true);
    expect(coinValue(r)).toBe(250);
    expect(r[82]).toBe(26);
  });
  it('refuses when the money or the room is missing and changes nothing', () => {
    const poor = empty([5, 0, 0, 0]);
    expect(buy(poor, 26, 1, 50)).toBe(false);
    expect(coinValue(poor)).toBe(5);
    expect(poor[82]).toBe(0xff);
    const full = empty([0, 0, 9, 0]);
    for (let slot = 0; slot < 10; slot++) giveItem(full, 1, 0);
    expect(buy(full, 26, 1, 50)).toBe(false);
    expect(coinValue(full)).toBe(900);
  });
});

describe('the temple', () => {
  it('sets the byte at offset 43 to the byte at offset 77 for every character in use', () => {
    const a = record([0, 0, 0, 0]);
    a[43] = 3;
    a[77] = 62;
    const b = record([0, 0, 0, 0], 0, 0);
    b[43] = 1;
    b[77] = 9;
    expect(temple([a, b])).toEqual([0]);
    expect(a[43]).toBe(62);
    expect(b[43]).toBe(1);
  });
});
