import type { SpellRule } from '../data/items.ts';
import type { Random } from './encounter.ts';
import type { Fighter } from './fight.ts';

export const MAGIC_SKILL = 27;
export const SKILL_OFFSET = 49;
export const POWER_OFFSET = 32;
export const FATIGUE_OFFSET = 33;
export const NOT_AVAILABLE = 0xff;
export const ROLL_MOST = 99;

export type Attempt = 'poor' | 'fizzle' | 'cast';

function available(rule: SpellRule | undefined): rule is SpellRule {
  return rule !== undefined && rule.difficulty !== NOT_AVAILABLE && rule.cost !== NOT_AVAILABLE;
}

export function castable(record: Uint8Array, rules: readonly SpellRule[]): number[] {
  return rules.flatMap((rule, spell) => (available(rule) && rule.cost <= record[POWER_OFFSET] ? [spell] : []));
}

export function castingAbility(record: Uint8Array, fighter: Fighter, random: Random): number {
  let skill = record[SKILL_OFFSET + MAGIC_SKILL];
  if (random(ROLL_MOST) >= fighter.life) {
    const wounds = fighter.light + fighter.serious;
    skill = wounds < skill ? skill - wounds : 0;
  }
  const fatigue = record[FATIGUE_OFFSET];
  return fatigue < skill ? skill - fatigue : 0;
}

export function attemptSpell(record: Uint8Array, fighter: Fighter, spell: number, rules: readonly SpellRule[], random: Random): Attempt {
  const rule = rules[spell];
  if (!available(rule) || record[POWER_OFFSET] < rule.cost) return 'poor';
  record[POWER_OFFSET] -= rule.cost;
  const margin = castingAbility(record, fighter, random) - rule.difficulty;
  if (margin < 0) return 'fizzle';
  return random(ROLL_MOST) < margin ? 'cast' : 'fizzle';
}
