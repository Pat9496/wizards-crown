import { HELP_KEYS, commandAvailable, type MovementState } from '../game/dungeon/movement.ts';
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
