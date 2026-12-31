import type { StartParty } from './model.ts';
import { noPoison, type Fighter, type Poison } from './fight.ts';
import type { Position } from './world.ts';
import { CITY_MAP } from './world.ts';
import { IN_USE_OFFSET } from './town.ts';
import { clockFrom, type Clock } from './clock.ts';
import type { DungeonChanges } from './dungeonChanges.ts';
import type { Version } from '../data/images.ts';

export const LIFE_OFFSET = 25;
export const SERIOUS_OFFSET = 29;
export const LIGHT_OFFSET = 30;
export const COUNTER_START = 60;
export const COUNTER_COUNT = 105;
export const PARTY_MARK = 2;
export const ACTIVE = 1;
export const STORY_START = 316;
export const STORY_COUNT = 18;
export const START_POSITION: Position = { map: CITY_MAP, x: 15, y: 28 };

export type CreatureRules = Version | 'default';

export interface Rules {
  creatures: CreatureRules;
  battle: Version;
  robbed: boolean;
  inline: boolean;
  routines: boolean;
  quick: boolean;
  board: boolean;
}

const RULE_VERSIONS: readonly string[] = ['dos', 'atari-st', 'c64'];

export const ROUTINES_DEFAULT = true;
export const QUICK_DEFAULT = true;
export const BOARD_DEFAULT = false;

export function defaultRules(): Rules {
  return {
    creatures: 'default',
    battle: 'dos',
    robbed: true,
    inline: true,
    routines: ROUTINES_DEFAULT,
    quick: QUICK_DEFAULT,
    board: BOARD_DEFAULT,
  };
}

export interface Session {
  records: Uint8Array[];
  position: Position;
  counters: Uint8Array;
  clock: Clock;
  poison: Poison[];
  story: Uint8Array;
  dungeons: DungeonChanges;
  rules: Rules;
  inside?: number | undefined;
}

export function newSession(start: StartParty): Session {
  return {
    records: start.characters.map((character) => {
      const record = character.record.slice();
      if (record[IN_USE_OFFSET] === PARTY_MARK) record[IN_USE_OFFSET] = ACTIVE;
      return record;
    }),
    position: { ...START_POSITION },
    counters: start.header.slice(COUNTER_START, COUNTER_START + COUNTER_COUNT),
    clock: clockFrom(start.header),
    poison: start.characters.map(() => noPoison()),
    story: start.header.slice(STORY_START, STORY_START + STORY_COUNT),
    dungeons: {},
    rules: defaultRules(),
  };
}

export function characterIndexes(records: readonly Uint8Array[]): number[] {
  return records.flatMap((record, k) => (record[IN_USE_OFFSET] === 0 ? [] : [k]));
}

export function characters(session: Session): number[] {
  return characterIndexes(session.records);
}

export function applyFighters(records: readonly Uint8Array[], fighters: readonly Fighter[], poison: Poison[] = []): void {
  characterIndexes(records).forEach((character, k) => {
    const fighter = fighters[k];
    const record = records[character];
    if (!fighter) return;
    record[LIFE_OFFSET] = fighter.life;
    record[SERIOUS_OFFSET] = fighter.serious;
    record[LIGHT_OFFSET] = fighter.light;
    if (poison[character]) poison[character] = { ...fighter.poison };
  });
}

export function applyBattle(session: Session, fighters: readonly Fighter[]): void {
  applyFighters(session.records, fighters, session.poison);
}

export function partyLost(session: Session): boolean {
  return characters(session).every((character) => session.records[character][LIFE_OFFSET] === 0);
}

const hex = (bytes: Uint8Array): string => [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');

function unhex(text: unknown, length?: number): Uint8Array {
  if (typeof text !== 'string' || text.length % 2 !== 0 || !/^[0-9a-f]*$/.test(text))
    throw new Error('A saved game holds a damaged byte string');
  const bytes = Uint8Array.from({ length: text.length / 2 }, (_, k) => parseInt(text.slice(k * 2, k * 2 + 2), 16));
  if (length !== undefined && bytes.length !== length) throw new Error('A saved game holds a byte string of the wrong length');
  return bytes;
}

function readPoison(raw: unknown, count: number): Poison[] {
  if (raw === undefined) return Array.from({ length: count }, () => noPoison());
  if (!Array.isArray(raw) || raw.length !== count) throw new Error('A saved game holds damaged poison data');
  return raw.map((entry: unknown) => {
    const { rounds, light, life, skill } = (entry ?? {}) as Record<string, unknown>;
    if (![rounds, light, life, skill].every((n) => Number.isInteger(n) && (n as number) >= 0 && (n as number) <= 255))
      throw new Error('A saved game holds damaged poison data');
    return { rounds: rounds as number, light: light as number, life: life as number, skill: skill as number };
  });
}

function readDungeons(raw: unknown): DungeonChanges {
  if (raw === undefined) return {};
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('A saved game holds damaged dungeon data');
  const out: Record<string, { map: Uint8Array; settings: Uint8Array }> = {};
  for (const [letter, entry] of Object.entries(raw)) {
    const { map, settings } = (entry ?? {}) as Record<string, unknown>;
    if (!/^[A-L]$/.test(letter)) throw new Error('A saved game holds damaged dungeon data');
    out[letter] = { map: unhex(map), settings: unhex(settings) };
  }
  return out;
}

function readInside(raw: unknown): number | undefined {
  if (raw === undefined) return undefined;
  if (!Number.isInteger(raw) || (raw as number) < 0 || (raw as number) > 11) throw new Error('A saved game holds a damaged dungeon');
  return raw as number;
}

function readRules(raw: unknown): Rules {
  if (raw === undefined) return defaultRules();
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new Error('A saved game holds damaged rules');
  const { creatures, battle, robbed, inline, routines, quick, board } = raw as Record<string, unknown>;
  if (typeof creatures !== 'string' || (creatures !== 'default' && !RULE_VERSIONS.includes(creatures)))
    throw new Error('A saved game holds damaged rules');
  if (typeof battle !== 'string' || !RULE_VERSIONS.includes(battle)) throw new Error('A saved game holds damaged rules');
  if (robbed !== undefined && typeof robbed !== 'boolean') throw new Error('A saved game holds damaged rules');
  if (inline !== undefined && typeof inline !== 'boolean') throw new Error('A saved game holds damaged rules');
  if (routines !== undefined && typeof routines !== 'boolean') throw new Error('A saved game holds damaged rules');
  if (quick !== undefined && typeof quick !== 'boolean') throw new Error('A saved game holds damaged rules');
  if (board !== undefined && typeof board !== 'boolean') throw new Error('A saved game holds damaged rules');
  return {
    creatures: creatures as CreatureRules,
    battle: battle as Version,
    robbed: robbed ?? true,
    inline: inline ?? true,
    routines: routines ?? ROUTINES_DEFAULT,
    quick: quick ?? QUICK_DEFAULT,
    board: board ?? BOARD_DEFAULT,
  };
}

function readClock(raw: unknown, legacyDay: unknown): Clock {
  if (raw === undefined && Number.isInteger(legacyDay)) return { minutes: 0, hours: 0, day: legacyDay as number, epoch: 0 };
  const value = raw as Record<string, unknown> | null;
  const parts = value ? [value.minutes, value.hours, value.day, value.epoch] : [];
  if (parts.length !== 4 || !parts.every((n) => Number.isInteger(n))) throw new Error('A saved game holds a damaged clock');
  const [minutes, hours, day, epoch] = parts as number[];
  return { minutes, hours, day, epoch };
}

export function save(session: Session): string {
  return JSON.stringify({
    records: session.records.map(hex),
    position: session.position,
    counters: hex(session.counters),
    clock: session.clock,
    poison: session.poison,
    story: hex(session.story),
    dungeons: Object.fromEntries(
      Object.entries(session.dungeons).map(([letter, change]) => [letter, { map: hex(change.map), settings: hex(change.settings) }]),
    ),
    rules: session.rules,
    inside: session.inside,
  });
}

export function load(text: string, recordSize: number): Session {
  const raw: unknown = JSON.parse(text);
  if (typeof raw !== 'object' || raw === null) throw new Error('A saved game is not a record');
  const { records, position, counters, hour, clock, poison, story, dungeons, rules, inside } = raw as Record<string, unknown>;
  const where = position as Record<string, unknown> | null;
  if (!Array.isArray(records) || records.length === 0 || !where) throw new Error('A saved game is incomplete');
  const { map, x, y } = where;
  if (![map, x, y].every((n) => Number.isInteger(n))) throw new Error('A saved game holds a damaged position');
  return {
    records: records.map((record) => unhex(record, recordSize)),
    position: { map: map as number, x: x as number, y: y as number },
    counters: unhex(counters),
    clock: readClock(clock, hour),
    poison: readPoison(poison, records.length),
    story: story === undefined ? new Uint8Array(STORY_COUNT) : unhex(story, STORY_COUNT),
    dungeons: readDungeons(dungeons),
    rules: readRules(rules),
    ...(inside === undefined ? {} : { inside: readInside(inside) }),
  };
}
