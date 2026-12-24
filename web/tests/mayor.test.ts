import { describe, expect, it } from 'vitest';
import { lordReward, mayorReward } from '../src/game/mayor.ts';

const character = (inUse: number) => {
  const r = new Uint8Array(162);
  r[31] = inUse;
  return r;
};
const counters = (a: number, b: number) => {
  const c = new Uint8Array(105);
  c[14] = a;
  c[15] = b;
  return c;
};

describe('the Town Mayor', () => {
  it('pays two gold to each character in use once the zones are cleared', () => {
    const records = [character(1), character(0), character(1)];
    const story = new Uint8Array(18);
    expect(mayorReward(records, counters(100, 250), story)).toBe(true);
    expect([records[0][40], records[1][40], records[2][40]]).toEqual([2, 0, 2]);
    expect(story[4]).toBe(1);
  });
  it('pays only once', () => {
    const story = new Uint8Array(18);
    const records = [character(1)];
    mayorReward(records, counters(100, 250), story);
    expect(mayorReward(records, counters(100, 250), story)).toBe(false);
    expect(records[0][40]).toBe(2);
  });
  it('waits until the first counter is below 0xBF and the second is at least 0xF5', () => {
    const story = new Uint8Array(18);
    expect(mayorReward([character(1)], counters(0xbf, 250), story)).toBe(false);
    expect(mayorReward([character(1)], counters(100, 0xf4), story)).toBe(false);
  });
});

describe('the Lord of the Manor', () => {
  const holder = (inUse: number) => {
    const r = character(inUse);
    for (let s = 0; s < 10; s++) r[82 + s * 8] = 0xff;
    return r;
  };
  it('does nothing before the quest is done or after the reward', () => {
    expect(lordReward([holder(1)], new Uint8Array(18))).toEqual({ kind: 'none' });
    const story = new Uint8Array(18);
    story[8] = 0x80;
    expect(lordReward([holder(1)], story)).toEqual({ kind: 'none' });
  });
  it('gives the magic sword to the first character with room and closes the quest', () => {
    const story = new Uint8Array(18);
    story[8] = 1;
    const full = holder(1);
    for (let s = 0; s < 10; s++) full[82 + s * 8] = 3;
    const free = holder(1);
    const records = [holder(0), full, free];
    expect(lordReward(records, story)).toEqual({ kind: 'given', character: 2 });
    expect(Array.from(free.subarray(82, 90))).toEqual([0x1e, 0x3f, 255, 255, 255, 255, 1, 0]);
    expect(story[8]).toBe(0x80);
  });
  it('keeps the sword for later when nobody can carry it', () => {
    const story = new Uint8Array(18);
    story[8] = 1;
    const full = holder(1);
    for (let s = 0; s < 10; s++) full[82 + s * 8] = 3;
    expect(lordReward([full], story)).toEqual({ kind: 'full' });
    expect(story[8]).toBe(1);
  });
});
