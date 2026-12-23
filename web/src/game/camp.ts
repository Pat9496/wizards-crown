import type { Random } from './encounter.ts';
import { EMPTY_SLOT, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from './town.ts';

export const SKILL_OFFSET = 49;
export const FIRST_AID_SKILL = 15;
export const BANDAGE_CATEGORY = 21;
export const SERIOUS_WOUNDS = 29;
export const LIGHT_WOUNDS = 30;
export const SECOND_SERIOUS = 46;
export const SECOND_LIGHT = 47;
export const BANDAGE_USED_UP = 230;
export const EQUIPPED_FLAG = 0x80;

export function skillValue(record: Uint8Array, skill: number): number {
  let value = record[SKILL_OFFSET + skill];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const at = ITEM_OFFSET + slot * ITEM_BYTES;
    if ((record[at] & 0x80) !== 0 || (record[at + 7] & EQUIPPED_FLAG) === 0) continue;
    if (record[at + 4] === skill) value = Math.min(255, value + record[at + 5]);
  }
  return value;
}

export function bandageSlot(record: Uint8Array, categoryOf: (item: number) => number): number {
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const type = record[ITEM_OFFSET + slot * ITEM_BYTES];
    if ((type & 0x80) === 0 && categoryOf(type) === BANDAGE_CATEGORY) return slot;
  }
  return -1;
}

export function healWounds(record: Uint8Array, serious: number, light: number, healed: number): void {
  const left = record[serious] > healed ? record[serious] - healed : 0;
  record[light] = Math.min(255, record[light] + left);
  record[serious] = 0;
}

export type FirstAid = { kind: 'noSkill' } | { kind: 'noBandages' } | { kind: 'healed'; amount: number; usedUp: boolean };

export function firstAid(healer: Uint8Array, patient: Uint8Array, categoryOf: (item: number) => number, random: Random): FirstAid {
  const power = skillValue(healer, FIRST_AID_SKILL) >> 2;
  if (power === 0) return { kind: 'noSkill' };
  const slot = bandageSlot(healer, categoryOf);
  if (slot < 0) return { kind: 'noBandages' };
  const amount = random(power);
  healWounds(patient, SERIOUS_WOUNDS, LIGHT_WOUNDS, amount);
  healWounds(patient, SECOND_SERIOUS, SECOND_LIGHT, amount);
  const usedUp = random(255) >= BANDAGE_USED_UP;
  if (usedUp) healer[ITEM_OFFSET + slot * ITEM_BYTES] = EMPTY_SLOT;
  return { kind: 'healed', amount, usedUp };
}
