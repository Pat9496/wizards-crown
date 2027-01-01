import { describe, expect, it } from 'vitest';
import { canvasVisibility, lookAt } from '../src/ui/frameLook.ts';

describe('lookAt', () => {
  it('returns nothing for an empty list', () => {
    expect(lookAt([], 0)).toBeUndefined();
    expect(lookAt([], 3)).toBeUndefined();
  });

  it('clamps the index into the list', () => {
    expect(lookAt(['a', 'b'], 0)).toBe('a');
    expect(lookAt(['a', 'b'], 1)).toBe('b');
    expect(lookAt(['a', 'b'], 5)).toBe('b');
    expect(lookAt(['a', 'b'], -2)).toBe('a');
  });
});

describe('canvasVisibility', () => {
  it('shows the frame only when it was painted and the plain canvas otherwise', () => {
    expect(canvasVisibility(true)).toEqual({ frameHidden: false, plainHidden: true });
    expect(canvasVisibility(false)).toEqual({ frameHidden: true, plainHidden: false });
  });
});
