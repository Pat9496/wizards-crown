import { describe, expect, it } from 'vitest';
import { canTrain, train, trainingPrice } from '../src/game/training.ts';
import { COIN_OFFSET } from '../src/game/town.ts';

const costs = Array.from({ length: 30 }, () => 4);
const record = () => {
  const r = new Uint8Array(162);
  r[49 + 1] = 50;
  r[COIN_OFFSET + 1] = 30;
  return r;
};

describe('training', () => {
  it('only offers skills that are known, below 100 and not Awareness, Turn Undead or Luck', () => {
    const r = record();
    expect(canTrain(r, 1)).toBe(true);
    expect(canTrain(r, 2)).toBe(false);
    r[49 + 9] = 20;
    r[49 + 22] = 20;
    r[49 + 24] = 20;
    r[49 + 28] = 20;
    expect([9, 22, 24, 28].map((s) => canTrain(r, s))).toEqual([false, false, false, false]);
    r[49 + 1] = 100;
    expect(canTrain(r, 1)).toBe(false);
  });
  it('costs the skill cost times the current value', () => {
    expect(trainingPrice(record(), 1, costs)).toBe(200);
  });
  it('takes the price and raises the skill by one', () => {
    const r = record();
    expect(train(r, 1, costs)).toBe('trained');
    expect(r[50]).toBe(51);
    expect(r[COIN_OFFSET + 1]).toBe(10);
  });
  it('refuses when the money is short and keeps the skill', () => {
    const r = record();
    r[COIN_OFFSET + 1] = 5;
    expect(train(r, 1, costs)).toBe('poor');
    expect(r[50]).toBe(50);
  });
});
