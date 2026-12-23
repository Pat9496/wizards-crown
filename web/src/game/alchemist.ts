import type { Random } from './encounter.ts';
import { skillValue } from './camp.ts';
import { EMPTY_SLOT, ITEM_BYTES, ITEM_OFFSET, freeSlot, pay } from './town.ts';

export const ALCHEMY_SKILL = 23;
export const ALCHEMIST_EVENT = 2;
export const VIAL = 4;
export const POTION_CHARGE = 0x80;
export const POTION_SPELLS = [2, 5, 10, 12, 13, 16, 17, 19, 20];
export const POTION_PRICES = [50, 50, 150, 300, 300, 500, 500, 600, 350];
export const POTION_DIFFICULTY = [0, 0, 15, 20, 25, 50, 50, 75, 45];
export const SUCCESS_ROLL = 100;

export type Brew = { kind: 'noSkill' } | { kind: 'full' } | { kind: 'poor' } | { kind: 'failed' } | { kind: 'made'; spell: number };

export function brew(record: Uint8Array, potion: number, random: Random): Brew {
  const price = POTION_PRICES[potion];
  if (price === undefined) return { kind: 'noSkill' };
  if (record[49 + ALCHEMY_SKILL] === 0) return { kind: 'noSkill' };
  const slot = freeSlot(record);
  if (slot < 0) return { kind: 'full' };
  if (!pay(record, price)) return { kind: 'poor' };
  if (skillValue(record, ALCHEMY_SKILL) <= POTION_DIFFICULTY[potion] + random(SUCCESS_ROLL)) return { kind: 'failed' };
  const at = ITEM_OFFSET + slot * ITEM_BYTES;
  record.fill(EMPTY_SLOT, at + 1, at + 6);
  record[at] = VIAL;
  record[at + 2] = POTION_SPELLS[potion];
  record[at + 3] = POTION_CHARGE;
  record[at + 6] = 1;
  record[at + 7] = 0;
  return { kind: 'made', spell: POTION_SPELLS[potion] };
}
