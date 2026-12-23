import { describe, expect, it } from 'vitest';
import { curePoison, leaveCamp } from '../src/game/camp.ts';
import { attack, endOfRound, fighter, noPoison } from '../src/game/fight.ts';

const strong = { speed: 0, attackSkill: 255, weapon: 255, strength: 255, kind: 0 };

describe('poison in a battle', () => {
  it('is passed on by a hit from a monster with a poison ability and keeps the stronger values', () => {
    const attacker = fighter({ ...strong, poisonKinds: [0, 7, 0, 0] });
    const defender = fighter({ life: 255, baseDefence: 0 });
    defender.poison = { rounds: 3, light: 20, life: 1, skill: 5 };
    const result = attack(attacker, defender, () => 128);
    expect(result.kind).toBe('hit');
    expect(defender.poison.rounds).toBe(10);
    expect(defender.poison.light).toBe(20);
    expect(defender.poison.life).toBe(4);
  });
  it('does nothing for an attacker without the ability', () => {
    const attacker = fighter({ ...strong });
    const defender = fighter({ life: 255 });
    attack(attacker, defender, () => 128);
    expect(defender.poison).toEqual(noPoison());
  });
  it('costs life and adds light wounds every round until it runs out', () => {
    const target = fighter({ life: 100 });
    target.poison = { rounds: 2, light: 8, life: 4, skill: 30 };
    endOfRound(target, 100);
    expect([target.life, target.light, target.poison.rounds]).toEqual([96, 8, 1]);
    endOfRound(target, 100);
    expect([target.life, target.light, target.poison.rounds, target.poison.skill]).toEqual([92, 16, 0, 0]);
  });
  it('kills a fighter whose life runs out', () => {
    const target = fighter({ life: 3 });
    target.poison = { rounds: 5, light: 0, life: 4, skill: 0 };
    endOfRound(target, 10);
    expect(target.dead).toBe(true);
  });
});

describe('curing poison', () => {
  it('always succeeds when there is no poison', () => {
    expect(curePoison(noPoison(), 0, () => 99)).toBe('cured');
  });
  it('succeeds when the roll is below the skill and remembers a failed skill', () => {
    const poison = { rounds: 5, light: 4, life: 2, skill: 0 };
    expect(curePoison(poison, 50, () => 60)).toBe('still');
    expect(poison.skill).toBe(50);
    expect(curePoison(poison, 50, () => 0)).toBe('still');
    expect(curePoison(poison, 60, () => 59)).toBe('cured');
    expect(poison.rounds).toBe(0);
  });
});

describe('leaving camp poisoned', () => {
  const record = () => {
    const r = new Uint8Array(162);
    r[31] = 1;
    r[25] = 20;
    return r;
  };
  it('takes life and adds light wounds for every round of poison left', () => {
    const r = record();
    const poison = { rounds: 3, light: 5, life: 2, skill: 0 };
    leaveCamp(r, poison);
    expect([r[25], r[30], poison.rounds]).toEqual([14, 15, 0]);
  });
  it('kills a member whose life runs out and reports them', () => {
    const r = record();
    expect(leaveCamp(r, { rounds: 10, light: 0, life: 4, skill: 0 })).toBe(true);
    expect(r[31]).toBe(3);
  });
  it('quietly ends light bleeding on an untroubled member', () => {
    const r = record();
    r[46] = 2;
    expect(leaveCamp(r, noPoison())).toBe(false);
    expect(r[46]).toBe(0);
  });
});
