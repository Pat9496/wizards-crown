import { describe, expect, it } from 'vitest';
import { GATE_EVENTS, hasGateKey } from '../src/game/gate.ts';

function member(inUse: number, slot?: [number, number, number]): Uint8Array {
  const record = new Uint8Array(162);
  record[31] = inUse;
  for (let s = 0; s < 10; s++) record[82 + s * 8] = 0xff;
  if (slot) {
    record[82 + slot[0] * 8] = 0;
    record[82 + slot[0] * 8 + 1] = slot[1];
    record[82 + slot[0] * 8 + 2] = slot[2];
  }
  return record;
}

describe('the magic gate key check', () => {
  it('knows the two gate events', () => {
    expect([...GATE_EVENTS].sort()).toEqual([28, 29]);
  });
  it('needs item 0 marked 14 in any slot of a member in use', () => {
    expect(hasGateKey([member(1), member(1, [6, 14, 0])])).toBe(true);
  });
  it('does not accept another mark, another item or a member not in use', () => {
    expect(hasGateKey([member(1, [3, 13, 0])])).toBe(false);
    expect(hasGateKey([member(0, [3, 14, 0])])).toBe(false);
    const other = member(1);
    other[82] = 2;
    other[83] = 14;
    expect(hasGateKey([other])).toBe(false);
    expect(hasGateKey([])).toBe(false);
  });
});
