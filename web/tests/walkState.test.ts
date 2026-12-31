import { describe, expect, it } from 'vitest';
import { createWalkState } from '../src/ui/walkState.ts';

describe('createWalkState', () => {
  it('starts on the outdoor map with no position and the default source', () => {
    const walk = createWalkState();
    expect(walk.kind).toBe('outdoor');
    expect(walk.source).toBe('default');
    expect(walk.walker).toBeUndefined();
    expect(walk.outside).toBeUndefined();
    expect(walk.previous).toBeUndefined();
    expect(walk.counters.length).toBe(0);
  });

  it('gives every state its own counters', () => {
    const first = createWalkState();
    const second = createWalkState();
    expect(first.counters).not.toBe(second.counters);
    first.walker = { map: 1, x: 2, y: 3 };
    first.previous = { map: 4, x: 5, y: 6 };
    expect(second.walker).toBeUndefined();
    expect(second.previous).toBeUndefined();
  });
});
