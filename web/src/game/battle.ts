import type { Random } from './encounter.ts';

export const LOCATION_TABLE = [0, 0, 1, 1, 1, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4, 0, 1, 1, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 4, 4, 4];
export const INJURY_SCALE = [5, 1, 2, 3, 4];
export const BLEED_SCALE = [2, 4, 3, 1, 1];
export const SERIOUS_SCALE = [5, 4, 1, 0, 0];
export const BLEED_MASK = [31, 15, 15, 63, 63];

export interface DefenceInput {
  base: number;
  shield: number;
  helpless: boolean;
  attackerMode5: boolean;
  monsterIgnoresShield: boolean;
  shieldFacesAttacker: boolean;
}

export interface DamageInput {
  weapon: number;
  kind: number;
  attackerMode: number;
  attackerState: number;
  targetedDefender: boolean;
  strength: number;
  defenderIsMonsterKind4: boolean;
}

export interface Wound {
  injury: number;
  seriousInjuryFlag: boolean;
  bleeding: number;
  bleedsSeriously: boolean;
  lightInjury: number;
  seriousInjury: number;
}

function add255(value: number, amount: number): number {
  return Math.min(255, value + amount);
}

export function randomBetween(most: number, random: Random): number {
  return random(most - 1) + 1;
}

export function hitMargin(attack: number, defence: number, random: Random): number {
  const x = random(attack);
  const y = random(defence);
  return x - Math.max(y, defence >> 2);
}

export function defenceValue(input: DefenceInput): number {
  if (input.shield === 0) return input.base;
  if (input.helpless) return 0;
  if (input.attackerMode5) return input.base;
  if (input.monsterIgnoresShield) return input.base;
  if (input.shieldFacesAttacker) return input.base;
  return add255(input.base, input.shield);
}

export function shieldAbsorbs(attack: number, shield: number, random: Random): boolean {
  const c = random(shield);
  const w = random(attack);
  return w <= (Math.max(c, shield >> 2) + shield) >> 1;
}

export function damageStrength(input: DamageInput, random: Random): number {
  let n = input.weapon;
  if (n === 0) return 0;
  if (input.attackerState === 4) n += 2;
  if (input.targetedDefender) n += 4;
  const bonus = input.strength - 16;
  if (bonus > 0) n += bonus >> 2;
  if (input.attackerMode === 4 && input.defenderIsMonsterKind4) n = 128;
  if (input.kind < 4) n = randomBetween(n, random);
  return n;
}

export function hitLocation(kind: number, random: Random): number {
  return LOCATION_TABLE[random(15) + (kind >= 2 ? 16 : 0)];
}

export function protection(kind: number, armour: readonly number[], other: number, random: Random): number {
  if (kind >= 4) return other;
  const p = armour[kind];
  return p === 0 ? 0 : randomBetween(p, random);
}

export function injury(amount: number, random: Random): { light: number; serious: number } {
  return random(31) < amount ? { light: 0, serious: amount } : { light: amount, serious: 0 };
}

export function wound(damage: number, protectionValue: number, location: number, random: Random): Wound {
  const result: Wound = {
    injury: damage > protectionValue ? Math.min(250, INJURY_SCALE[location] * (damage - protectionValue)) : 0,
    seriousInjuryFlag: false,
    bleeding: 0,
    bleedsSeriously: false,
    lightInjury: 0,
    seriousInjury: 0,
  };
  if (result.injury === 0) return result;
  const hurt = injury(result.injury, random);
  result.lightInjury = hurt.light;
  result.seriousInjury = hurt.serious;
  const left = randomBetween(damage, random) - protectionValue;
  if (left <= 0) return result;
  result.bleeding = Math.min(250, BLEED_SCALE[location] * left) >> 1;
  result.bleedsSeriously = (random(255) & BLEED_MASK[location]) >= result.bleeding;
  result.seriousInjuryFlag = Math.min(250, SERIOUS_SCALE[location] * left) > random(99);
  return result;
}

export function outOfAction(light: number, serious: number, life: number, random: Random): boolean {
  const total = light + serious;
  if (life < total) return true;
  if (life >> 1 >= total) return false;
  return random(99) >= life;
}

export function weaponShatters(
  attackerIsCharacter: boolean,
  defenderSpecial: boolean,
  damage: number,
  kind: number,
  secondDamage: number,
  secondKind: number,
): boolean {
  if (!attackerIsCharacter || !defenderSpecial) return false;
  return (damage !== 0 && kind > 2) || (secondDamage !== 0 && secondKind > 2);
}
