import type { EncounterRules, EncounterZone } from './model.ts';

export type Random = (most: number) => number;

export type Outcome = { kind: 'group'; group: number } | { kind: 'event'; event: number };

export interface Roll {
  fired: boolean;
  counter: number;
}

export type Search = { kind: 'nothing'; counter: number } | { kind: 'found'; outcome: Outcome; counter: number };

function draw(counter: number, random: Random): number {
  const drawn = random(counter);
  return drawn === 0 ? 1 : drawn;
}

function lower(rules: EncounterRules, counter: number, zone: number): number {
  const step = rules.step[zone];
  const floor = rules.floor[zone];
  const lowered = counter >= step ? counter - step : floor;
  return lowered < floor ? floor : lowered;
}

export function roll(rules: EncounterRules, counters: Uint8Array, zone: number, night: boolean, random: Random): Roll {
  const counter = counters[zone];
  const limit = (night ? rules.night : rules.day)[zone];
  if (limit === 0 || draw(counter, random) < limit) return { fired: false, counter };
  return { fired: true, counter: lower(rules, counter, zone) };
}

export function outcome(zone: EncounterZone, entering: boolean, random: Random): Outcome {
  const entry = entering ? zone.fixed : zone.entries[random(zone.entries.length - 1)];
  return entry >= 0x80 ? { kind: 'group', group: entry & 0x7f } : { kind: 'event', event: entry };
}

export function search(
  rules: EncounterRules,
  counters: Uint8Array,
  zone: number,
  night: boolean,
  zones: EncounterZone[],
  random: Random,
): Search {
  const first = roll(rules, counters, zone, night, random);
  if (first.fired) return { kind: 'found', outcome: outcome(zones[zone], false, random), counter: first.counter };
  const counter = counters[zone];
  const second = rules.second[zone];
  if (second === 0 || draw(counter, random) < second) return { kind: 'nothing', counter };
  return { kind: 'found', outcome: outcome(zones[zone], true, random), counter: lower(rules, counter, zone) };
}
