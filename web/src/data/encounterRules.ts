import type { EncounterRules, EncounterZone } from '../game/model.ts';

export const ENCOUNTER_ZONES = 105;
export const ZONE_RECORD = 20;

const ANCHOR = [190, 246, 199, 180, 0, 1, 190, 191];
const ANCHOR_AT = 14;
const LONG = 4;
const ATARI_TABLE_GAP = ENCOUNTER_ZONES * LONG + LONG;
const ATARI_TABLES = [0, 1, 2, 3, 5];
const EMPTY_RECORD = 0xea;
const MOST_ENTRIES = 17;
const MOST_EVENT = 30;
const GROUPS = 81;

function find(raw: Uint8Array, needle: number[], stride = 1, offset = 0): number {
  for (let at = 0; at + (needle.length - 1) * stride + offset < raw.length; at++)
    if (needle.every((value, i) => raw[at + i * stride + offset] === value)) return at;
  return -1;
}

export function encounterRules(raw: Uint8Array): EncounterRules {
  const found = find(raw, ANCHOR);
  const first = found - ANCHOR_AT;
  if (found < 0 || first < 0 || first + ENCOUNTER_ZONES * 5 > raw.length) throw new Error('No encounter tables found in the program');
  const array = (k: number) => raw.slice(first + k * ENCOUNTER_ZONES, first + (k + 1) * ENCOUNTER_ZONES);
  return { day: array(0), night: array(1), second: array(2), step: array(3), floor: array(4) };
}

export function atariEncounterRules(raw: Uint8Array): EncounterRules {
  const found = find(raw, ANCHOR, LONG, LONG - 1);
  const first = found - ANCHOR_AT * LONG;
  const end = first + (ATARI_TABLES[4] + 1) * ATARI_TABLE_GAP;
  if (found < 0 || first < 0 || end > raw.length) throw new Error('No encounter tables found in the Atari ST program');
  const [day, night, second, step, floor] = ATARI_TABLES.map((k) =>
    Uint8Array.from({ length: ENCOUNTER_ZONES }, (_, n) => raw[first + k * ATARI_TABLE_GAP + n * LONG + LONG - 1]),
  );
  return { day, night, second, step, floor };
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

function plausible(value: number): boolean {
  return value === 0 || value <= MOST_EVENT || (value >= 0x80 && (value & 0x7f) < GROUPS);
}

function unpack(stream: number[], at: number, zones: EncounterZone[], short = -1): EncounterZone[] | undefined {
  if (zones.length === ENCOUNTER_ZONES) return zones;
  const count = stream[at];
  if (count === undefined) return undefined;
  if (count === EMPTY_RECORD) return unpack(stream, at + 1, [...zones, { fixed: 0, entries: [0] }], short);
  const fixed = stream[at + 1];
  if (count > MOST_ENTRIES || fixed === undefined || !plausible(fixed)) return undefined;
  if (count === 0) {
    const bare = unpack(stream, at + 2, [...zones, { fixed, entries: [0] }], short);
    if (bare) return bare;
    const entry = stream[at + 2];
    return entry !== undefined && plausible(entry) ? unpack(stream, at + 3, [...zones, { fixed, entries: [entry] }], short) : undefined;
  }
  const own = zones.length === short ? Array.from({ length: count }, (_, k) => count - 1 - k) : [count];
  for (const length of own) {
    const entries = stream.slice(at + 2, at + 3 + length);
    if (entries.length !== length + 1 || !entries.every(plausible)) continue;
    const rest = unpack(stream, at + 3 + length, [...zones, { fixed, entries }], short);
    if (rest) return rest;
  }
  return undefined;
}

const PACKED_START = [0, 0, ...Array.from({ length: 12 }, (_, k) => [0, k + 1]).flat(), 0, 0, 0x80, 0x0b, 0, 0xae, 0xae];
const PACKED_LENGTH = 600;

function packed(stream: number[]): EncounterZone[] {
  const zones = unpack(stream, 0, []);
  if (zones) return zones;
  for (let short = 0; short < ENCOUNTER_ZONES; short++) {
    const lenient = unpack(stream, 0, [], short);
    if (lenient) return lenient;
  }
  throw new Error('The packed encounter entries cannot be read');
}

export function c64EncounterZones(raw: Uint8Array): EncounterZone[] {
  const at = find(raw, PACKED_START);
  if (at < 0) throw new Error('No encounter entries found in the C64 program');
  return packed(Array.from(raw.subarray(at, at + PACKED_LENGTH)));
}

export function atariEncounterZones(raw: Uint8Array): EncounterZone[] {
  const at = find(raw, PACKED_START, LONG, LONG - 1);
  if (at < 0) throw new Error('No encounter entries found in the Atari ST program');
  return packed(Array.from({ length: PACKED_LENGTH }, (_, k) => raw[at + k * LONG + LONG - 1] ?? 0));
}
