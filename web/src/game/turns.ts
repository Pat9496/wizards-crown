import type { Random } from './encounter.ts';

export const TICKS = 12;
export const SLOTS = 32;
export const ACTION_COST = 30;

export function runRound(counters: number[], speeds: readonly number[], act: (slot: number) => boolean, random: Random): boolean {
  for (let tick = 0; tick < TICKS; tick++) {
    for (let slot = 0; slot < SLOTS; slot++) counters[slot] = ((counters[slot] & 0x7f) + speeds[slot]) & 0x7f;
    const remaining = Array.from({ length: SLOTS }, (_, slot) => slot);
    while (remaining.length > 0) {
      const slot = remaining.splice(random(remaining.length - 1), 1)[0];
      if (counters[slot] < ACTION_COST) continue;
      if (act(slot)) return true;
      counters[slot] -= ACTION_COST;
    }
  }
  return false;
}
