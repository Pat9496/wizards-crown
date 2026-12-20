import type { EncounterGroup } from '../game/model.ts';

export const GROUP_COUNT = 81;
export const GROUP_RECORD = 8;
export const NO_MONSTER = 255;

const ANCHOR = [8, 8, 255, 255, 5, 5, 0, 0, 0, 255, 255, 255, 4, 0, 0, 0];

function start(raw: Uint8Array): number {
  if (raw.length === GROUP_COUNT * GROUP_RECORD) return 0;
  for (let at = 0; at + ANCHOR.length <= raw.length; at++) if (ANCHOR.every((value, i) => raw[at + i] === value)) return at;
  throw new Error('No encounter groups found');
}

export function encounterGroups(raw: Uint8Array): EncounterGroup[] {
  const first = start(raw);
  if (first + GROUP_COUNT * GROUP_RECORD > raw.length) throw new Error('The encounter groups are cut short');
  return Array.from({ length: GROUP_COUNT }, (_, n) => {
    const at = first + n * GROUP_RECORD;
    const monsters: number[] = [];
    const sizes: number[] = [];
    for (let slot = 0; slot < 4; slot++) {
      if (raw[at + slot] === NO_MONSTER) continue;
      monsters.push(raw[at + slot]);
      sizes.push(raw[at + 4 + slot]);
    }
    return { monsters, sizes };
  });
}
