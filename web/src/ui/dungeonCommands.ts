import { HELP_KEYS, commandAvailable, order, type MovementState } from '../game/dungeon/movement.ts';
import type { DungeonSlot } from './outdoorFrame.ts';

export const DUNGEON_KEYS: readonly string[] = ['a', 'c', 'e', 'f', 'm', 'n', 'o', 's', 't', 'w', '?'];

const LABEL_LINE = /(?:^|[\0\r\n])([A-Z]+) +- (?=[A-Z])/g;
const LABEL_RUN = 10;
const LABEL_GAP = 150;

export function parseDungeonLabels(bytes: Uint8Array): string[] {
  let text = '';
  for (const byte of bytes) text += String.fromCharCode(byte & 0x7f);
  const runs: { label: string; at: number }[][] = [];
  for (const match of text.matchAll(LABEL_LINE)) {
    const entry = { label: match[1], at: match.index };
    const run = runs[runs.length - 1];
    if (run && entry.at - run[run.length - 1].at <= LABEL_GAP) run.push(entry);
    else runs.push([entry]);
  }
  const found = runs.filter((run) => run.length === LABEL_RUN);
  return found.length === 1 ? found[0].map((entry) => entry.label) : [];
}

export function dungeonSlots(state: MovementState, labels: readonly string[]): DungeonSlot[] {
  return DUNGEON_KEYS.map((key, n) => ({
    key,
    label: labels[n] ?? '',
    enabled: key === '?' || (HELP_KEYS.includes(key) && commandAvailable(state, key)),
  }));
}

export function dungeonStatusLines(state: MovementState): string[] {
  const texts = order(state).flatMap((event) => (event.kind === 'text' ? [event.text.trim()] : []));
  return [texts[0] ?? '', `${texts[1] ?? ''}${texts[2] ?? ''}`];
}

const DIRECTION_KEYS: Readonly<Record<string, string>> = {
  '-1,-1': '7',
  '0,-1': '8',
  '1,-1': '9',
  '-1,0': '4',
  '1,0': '6',
  '-1,1': '1',
  '0,1': '2',
  '1,1': '3',
};

export function directionKey(dx: number, dy: number): string | undefined {
  return DIRECTION_KEYS[`${dx},${dy}`];
}
