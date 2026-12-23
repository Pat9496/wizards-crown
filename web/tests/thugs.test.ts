import { describe, expect, it } from 'vitest';
import { lordReward } from '../src/game/mayor.ts';
import { thugs } from '../src/game/thugs.ts';

describe('the thugs and the girl', () => {
  it('starts a fight and opens the Lord of the Manor when helped', () => {
    const story = new Uint8Array(18);
    const result = thugs('help', story);
    expect(result).toMatchObject({ kind: 'fight', group: 0x2f });
    expect(story[8]).toBe(1);
    const member = new Uint8Array(162);
    member[31] = 1;
    for (let slot = 0; slot < 10; slot++) member[82 + slot * 8] = 0xff;
    expect(lordReward([member], story).kind).toBe('given');
  });
  it('closes the Lord of the Manor when ignored', () => {
    const story = new Uint8Array(18);
    expect(thugs('ignore', story)).toEqual({ kind: 'ignored' });
    expect(story[8]).toBe(0x80);
    expect(lordReward([new Uint8Array(162)], story).kind).toBe('none');
  });
  it('happens only once', () => {
    const story = new Uint8Array(18);
    story[8] = 1;
    expect(thugs('help', story)).toEqual({ kind: 'none' });
    expect(story[8]).toBe(1);
  });
});
