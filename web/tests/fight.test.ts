import { describe, expect, it } from 'vitest';
import { attack, battleOutcome, endOfRound, fighter } from '../src/game/fight.ts';

const sword = fighter({ attackSkill: 80, weapon: 20, kind: 4, strength: 16 });

describe('an attack', () => {
  it('misses when the defence draw outweighs the attack draw', () => {
    const target = fighter({ baseDefence: 100, life: 50 });
    expect(attack(sword, target, (most) => (most === 80 ? 0 : 100))).toEqual({ kind: 'miss' });
    expect(target.light + target.serious).toBe(0);
  });
  it('does nothing when the protection takes all of the damage', () => {
    const target = fighter({ baseDefence: 0, life: 50, armourOther: 30 });
    expect(attack(sword, target, () => 0)).toEqual({ kind: 'blocked', absorbed: false });
  });
  it('records the injury on the defender and knocks it out when the sum passes its life', () => {
    const target = fighter({ life: 5 });
    const result = attack(sword, target, () => 0);
    expect(result.kind).toBe('hit');
    expect(target.light + target.serious).toBeGreaterThan(5);
    expect(target.down).toBe(true);
  });
  it('lets an absorbing shield add its strength to the protection', () => {
    const target = fighter({ life: 50, shield: 40, shieldStrength: 25 });
    expect(attack(sword, target, (most) => (most === 80 ? 20 : 0))).toEqual({ kind: 'blocked', absorbed: true });
  });
  it('leaves a defender up when the injury stays within half of its life', () => {
    const target = fighter({ life: 1000 });
    const result = attack(sword, target, () => 0);
    expect(result).toMatchObject({ kind: 'hit', down: false });
    expect(target.down).toBe(false);
  });
});

describe('the end of a round', () => {
  it('takes the bleeding from life and kills a fighter whose life reaches 0', () => {
    const target = fighter({ life: 10, bleedLight: 3, bleedSerious: 4 });
    endOfRound(target, 10, false);
    expect(target).toMatchObject({ life: 3, dead: false });
    endOfRound(target, 10, false);
    expect(target).toMatchObject({ life: 0, dead: true });
  });
  it('puts a fighter down when its injuries reach its life', () => {
    const target = fighter({ life: 10, light: 6, serious: 4 });
    endOfRound(target, 10, false);
    expect(target.down).toBe(true);
  });
  it('uses the own recovering flag of the fighter when none is given', () => {
    const target = fighter({ life: 5, light: 4, recovering: true });
    endOfRound(target, 10);
    expect(target).toMatchObject({ life: 10, light: 0 });
  });
  it('heals injuries and bleeding and regains life when recovering, never above the maximum', () => {
    const target = fighter({ life: 8, light: 5, serious: 9, bleedLight: 2, bleedSerious: 1 });
    endOfRound(target, 10, true);
    expect(target).toMatchObject({ life: 10, light: 1, serious: 1, bleedLight: 0, bleedSerious: 0 });
  });
});

describe('the end of a battle', () => {
  it('is won when no monster can fight, lost when no character can, and going otherwise', () => {
    const up = () => fighter({ life: 5 });
    expect(battleOutcome([up()], [fighter({ down: true }), fighter({ dead: true })])).toBe('won');
    expect(battleOutcome([fighter({ down: true })], [up()])).toBe('lost');
    expect(battleOutcome([up(), fighter({ dead: true })], [up()])).toBe('going');
  });
});
