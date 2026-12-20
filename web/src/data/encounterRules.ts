import type { EncounterRules, EncounterZone } from '../game/model.ts';

export const ENCOUNTER_ZONES = 105;
export const ZONE_RECORD = 20;

const ANCHOR = [190, 246, 199, 180, 0, 1, 190, 191];
const ANCHOR_AT = 14;

function find(raw: Uint8Array, needle: number[]): number {
  for (let at = 0; at + needle.length <= raw.length; at++) if (needle.every((value, i) => raw[at + i] === value)) return at;
  return -1;
}

export function encounterRules(raw: Uint8Array): EncounterRules {
  const found = find(raw, ANCHOR);
  const first = found - ANCHOR_AT;
  if (found < 0 || first < 0 || first + ENCOUNTER_ZONES * 5 > raw.length) throw new Error('No encounter tables found in the program');
  const array = (k: number) => raw.slice(first + k * ENCOUNTER_ZONES, first + (k + 1) * ENCOUNTER_ZONES);
  return { day: array(0), night: array(1), second: array(2), step: array(3), floor: array(4) };
}

export function dosEncounterZones(raw: Uint8Array): EncounterZone[] {
  if (raw.length !== ENCOUNTER_ZONES * ZONE_RECORD) throw new Error('The DOS encounter entry file is 2,100 bytes');
  return Array.from({ length: ENCOUNTER_ZONES }, (_, n) => {
    const at = n * ZONE_RECORD;
    const count = raw[at] + 1;
    if (count + 2 > ZONE_RECORD) throw new Error(`Encounter zone ${n} lists too many entries`);
    return { fixed: raw[at + 1], entries: Array.from(raw.subarray(at + 2, at + 2 + count)) };
  });
}
