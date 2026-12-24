import { hitLocation, injury, outOfAction, protection } from './battle.ts';
import type { Random } from './encounter.ts';
import { inflict, type Fighter } from './fight.ts';
import { ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from './town.ts';

export const MAGIC_BOLT = 4;
export const WOUND = 8;
export const LIGHTNING_BOLT = 16;
export const LIFE_BLAST = 17;
export const ARMOR = 18;
export const POISON = 20;
export const LIFE_STEAL = 23;

export const KIND_BOLT = 2;
export const KIND_WOUND = 3;
export const KIND_LIGHTNING = 4;
export const KIND_LIFE = 5;
export const FIXED_STRENGTH: Readonly<Record<number, number>> = { [LIGHTNING_BOLT]: 40, [LIFE_BLAST]: 60, [LIFE_STEAL]: 30 };
export const SMALL_DAMAGE_MOST = 7;
export const ARMOUR_BONUS = 6;
export const POISON_CHECK = 20;
export const POISON_SPELL_LIGHT = 30;
export const POISON_SPELL_LIFE = 15;
export const POISON_SPELL_ROUNDS = 2;
export const BYTE_MAX = 255;

export type SpellResult = { kind: 'none' } | { kind: 'blocked' } | { kind: 'hit'; life: number; down: boolean; dead: boolean };

function add255(value: number, amount: number): number {
  return Math.min(BYTE_MAX, value + amount);
}

function spellKind(spell: number): number {
  switch (spell) {
    case MAGIC_BOLT:
      return KIND_BOLT;
    case WOUND:
      return KIND_WOUND;
    case LIGHTNING_BOLT:
      return KIND_LIGHTNING;
    default:
      return KIND_LIFE;
  }
}

export function isDamageSpell(spell: number): boolean {
  return spell === MAGIC_BOLT || spell === WOUND || spell === LIGHTNING_BOLT || spell === LIFE_BLAST || spell === LIFE_STEAL;
}

export function spellStrength(spell: number, random: Random): number {
  return FIXED_STRENGTH[spell] ?? random(SMALL_DAMAGE_MOST) + 1;
}

export function castDamage(spell: number, caster: Fighter, target: Fighter, random: Random): SpellResult {
  if (!isDamageSpell(spell) || target.dead) return { kind: 'none' };
  const kind = spellKind(spell);
  const strength = spellStrength(spell, random);
  const location = hitLocation(kind, random);
  const armour = protection(kind, target.armour, target.armourOther, random);
  if (strength <= armour) return { kind: 'blocked' };
  let drained = 0;
  if (kind < KIND_LIGHTNING) {
    inflict(target, strength, armour, location, random);
  } else {
    const reduced = Math.floor(strength / (armour + 1));
    if (kind === KIND_LIGHTNING) {
      const hurt = injury(reduced, random);
      target.light = add255(target.light, hurt.light);
      target.serious = add255(target.serious, hurt.serious);
    } else {
      drained = Math.min(BYTE_MAX, reduced);
      target.life = Math.max(0, target.life - drained);
    }
  }
  if (target.life === 0) {
    target.dead = true;
    target.down = true;
  } else {
    target.down = outOfAction(target.light, target.serious, target.life, random);
  }
  if (spell === LIFE_STEAL) drain(caster, drained);
  return { kind: 'hit', life: target.life, down: target.down, dead: target.dead };
}

function drain(caster: Fighter, amount: number): void {
  caster.life = add255(caster.life, amount);
  let left = amount;
  for (const field of ['light', 'serious', 'bleedLight', 'bleedSerious'] as const) {
    if (left < caster[field]) {
      caster[field] -= left;
      return;
    }
    left -= caster[field];
    caster[field] = 0;
  }
}

export function castPoison(target: Fighter, resistance: number, random: Random): boolean {
  if (resistance > random(POISON_CHECK)) return false;
  target.poison.light = POISON_SPELL_LIGHT;
  target.poison.life = POISON_SPELL_LIFE;
  target.poison.rounds = POISON_SPELL_ROUNDS;
  return true;
}

export function castArmor(side: readonly Fighter[]): void {
  for (const fighter of side) {
    fighter.armour = fighter.armour.map((value) => add255(value, ARMOUR_BONUS));
    fighter.armourOther = add255(fighter.armourOther, ARMOUR_BONUS);
  }
}

export const NO_SPELL = 0xff;
export const SINGLE_USE = 0x80;
export const SPELL_BYTE = 2;
export const CHARGE_BYTE = 3;
export const EMPTY_TYPE = 0x80;

export interface MagicSlot {
  slot: number;
  spell: number;
}

export function magicSlots(record: Uint8Array): MagicSlot[] {
  const found: MagicSlot[] = [];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const at = ITEM_OFFSET + slot * ITEM_BYTES;
    if ((record[at] & EMPTY_TYPE) !== 0 || record[at + SPELL_BYTE] === NO_SPELL) continue;
    found.push({ slot, spell: record[at + SPELL_BYTE] });
  }
  return found;
}

export function spendCharge(record: Uint8Array, slot: number): number | undefined {
  const at = ITEM_OFFSET + slot * ITEM_BYTES;
  if ((record[at] & EMPTY_TYPE) !== 0) return undefined;
  const spell = record[at + SPELL_BYTE];
  if (spell === NO_SPELL) return undefined;
  const charge = record[at + CHARGE_BYTE];
  if (charge === SINGLE_USE) {
    record.fill(0xff, at, at + ITEM_BYTES);
  } else if (charge > 0) {
    record[at + CHARGE_BYTE] = charge - 1;
    if (charge === 1) record[at + SPELL_BYTE] = NO_SPELL;
  }
  return spell;
}

export type Effect =
  | { kind: 'damage'; result: SpellResult }
  | { kind: 'poison'; poisoned: boolean }
  | { kind: 'armor' }
  | { kind: 'fizzle' }
  | { kind: 'nothing' };

export function castSpell(spell: number, caster: Fighter, target: Fighter | undefined, allies: readonly Fighter[], random: Random): Effect {
  if (isDamageSpell(spell)) {
    return { kind: 'damage', result: target ? castDamage(spell, caster, target, random) : { kind: 'none' } };
  }
  if (spell === POISON) return { kind: 'poison', poisoned: target ? castPoison(target, 0, random) : false };
  if (spell === ARMOR) {
    castArmor(allies);
    return { kind: 'armor' };
  }
  return { kind: 'nothing' };
}
