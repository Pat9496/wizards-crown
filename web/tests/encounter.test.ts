import { describe, expect, it } from 'vitest';
import { outcome, roll, search } from '../src/game/encounter.ts';
import type { EncounterRules } from '../src/game/model.ts';

function rules(): EncounterRules {
  const make = (value: number) => new Uint8Array(3).fill(value);
  return { day: make(170), night: make(100), second: make(0), step: make(5), floor: make(170) };
}

describe('the encounter roll', () => {
  it('never fires in a zone whose limit is 0', () => {
    const none = rules();
    none.day[1] = 0;
    expect(roll(none, new Uint8Array([200, 200, 200]), 1, false, (most) => most)).toEqual({ fired: false, counter: 200 });
  });
  it('fires when the draw reaches the limit and lowers the counter by the step, not below the floor', () => {
    expect(roll(rules(), new Uint8Array([200, 200, 200]), 0, false, (most) => most)).toEqual({ fired: true, counter: 195 });
    expect(roll(rules(), new Uint8Array([172, 200, 200]), 0, false, (most) => most)).toEqual({ fired: true, counter: 170 });
  });
  it('does not fire when the draw is below the limit', () => {
    expect(roll(rules(), new Uint8Array([200, 200, 200]), 0, false, () => 169)).toEqual({ fired: false, counter: 200 });
  });
  it('counts a draw of 0 as 1', () => {
    const low = rules();
    low.day[0] = 1;
    expect(roll(low, new Uint8Array([200, 200, 200]), 0, false, () => 0).fired).toBe(true);
  });
  it('uses the lower limit at night', () => {
    expect(roll(rules(), new Uint8Array([200, 200, 200]), 0, true, () => 100).fired).toBe(true);
    expect(roll(rules(), new Uint8Array([200, 200, 200]), 0, false, () => 100).fired).toBe(false);
  });
  it('sets the counter to the floor when it is lower than the step', () => {
    const small = rules();
    small.step[0] = 50;
    small.floor[0] = 1;
    expect(roll(small, new Uint8Array([20, 200, 200]), 0, false, () => 20)).toEqual({ fired: false, counter: 20 });
    small.day[0] = 10;
    expect(roll(small, new Uint8Array([20, 200, 200]), 0, false, () => 20)).toEqual({ fired: true, counter: 1 });
  });
});

describe('the outcome of a zone', () => {
  const zone = { fixed: 3, entries: [0x82, 0x16, 0xa1] };
  it('picks a random entry on the map: a group when the top bit is set, an event when not', () => {
    expect(outcome(zone, false, () => 0)).toEqual({ kind: 'group', group: 2 });
    expect(outcome(zone, false, () => 1)).toEqual({ kind: 'event', event: 0x16 });
    expect(outcome(zone, false, () => 2)).toEqual({ kind: 'group', group: 0x21 });
  });
  it('uses the fixed entry when the party enters', () => {
    expect(outcome(zone, true, () => 2)).toEqual({ kind: 'event', event: 3 });
  });
});

describe('searching a square', () => {
  const zones = [{ fixed: 3, entries: [0x82] }];
  const base = (): EncounterRules => {
    const r = rules();
    r.second = new Uint8Array(3).fill(1);
    return r;
  };
  it('finds a fight first when the roll fires', () => {
    expect(search(base(), new Uint8Array([200, 200, 200]), 0, false, zones, (most) => most)).toEqual({
      kind: 'found',
      outcome: { kind: 'group', group: 2 },
      counter: 195,
    });
  });
  it('uses the fixed entry when the roll does not fire but the second draw reaches the third table', () => {
    expect(search(base(), new Uint8Array([200, 200, 200]), 0, false, zones, () => 100)).toEqual({
      kind: 'found',
      outcome: { kind: 'event', event: 3 },
      counter: 195,
    });
  });
  it('finds nothing when the third table is 0 or the second draw falls short', () => {
    const none = base();
    none.second[0] = 0;
    expect(search(none, new Uint8Array([200, 200, 200]), 0, false, zones, () => 100)).toEqual({ kind: 'nothing', counter: 200 });
    const high = base();
    high.second[0] = 150;
    expect(search(high, new Uint8Array([200, 200, 200]), 0, false, zones, () => 100)).toEqual({ kind: 'nothing', counter: 200 });
  });
});
