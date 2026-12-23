export interface Clock {
  minutes: number;
  hours: number;
  day: number;
  epoch: number;
}

export const MINUTES_PER_HOUR = 60;
export const HOURS_PER_DAY = 24;
export const DAYS_PER_EPOCH = 200;
export const NIGHT_FROM = 16;
export const CLOCK_START = 1;

export function clockFrom(header: Uint8Array): Clock {
  return {
    minutes: header[CLOCK_START],
    hours: header[CLOCK_START + 1],
    day: header[CLOCK_START + 2],
    epoch: header[CLOCK_START + 3],
  };
}

export function addDays(clock: Clock, days: number): void {
  clock.day += days;
  while (clock.day >= DAYS_PER_EPOCH) {
    clock.day -= DAYS_PER_EPOCH;
    clock.epoch = (clock.epoch + 1) & 0xff;
  }
}

export function addHours(clock: Clock, hours: number): void {
  clock.hours += hours;
  while (clock.hours >= HOURS_PER_DAY) {
    clock.hours -= HOURS_PER_DAY;
    addDays(clock, 1);
  }
}

export function addMinutes(clock: Clock, minutes: number): void {
  clock.minutes += minutes;
  while (clock.minutes >= MINUTES_PER_HOUR) {
    clock.minutes -= MINUTES_PER_HOUR;
    addHours(clock, 1);
  }
}

export function restUntilMorningOrNight(clock: Clock): void {
  while (clock.hours !== 0 && clock.hours < NIGHT_FROM) addHours(clock, 1);
}
