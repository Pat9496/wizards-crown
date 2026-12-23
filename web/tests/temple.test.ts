import { describe, expect, it } from 'vitest';
import { gateOpens, restInTemple, templeOpens } from '../src/game/temple.ts';

const member = (inUse: number) => {
  const r = new Uint8Array(162);
  r[31] = inUse;
  r[21] = 5;
  r[32] = 10;
  r[78] = 30;
  r[77] = 40;
  r[43] = 3;
  return r;
};

describe('the temple door and the magic gates', () => {
  it('opens the temple door for the guard word', () => {
    expect(templeOpens('shalpa')).toBe(true);
    expect(templeOpens(' Shalpa ')).toBe(true);
    expect(templeOpens('open')).toBe(false);
  });
  it('opens each magic gate only for its own word', () => {
    expect(gateOpens(28, 'Breakfast')).toBe(true);
    expect(gateOpens(29, 'Robin')).toBe(true);
    expect(gateOpens(28, 'Robin')).toBe(false);
    expect(gateOpens(1, 'Robin')).toBe(false);
  });
  it('restores the members in use during a rest', () => {
    const records = [member(1), member(0)];
    restInTemple(records);
    expect([records[0][32], records[0][43]]).toEqual([15, 20]);
    expect([records[1][32], records[1][43]]).toEqual([10, 3]);
  });
  it('does not rest past the limit', () => {
    const record = member(1);
    record[32] = 28;
    record[43] = 25;
    restInTemple([record]);
    expect([record[32], record[43]]).toEqual([28, 25]);
  });
});
