import type { Event } from '../game/dungeonMachine.ts';
import type { DungeonEntry } from '../game/model.ts';
import { characterIndexes, LIFE_OFFSET } from '../game/session.ts';
import { gameKey } from './keys.ts';

const COLUMN_BYTE = 79;
const FACING_BYTE = 81;
const ARROW_KEYS: Readonly<Record<string, number>> = {
  ArrowUp: 0x38,
  ArrowDown: 0x32,
  ArrowLeft: 0x34,
  ArrowRight: 0x36,
};
const SELECTOR_CHANGING = 0x80;
const FORWARDED = new Set(['Enter', 'Escape']);
const FACINGS: Readonly<Record<number, string>> = { 0: 'north', 2: 'east', 4: 'south', 6: 'west' };

export const LOG_LIMIT = 14;

export function dungeonKey(key: string): number | undefined {
  const arrow = ARROW_KEYS[key];
  if (arrow !== undefined) return arrow;
  if (key.length === 1 || FORWARDED.has(key)) return gameKey(key);
  return undefined;
}

export function facingName(facing: number): string {
  return FACINGS[facing] ?? `facing ${facing}`;
}

export function withPosition(record: Uint8Array, source: Uint8Array): Uint8Array {
  const copy = record.slice();
  for (let byte = COLUMN_BYTE; byte <= FACING_BYTE; byte++) copy[byte] = source[byte];
  return copy;
}

export function resumeEntry(records: readonly Uint8Array[]): DungeonEntry {
  return {
    columns: records.map((record) => record[COLUMN_BYTE]),
    rows: records.map((record) => record[COLUMN_BYTE + 1]),
    facing: records.map((record) => record[FACING_BYTE]),
  };
}

export function foldLog(log: readonly string[], events: readonly Event[], text: (index: number) => string, limit = LOG_LIMIT): string[] {
  let lines = log.slice();
  for (const event of events) {
    switch (event.kind) {
      case 'clear':
        lines = [];
        break;
      case 'message':
        lines.push(text(event.index));
        break;
      case 'text':
        if (event.text.trim() !== '') lines.push(event.text);
        break;
      case 'question':
        lines.push(event.answer ? 'You say yes.' : 'You say no.');
        break;
      case 'camp':
        lines.push('The party may make camp: use the camp controls.');
        break;
      case 'leave':
        lines.push('You leave the dungeon.');
        break;
      case 'ending':
        lines.push('The game ends here.');
        break;
      default:
        break;
    }
  }
  return lines.slice(-limit);
}

export interface Held {
  dungeon: number;
  loading: boolean;
}

export function trackDungeon(held: Held, snapshot: { selector: number; dungeon: number | undefined }): Held {
  const loading = (snapshot.selector & SELECTOR_CHANGING) !== 0;
  return { dungeon: !loading && snapshot.dungeon !== undefined ? snapshot.dungeon : held.dungeon, loading };
}

export function followDungeon(held: Held, shown: number): number {
  return held.loading ? shown : held.dungeon;
}

export function savesDungeon(held: Held, events: readonly Event[]): boolean {
  return !held.loading && events.some((event) => event.kind === 'save');
}

const BOARD_PROMPT = '=Help)';
const SCREEN_CHANGES = ['? for help', 'Use quick combat', 'Press any key', 'eXit Camp', 'Which character will be on point'];
const ROBBED_TEXT = 'The characters are robbed.';

export function boardShown(shown: boolean, events: readonly Event[]): boolean {
  let now = shown;
  for (const event of events) {
    if (event.kind !== 'text') continue;
    if (event.text.includes(BOARD_PROMPT)) now = true;
    else if (SCREEN_CHANGES.some((change) => event.text.includes(change))) now = false;
  }
  return now;
}

export function robbedIn(events: readonly Event[]): boolean {
  return events.some((event) => event.kind === 'text' && event.text.includes(ROBBED_TEXT));
}

export function loopKey(key: string, board: boolean): number | undefined {
  return board ? gameKey(key) : dungeonKey(key);
}

export type EndState = 'lost' | 'ending';

export function endState(records: readonly Uint8Array[], events: readonly Event[]): EndState | undefined {
  if (events.some((event) => event.kind === 'ending')) return 'ending';
  const party = characterIndexes(records);
  return party.length > 0 && party.every((k) => records[k][LIFE_OFFSET] === 0) ? 'lost' : undefined;
}

export function autosaveDue(state: {
  playing: boolean;
  over: boolean;
  busy: boolean;
  left: boolean;
  fought: boolean;
  saved: boolean;
}): boolean {
  return state.playing && !state.over && !state.busy && (state.left || state.fought || state.saved);
}
