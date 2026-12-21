import { describe, expect, it } from 'vitest';
import {
  BLOCKING_TILES,
  DIRECTIONS,
  STEPS,
  canEnter,
  chooseTarget,
  decide,
  neighbour,
  directionTo,
  turnAmount,
  turnCost,
} from '../src/game/board.ts';

describe('directions on the board', () => {
  it('numbers the eight directions clockwise from north', () => {
    const centre = { x: 5, y: 5 };
    STEPS.forEach((step, direction) => expect(directionTo(centre, { x: centre.x + step.x * 3, y: centre.y + step.y * 3 })).toBe(direction));
  });
  it('gives no direction for the same square', () => {
    expect(directionTo({ x: 2, y: 2 }, { x: 2, y: 2 })).toBe(DIRECTIONS);
  });
  it('counts the turn from the facing to the direction and its cost', () => {
    expect(turnAmount(0, 0)).toBe(0);
    expect(turnAmount(0, 2)).toBe(6);
    expect(turnCost(0, 2)).toBe(2);
    expect(turnCost(0, 4)).toBe(4);
    expect(turnCost(3, 3)).toBe(0);
    expect(turnCost(7, 1)).toBe(2);
  });
});

describe('entering a square', () => {
  it('needs a free square whose tile does not block', () => {
    expect(canEnter(0, false)).toBe(true);
    expect(canEnter(0, true)).toBe(false);
    expect(canEnter(21, false)).toBe(false);
    expect(canEnter(0x40 | 21, false)).toBe(false);
    expect(BLOCKING_TILES.size).toBe(14);
  });
});

describe('a fighter turn on the board', () => {
  const free = () => true;
  it('stays on the board when looking for a neighbour', () => {
    expect(neighbour({ x: 0, y: 0 }, 7)).toBeUndefined();
    expect(neighbour({ x: 19, y: 9 }, 3)).toBeUndefined();
    expect(neighbour({ x: 5, y: 5 }, 2)).toEqual({ x: 6, y: 5 });
  });
  it('picks the target it has to turn least for', () => {
    const me = { x: 5, y: 5, facing: 2 };
    expect(
      chooseTarget(me, [
        { x: 1, y: 5 },
        { x: 8, y: 5 },
      ]),
    ).toBe(1);
  });
  it('turns first, then attacks an adjacent target it faces', () => {
    const target = { x: 6, y: 5 };
    expect(decide({ x: 5, y: 5, facing: 0 }, [target], free)).toEqual({ kind: 'turn', facing: 2 });
    expect(decide({ x: 5, y: 5, facing: 2 }, [target], free)).toEqual({ kind: 'attack', target: 0 });
  });
  it('steps toward a distant target and goes round a blocked square', () => {
    const target = { x: 9, y: 5 };
    expect(decide({ x: 5, y: 5, facing: 2 }, [target], free)).toEqual({ kind: 'move', to: { x: 6, y: 5 }, facing: 2 });
    const blocked = (square: { x: number; y: number }) => !(square.x === 6 && square.y === 5);
    expect(decide({ x: 5, y: 5, facing: 2 }, [target], blocked)).toEqual({ kind: 'move', to: { x: 6, y: 6 }, facing: 3 });
  });
  it('waits when there is no target', () => {
    expect(decide({ x: 5, y: 5, facing: 2 }, [], free)).toEqual({ kind: 'wait' });
  });
});
