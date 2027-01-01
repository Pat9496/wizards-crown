import type { Event } from '../game/dungeonMachine.ts';
import type { BattleGroup, FighterView } from '../game/tacticalBattle.ts';
import type { WindowFigure } from './dungeonWindow.ts';
import { TILE_BYTE } from './dungeonWindow.ts';
import { FIGHT_SLOT_COUNT, type FightSlot, type OrderKey } from './outdoorFrame.ts';

export const FIGHT_KEYS: readonly string[] = [
  'a',
  'c',
  'd',
  'e',
  'f',
  'g',
  'i',
  'k',
  'l',
  'm',
  'o',
  'p',
  'q',
  'r',
  's',
  't',
  'u',
  'v',
  'w',
  'z',
];

const PARTY_SLOTS = 8;
const NAME_BYTES = 20;
const FIRST_LABEL = 'ATTAK';
const STATUS_MARKER = 'Injury:';
const LOW_CONTROL = 0x20;
const FIELD = 3;

export function parseFightLabels(bytes: Uint8Array): string[] {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte & 0x7f);
  const start = text.indexOf(`\0${FIRST_LABEL}\0`);
  if (start < 0) return [];
  const words = text.slice(start + 1).split('\0', FIGHT_SLOT_COUNT);
  return words.length === FIGHT_SLOT_COUNT && words.every((word) => /^[A-Z]+$/.test(word)) ? words : [];
}

export function fightSlots(labels: readonly string[], available?: ReadonlySet<string>): FightSlot[] {
  return Array.from({ length: FIGHT_SLOT_COUNT }, (_, slot) => {
    const n = slot % 2 === 0 ? slot / 2 : FIGHT_SLOT_COUNT / 2 + (slot - 1) / 2;
    return {
      key: FIGHT_KEYS[n],
      label: labels[n] ?? '',
      enabled: available === undefined || available.has(FIGHT_KEYS[n]),
      grey: slot % 2 === 1,
    };
  });
}

export function recordName(record: Uint8Array): string {
  let name = '';
  for (const byte of record.subarray(0, NAME_BYTES)) if (byte >= LOW_CONTROL && byte < 0x7f) name += String.fromCharCode(byte);
  return name.trim();
}

export interface FightText {
  name: string | undefined;
  lines: string[];
}

export function fightText(events: readonly Event[]): FightText {
  let from = 0;
  events.forEach((event, at) => {
    if (event.kind === 'clear') from = at + 1;
  });
  const texts = events
    .slice(from)
    .flatMap((event) => (event.kind === 'text' ? [[...event.text].filter((c) => c.charCodeAt(0) >= LOW_CONTROL).join('')] : []))
    .filter((text) => text.trim() !== '');
  if (texts.length > 1 && texts.some((text) => text.includes(STATUS_MARKER))) return { name: texts[0].trim(), lines: [] };
  const said = texts.map((text) => text.trim()).join(' ');
  return { name: undefined, lines: said === '' ? [] : [said] };
}

export function actingSlot(name: string | undefined, names: readonly string[]): number | undefined {
  if (name === undefined) return undefined;
  const found = names.findIndex((candidate) => candidate !== '' && candidate === name);
  return found < 0 ? undefined : found;
}

export function statusLines(name: string, fighter: FighterView | undefined): string[] {
  const lines = [name];
  if (fighter)
    lines.push(
      `INJURY:${String(fighter.injury).padStart(FIELD)} BLEEDING:${String(fighter.bleeding).padStart(FIELD)} LIFE:${fighter.life}`,
    );
  return lines;
}

export function orderKeys(available?: ReadonlySet<string>): OrderKey[] {
  return FIGHT_KEYS.map((key, n) => ({ key, enabled: available === undefined || available.has(key), grey: n >= FIGHT_SLOT_COUNT / 2 }));
}

export function fightFigures(
  fighters: readonly FighterView[],
  records: readonly Uint8Array[],
  group: BattleGroup,
  monsterTile: (monster: number) => number | undefined,
  active: number | undefined,
): WindowFigure[] {
  const figures = fighters.flatMap((fighter): WindowFigure[] => {
    if (fighter.index < PARTY_SLOTS) {
      const record = records[fighter.index];
      return record ? [{ x: fighter.x, y: fighter.y, tile: record[TILE_BYTE], active: fighter.index === active }] : [];
    }
    const monster = group.monsters[fighter.id];
    const tile = monster === undefined ? undefined : monsterTile(monster);
    return tile === undefined ? [] : [{ x: fighter.x, y: fighter.y, tile, active: false }];
  });
  return [...figures.filter((figure) => !figure.active), ...figures.filter((figure) => figure.active)];
}
