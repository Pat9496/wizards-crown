import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { dosSpellRules } from '../src/data/items.ts';
import { fighter } from '../src/game/fight.ts';
import { attemptSpell, castable, castingAbility } from '../src/game/magic.ts';

const rules = [
  { cost: 1, difficulty: 0, targeted: false },
  { cost: 4, difficulty: 20, targeted: true },
  { cost: 255, difficulty: 255, targeted: false },
  { cost: 2, difficulty: 255, targeted: false },
];
const caster = (power: number, skill: number, fatigue = 0) => {
  const r = new Uint8Array(162);
  r[32] = power;
  r[76] = skill;
  r[33] = fatigue;
  return r;
};

describe('casting by power', () => {
  it('reads the spell rules of the DOS program', () => {
    const exe = findImages().dos?.read('wc.exe');
    if (!exe) return;
    const table = dosSpellRules(exe);
    expect(table).toHaveLength(24);
    expect(table[4]).toEqual({ cost: 1, difficulty: 0, targeted: true });
    expect(table[16]).toEqual({ cost: 4, difficulty: 60, targeted: true });
    expect(table[3].difficulty).toBe(255);
  });
  it('offers the spells the power pays for and that exist', () => {
    expect(castable(caster(3, 50), rules)).toEqual([0]);
    expect(castable(caster(5, 50), rules)).toEqual([0, 1]);
  });
  it('lowers the ability by wounds and fatigue', () => {
    const member = fighter({ life: 10, light: 5, serious: 5 });
    expect(castingAbility(caster(5, 50, 8), member, () => 99)).toBe(32);
    expect(castingAbility(caster(5, 50, 8), member, () => 0)).toBe(42);
    expect(castingAbility(caster(5, 8, 0), member, () => 99)).toBe(0);
  });
  it('is too poor without power and pays the cost before the roll', () => {
    const poor = caster(3, 99);
    expect(attemptSpell(poor, fighter({ life: 100 }), 1, rules, () => 0)).toBe('poor');
    expect(poor[32]).toBe(3);
    const rich = caster(6, 99);
    expect(attemptSpell(rich, fighter({ life: 100 }), 1, rules, () => 0)).toBe('cast');
    expect(rich[32]).toBe(2);
  });
  it('fizzles when the skill is below the difficulty or the roll is too high', () => {
    expect(attemptSpell(caster(6, 10), fighter({ life: 100 }), 1, rules, () => 0)).toBe('fizzle');
    expect(attemptSpell(caster(6, 30), fighter({ life: 100 }), 1, rules, () => 99)).toBe('fizzle');
    expect(attemptSpell(caster(6, 30), fighter({ life: 100 }), 99, rules, () => 0)).toBe('poor');
  });
});
