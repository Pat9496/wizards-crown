import type { Random } from './encounter.ts';
import type { Poison } from './fight.ts';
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

export const PRAYER_NAMES = [
  'Stop Normal Bleeding',
  'Heal Normal Injuries',
  'Stop Serious Bleeding',
  'Heal All Injury',
  'Restore Life Forces',
  'Raise Dead',
];
export const PRAYER_COSTS = [4, 8, 15, 20, 30, 45];
export const PRAYER_FLAG_OFFSET = 34;
export const POWER = 43;
export const IN_USE = 31;
export const DEAD = 3;
export const LIFE = 25;
export const LIFE_MAXIMUM = 24;
export const NORMAL_BLEEDING = 46;
export const NORMAL_INJURY_LIGHT = 47;
const RAISE_DEAD = 5;
const RESTORE_LIFE = 4;
const STOP_SERIOUS = 2;

export type Prayer = { kind: 'unable' } | { kind: 'prayed'; cost: number };

export function pray(healer: Uint8Array, patient: Uint8Array, prayer: number): Prayer {
  const cost = PRAYER_COSTS[prayer];
  if (cost === undefined || healer[PRAYER_FLAG_OFFSET] === 0 || healer[POWER] < cost || healer[IN_USE] === DEAD) return { kind: 'unable' };
  healer[POWER] -= cost;
  if (prayer >= RAISE_DEAD) patient[IN_USE] = 1;
  if (prayer >= RESTORE_LIFE) patient[LIFE] = patient[LIFE_MAXIMUM];
  if (prayer >= STOP_SERIOUS) {
    patient[LIGHT_WOUNDS] = 0;
    patient[NORMAL_INJURY_LIGHT] = 0;
  }
  if (prayer !== STOP_SERIOUS && prayer >= 1) patient[SERIOUS_WOUNDS] = 0;
  patient[NORMAL_BLEEDING] = 0;
  return { kind: 'prayed', cost };
}

export const TREAT_POISON_SKILL = 20;
export const CURE_ROLL = 99;

export type Cure = 'cured' | 'still';

export function curePoison(poison: Poison, skill: number, random: Random): Cure {
  if (poison.rounds === 0) return 'cured';
  const threshold = skill > poison.skill ? skill : 0;
  if (random(CURE_ROLL) >= threshold) {
    poison.skill = skill;
    return 'still';
  }
  poison.rounds = 0;
  return 'cured';
}

export function leaveCamp(record: Uint8Array, poison: Poison): boolean {
  let affected = false;
  if (poison.rounds > 0) {
    const life = poison.rounds * poison.life;
    record[LIFE] = record[LIFE] > life ? record[LIFE] - life : 0;
    if (record[LIFE] === 0) record[IN_USE] = DEAD;
    record[LIGHT_WOUNDS] = Math.min(255, record[LIGHT_WOUNDS] + poison.rounds * poison.light);
    poison.rounds = 0;
  }
  if (record[IN_USE] === DEAD || record[NORMAL_INJURY_LIGHT] !== 0 || record[NORMAL_BLEEDING] >= 3) affected = true;
  else record[NORMAL_BLEEDING] = 0;
  return affected;
}
