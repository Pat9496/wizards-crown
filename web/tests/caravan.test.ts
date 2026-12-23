import { describe, expect, it } from 'vitest';
import { caravan } from '../src/game/caravan.ts';

describe('the merchant caravan', () => {
  it('warns about brigands when talked to', () => {
    const story = new Uint8Array(18);
    const result = caravan('talk', story, () => 0);
    expect(result.kind).toBe('nothing');
    expect(result.lines[0]).toContain('brigands');
    expect([...story]).toEqual(new Array(18).fill(0));
  });
  it('lets the party leave', () => {
    expect(caravan('leave', new Uint8Array(18), () => 0)).toEqual({ kind: 'nothing', lines: [] });
  });
  it('fights the guards on the first attack and raises the count', () => {
    const story = new Uint8Array(18);
    const result = caravan('attack', story, () => 0);
    expect(result).toMatchObject({ kind: 'fight', group: 0x2d, brigands: false });
    expect(story[6]).toBe(1);
    expect(story[5]).toBe(1);
  });
  it('clears the first-attack flag on later attacks', () => {
    const story = new Uint8Array(18);
    story[6] = 2;
    story[5] = 1;
    caravan('attack', story, () => 7);
    expect(story[5]).toBe(0);
    expect(story[6]).toBe(3);
  });
  it('turns into a brigand ambush when the roll is below the count', () => {
    const story = new Uint8Array(18);
    story[6] = 3;
    const result = caravan('attack', story, () => 2);
    expect(result).toMatchObject({ kind: 'fight', group: 0x30, brigands: true });
    expect(story[5]).toBe(0xff);
    expect(story[6]).toBe(3);
  });
});
