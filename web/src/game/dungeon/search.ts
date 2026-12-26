import type { Clock } from '../clock.ts';
import { GRID_SIZE } from '../model.ts';
import { KIND_RECORD, RECORD_SIZE, TYPE_TABLE } from '../dungeonSquares.ts';
import { ahead, applyFailure, pickDrawHalved, type DoorEvent, type DoorWorld, type Light } from './doors.ts';

export const SEARCH_TEXTS = {
  nothing: 'Nothing is found.',
  trap: 'A trap is found. Will you attempt to    disarm it (y/n)?',
} as const;

export const TRAP_THRESHOLD_AT = 0x20;
export const NO_TRAP_KIND = 0;
export const FIRST_PLAIN_KIND = 6;
export const BURIED_KIND = 5;
export const TRAP_ANSWER_ARGUMENT = 1;
const SKILL_BASE = 0x31;
const SEARCH_SKILL = 16;
const SEARCH_FLOOR = 0x17;
const PENALTY = 0x21;
const ITEM_SLOTS = 0x52;
const ITEM_SLOT_SIZE = 8;
const ITEM_SLOT_COUNT = 10;
const NO_ITEM = 0xff;
const ABILITY = 4;
const AMOUNT = 5;
const FLAGS = 7;
const READIED = 0x80;
const MAXIMUM = 0xff;

const signed = (value: number): number => (value << 24) >> 24;

export interface SearchSubject {
  world: DoorWorld;
  records: Uint8Array[];
  active: number;
  light: Light | undefined;
  clock: Clock;
}

export interface TrapQuestion {
  routine: number;
  tile: number;
}

export interface SearchStep {
  events: DoorEvent[];
  asking: TrapQuestion | undefined;
}

export function searchSkill(record: Uint8Array): number {
  let value = record[SKILL_BASE + SEARCH_SKILL];
  if (value === 0) return 0;
  for (let slot = 0; slot < ITEM_SLOT_COUNT; slot++) {
    const at = ITEM_SLOTS + slot * ITEM_SLOT_SIZE;
    if (record[at] === NO_ITEM || (record[at + FLAGS] & READIED) === 0) continue;
    if (record[at + ABILITY] === SEARCH_SKILL) value = Math.min(MAXIMUM, value + record[at + AMOUNT]);
  }
  return value > record[PENALTY] ? value - record[PENALTY] : 0;
}

function finish(subject: SearchSubject, events: DoorEvent[], tile: number, random: (most: number) => number): SearchStep {
  const light = subject.light ?? { word: 1, foxfire: false, unknown: [] };
  const next = applyFailure(subject.world, subject.clock, light, tile, events, random);
  if (subject.light) subject.light = next;
  return { events, asking: undefined };
}

function plain(subject: SearchSubject, tile: number, random: (most: number) => number): SearchStep {
  const events: DoorEvent[] = [{ kind: 'text', text: SEARCH_TEXTS.nothing }];
  return finish(subject, events, tile, random);
}

export function beginSearch(
  subject: SearchSubject,
  column: number,
  row: number,
  facing: number,
  random: (most: number) => number,
): SearchStep {
  const { world } = subject;
  const [x, y] = ahead(column, row, facing);
  const tile = world.extras.layers[0][y * GRID_SIZE + x] ?? 0;
  const routine = signed(world.settings[TYPE_TABLE + tile] ?? 0);
  const kind = signed(world.extras.records[KIND_RECORD * RECORD_SIZE + routine] ?? 0);
  if (kind >= FIRST_PLAIN_KIND || kind === NO_TRAP_KIND) return plain(subject, tile, random);
  const leader = subject.records[subject.active];
  const base = Math.max(searchSkill(leader), leader[SEARCH_FLOOR]);
  const most = subject.light && pickDrawHalved(subject.light, leader) ? base >> 1 : base;
  const drawn = random(most);
  const threshold = signed(world.settings[TRAP_THRESHOLD_AT + tile] ?? 0);
  if (threshold > drawn) {
    if (kind === BURIED_KIND) return plain(subject, tile, random);
    const found = random(most);
    const hidden = random(threshold);
    if (found < hidden) return { events: [{ kind: 'routine', routine, tile: 0 }], asking: undefined };
    return plain(subject, tile, random);
  }
  if (kind === BURIED_KIND) return { events: [{ kind: 'routine', routine, tile }], asking: undefined };
  return { events: [{ kind: 'text', text: SEARCH_TEXTS.trap }], asking: { routine, tile } };
}

export function answerTrap(subject: SearchSubject, question: TrapQuestion, yes: boolean, random: (most: number) => number): SearchStep {
  if (yes) return { events: [{ kind: 'routine', routine: question.routine, tile: TRAP_ANSWER_ARGUMENT }], asking: undefined };
  subject.world.settings[TRAP_THRESHOLD_AT + question.tile] = 0;
  return finish(subject, [], question.tile, random);
}
