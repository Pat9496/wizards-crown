import { describe, expect, it } from 'vitest';
import { runRound } from '../src/game/turns.ts';

describe('a round of turns', () => {
  it('lets a fighter with speed 30 act once per tick, twelve times a round', () => {
    const speeds = Array<number>(32).fill(0);
    speeds[3] = 30;
    const acted: number[] = [];
    const ended = runRound(
      Array<number>(32).fill(0),
      speeds,
      (slot) => (acted.push(slot), false),
      () => 0,
    );
    expect(ended).toBe(false);
    expect(acted).toHaveLength(12);
    expect(new Set(acted)).toEqual(new Set([3]));
  });
  it('lets a slower fighter save up its speed until the counter reaches 30', () => {
    const speeds = Array<number>(32).fill(0);
    speeds[5] = 10;
    const acted: number[] = [];
    runRound(
      Array<number>(32).fill(0),
      speeds,
      (slot) => (acted.push(slot), false),
      () => 0,
    );
    expect(acted).toHaveLength(4);
  });
  it('visits every slot once in each tick, taking the drawn place among the slots left', () => {
    const speeds = Array<number>(32).fill(30);
    const first: number[] = [];
    runRound(
      Array<number>(32).fill(0),
      speeds,
      (slot) => (first.length < 32 && first.push(slot), false),
      () => 0,
    );
    expect(first).toEqual([...Array(32).keys()]);
    const last: number[] = [];
    runRound(
      Array<number>(32).fill(0),
      speeds,
      (slot) => (last.length < 32 && last.push(slot), false),
      (most) => most,
    );
    expect(last).toEqual([...Array(32).keys()].reverse());
  });
  it('stops at once when an action ends the battle', () => {
    const speeds = Array<number>(32).fill(0);
    speeds[0] = 30;
    let calls = 0;
    expect(
      runRound(
        Array<number>(32).fill(0),
        speeds,
        () => (calls++, true),
        () => 0,
      ),
    ).toBe(true);
    expect(calls).toBe(1);
  });
});
