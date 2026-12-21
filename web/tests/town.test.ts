import { describe, expect, it } from 'vitest';
import { coinValue, pay, tavern } from '../src/game/town.ts';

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
    const result = tavern([paying, idle, away], () => 0);
    expect(result.rested).toEqual([0]);
    expect(paying[33]).toBe(2);
    expect(coinValue(paying)).toBe(0);
    expect(away[33]).toBe(4);
  });
  it('tells a rumour only when the draw is 128 or more', () => {
    expect(tavern([], () => 127).rumour).toBeUndefined();
    expect(tavern([], (most) => (most === 255 ? 128 : 3)).rumour).toBe(3);
  });
});
