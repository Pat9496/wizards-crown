import { describe, expect, it } from 'vitest';
import { addDays, addHours, addMinutes, clockFrom, restUntilMorningOrNight } from '../src/game/clock.ts';

const at = (minutes: number, hours: number, day: number, epoch = 0) => ({ minutes, hours, day, epoch });

describe('the clock', () => {
  it('reads minutes, hours, day and epoch from header bytes 2 to 5', () => {
    expect(clockFrom(Uint8Array.of(8, 0, 5, 6, 7, 8))).toEqual(at(5, 6, 7, 8));
  });
  it('carries minutes into hours, hours into days and days into the next epoch', () => {
    const clock = at(59, 23, 199);
    addMinutes(clock, 1);
    expect(clock).toEqual(at(0, 0, 0, 1));
  });
  it('adds hours and days', () => {
    const clock = at(0, 22, 3);
    addHours(clock, 3);
    expect(clock).toEqual(at(0, 1, 4));
    addDays(clock, 1);
    expect(clock.day).toBe(5);
  });
  it('lets the tavern pass time until midnight or at least 16 o clock', () => {
    const clock = at(0, 5, 3);
    restUntilMorningOrNight(clock);
    expect(clock.hours).toBe(16);
    const late = at(0, 20, 3);
    restUntilMorningOrNight(late);
    expect(late.hours).toBe(20);
  });
});

describe('saved games and the clock', () => {
  const base = {
    records: ['00'.repeat(4)],
    position: { map: 0, x: 1, y: 2 },
    counters: '',
    poison: [{ rounds: 0, light: 0, life: 0, skill: 0 }],
    story: '00'.repeat(18),
  };
  it('keeps the whole clock', async () => {
    const { load } = await import('../src/game/session.ts');
    const session = load(JSON.stringify({ ...base, clock: at(5, 6, 7, 8) }), 4);
    expect(session.clock).toEqual(at(5, 6, 7, 8));
  });
  it('reads an older save that held only the day', async () => {
    const { load } = await import('../src/game/session.ts');
    expect(load(JSON.stringify({ ...base, hour: 9 }), 4).clock).toEqual(at(0, 0, 9));
  });
  it('rejects a damaged clock', async () => {
    const { load } = await import('../src/game/session.ts');
    expect(() => load(JSON.stringify({ ...base, clock: { minutes: 'x' } }), 4)).toThrow();
  });
});
