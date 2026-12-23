import { describe, expect, it } from 'vitest';
import { fighter } from '../src/game/fight.ts';
import {
  LIFE_BLAST,
  LIFE_STEAL,
  LIGHTNING_BOLT,
  MAGIC_BOLT,
  castArmor,
  castDamage,
  castPoison,
  isDamageSpell,
} from '../src/game/spells.ts';

const sequence = (...values: number[]) => {
  let k = 0;
  return () => values[k++ % values.length];
};

describe('the damage spells', () => {
  it('knows which spells deal damage', () => {
    expect([4, 8, 16, 17, 23].every(isDamageSpell)).toBe(true);
    expect([0, 1, 18, 20].some(isDamageSpell)).toBe(false);
  });
  it('does nothing for other spells and for the dead', () => {
    expect(castDamage(18, fighter(), fighter(), () => 0)).toEqual({ kind: 'none' });
    expect(castDamage(LIFE_BLAST, fighter(), fighter({ dead: true }), () => 0)).toEqual({ kind: 'none' });
  });
  it('life blast takes life directly, divided by the protection plus one', () => {
    const target = fighter({ life: 100, armourOther: 5 });
    const result = castDamage(LIFE_BLAST, fighter(), target, () => 0);
    expect(result.kind).toBe('hit');
    expect(target.life).toBe(90);
  });
  it('is blocked when the protection is at least the strength', () => {
    const target = fighter({ life: 100, armourOther: 60 });
    expect(castDamage(LIFE_BLAST, fighter(), target, () => 0)).toEqual({ kind: 'blocked' });
    expect(target.life).toBe(100);
  });
  it('kills a target whose life runs out', () => {
    const target = fighter({ life: 20 });
    const result = castDamage(LIFE_BLAST, fighter(), target, () => 0);
    expect(result).toMatchObject({ kind: 'hit', dead: true });
    expect(target.life).toBe(0);
  });
  it('lightning adds an injury', () => {
    const target = fighter({ life: 200 });
    castDamage(LIGHTNING_BOLT, fighter(), target, () => 40);
    expect(target.light + target.serious).toBe(40);
  });
  it('a magic bolt wounds through the normal wound rules', () => {
    const target = fighter({ life: 200 });
    castDamage(MAGIC_BOLT, fighter(), target, sequence(3));
    expect(target.light + target.serious).toBeGreaterThan(0);
  });
  it('life steal heals the caster by the life taken', () => {
    const caster = fighter({ life: 50, light: 10, serious: 30 });
    const target = fighter({ life: 100 });
    castDamage(LIFE_STEAL, caster, target, () => 0);
    expect(target.life).toBe(70);
    expect(caster.life).toBe(80);
    expect([caster.light, caster.serious]).toEqual([0, 10]);
  });
});

describe('poison and armor', () => {
  it('poison is resisted when the resistance beats the draw', () => {
    const target = fighter();
    expect(castPoison(target, 10, () => 5)).toBe(false);
    expect(target.poison.rounds).toBe(0);
  });
  it('poison sets 30 light, 15 life and two rounds', () => {
    const target = fighter();
    expect(castPoison(target, 5, () => 5)).toBe(true);
    expect(target.poison).toMatchObject({ light: 30, life: 15, rounds: 2 });
  });
  it('armor adds six to every protection up to 255', () => {
    const a = fighter({ armour: [0, 10, 250, 255], armourOther: 3 });
    castArmor([a]);
    expect(a.armour).toEqual([6, 16, 255, 255]);
    expect(a.armourOther).toBe(9);
  });
});
