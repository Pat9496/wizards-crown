import type { Clock } from '../game/clock.ts';
import { HOURS_PER_DAY } from '../game/clock.ts';
import type { Status } from './outdoorFrame.ts';

export function clockStatus(clock: Clock, timeWord: (hours: number) => string): Status {
  const status: Status = { number: `${clock.epoch}/${clock.day}` };
  if (clock.hours >= 0 && clock.hours < HOURS_PER_DAY) {
    const word = timeWord(clock.hours).trim();
    if (word) status.time = word.toUpperCase();
  }
  return status;
}
