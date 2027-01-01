import type { Event } from '../game/dungeonMachine.ts';
import type { FighterView } from '../game/fightView.ts';
import type { WindowFigure } from './dungeonWindow.ts';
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

const NAME_BYTES = 20;
const LABEL_WORD = /^[A-Z]{2,6}$/;
const SEPARATOR = ': ';
const LOW_CONTROL = 0x20;
const FIELD = 3;

export function parseFightLabels(bytes: Uint8Array): string[] {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte & 0x7f);
  let run: string[] = [];
  for (const word of [...text.split('\0'), '']) {
    if (LABEL_WORD.test(word)) run.push(word);
    else if (run.length >= FIGHT_SLOT_COUNT) return run.slice(-FIGHT_SLOT_COUNT);
    else run = [];
  }
  return [];
}

export interface FightWords {
  injury: string;
  bleeding: string;
  life: string;
  typeOrder: string;
  help: string;
}

export function orderLabel(words: Pick<FightWords, 'typeOrder'>): string {
  const label = words.typeOrder
    .replace(/\s*\($/, '')
    .trim()
    .toUpperCase();
  return label === '' ? '' : label + SEPARATOR;
}

export function helpLabel(words: Pick<FightWords, 'help'>): string {
  const at = words.help.indexOf('=');
  return at < 0
    ? ''
    : words.help
        .slice(at + 1)
        .replace(/\).*$/, '')
        .trim()
        .toUpperCase();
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

export function fightText(events: readonly Event[], statusMarker: string): FightText {
  let from = 0;
  events.forEach((event, at) => {
    if (event.kind === 'clear') from = at + 1;
  });
  const texts = events
    .slice(from)
    .flatMap((event) => (event.kind === 'text' ? [[...event.text].filter((c) => c.charCodeAt(0) >= LOW_CONTROL).join('')] : []))
    .filter((text) => text.trim() !== '');
  if (statusMarker !== '' && texts.length > 1 && texts.some((text) => text.includes(statusMarker)))
    return { name: texts[0].trim(), lines: [] };
  const said = texts.map((text) => text.trim()).join(' ');
  return { name: undefined, lines: said === '' ? [] : [said] };
}

export function actingSlot(name: string | undefined, names: readonly string[]): number | undefined {
  if (name === undefined) return undefined;
  const found = names.findIndex((candidate) => candidate !== '' && candidate === name);
  return found < 0 ? undefined : found;
}

export function statusLines(name: string, fighter: FighterView | undefined, words: FightWords): string[] {
  const lines = [name];
  if (fighter && words.injury !== '' && words.bleeding !== '' && words.life !== '')
    lines.push(
      `${words.injury.toUpperCase()}${String(fighter.injury).padStart(FIELD)} ${words.bleeding.toUpperCase()}${String(fighter.bleeding).padStart(FIELD)} ${words.life.toUpperCase()}${fighter.life}`,
    );
  return lines;
}

export function orderKeys(available?: ReadonlySet<string>): OrderKey[] {
  return FIGHT_KEYS.map((key, n) => ({ key, enabled: available === undefined || available.has(key), grey: n >= FIGHT_SLOT_COUNT / 2 }));
}

export function fightFigures(fighters: readonly FighterView[], active: number | undefined): WindowFigure[] {
  const figures = fighters.map((fighter) => ({ x: fighter.x, y: fighter.y, tile: fighter.picture, active: fighter.index === active }));
  return [...figures.filter((figure) => !figure.active), ...figures.filter((figure) => figure.active)];
}
