import { describe, expect, it } from 'vitest';
import {
  LOCATION_TABLE,
  damageStrength,
  defenceValue,
  hitLocation,
  hitMargin,
  injury,
  outOfAction,
  protection,
  shieldAbsorbs,
  weaponShatters,
  wound,
} from '../src/game/battle.ts';

const plain = {
  weapon: 10,
  kind: 4,
  attackerMode: 0,
  attackerState: 0,
  targetedDefender: false,
  strength: 16,
  defenderIsMonsterKind4: false,
};
const defence = { base: 40, shield: 20, helpless: false, attackerMode5: false, monsterIgnoresShield: false, shieldFacesAttacker: false };

describe('the hit roll', () => {
  it('is the attack draw minus the larger of the defence draw and a quarter of the defence', () => {
    expect(hitMargin(50, 40, (most) => (most === 50 ? 30 : 5))).toBe(20);
    expect(hitMargin(50, 40, (most) => (most === 50 ? 30 : 5))).toBe(30 - 10);
    expect(hitMargin(50, 40, (most) => (most === 50 ? 5 : 30))).toBe(-25);
  });
});

describe('the defence value', () => {
  it('adds the shield only when none of the exceptions applies', () => {
    expect(defenceValue(defence)).toBe(60);
    expect(defenceValue({ ...defence, shieldFacesAttacker: true })).toBe(40);
    expect(defenceValue({ ...defence, attackerMode5: true })).toBe(40);
    expect(defenceValue({ ...defence, monsterIgnoresShield: true })).toBe(40);
    expect(defenceValue({ ...defence, helpless: true })).toBe(0);
    expect(defenceValue({ ...defence, shield: 0, helpless: true })).toBe(40);
    expect(defenceValue({ ...defence, base: 250, shield: 20 })).toBe(255);
  });
  it('lets the shield absorb when the attack draw is not above the threshold', () => {
    expect(shieldAbsorbs(100, 40, (most) => (most === 40 ? 0 : 25))).toBe(true);
    expect(shieldAbsorbs(100, 40, (most) => (most === 40 ? 0 : 26))).toBe(false);
  });
});

describe('damage strength', () => {
  it('stays 0 without a weapon number and is not randomised for kinds 4 and up', () => {
    expect(damageStrength({ ...plain, weapon: 0 }, () => 0)).toBe(0);
    expect(damageStrength(plain, () => 0)).toBe(10);
  });
  it('adds the bonuses and a quarter of strength above 16', () => {
    expect(damageStrength({ ...plain, attackerState: 4, targetedDefender: true, strength: 28 }, () => 0)).toBe(10 + 2 + 4 + 3);
  });
  it('becomes 128 for the special pairing and is drawn from 1 up for kinds 0 to 3', () => {
    expect(damageStrength({ ...plain, attackerMode: 4, defenderIsMonsterKind4: true }, () => 0)).toBe(128);
    expect(damageStrength({ ...plain, kind: 1 }, () => 0)).toBe(1);
    expect(damageStrength({ ...plain, kind: 1 }, (most) => most)).toBe(10);
  });
});

describe('hit location and protection', () => {
  it('draws the location from the second half of the table for kinds 2 and up', () => {
    expect(LOCATION_TABLE).toHaveLength(32);
    expect(hitLocation(0, () => 12)).toBe(4);
    expect(hitLocation(2, () => 0)).toBe(0);
    expect(hitLocation(2, () => 12)).toBe(3);
  });
  it('is a draw from 1 up for kinds 0 to 3, 0 when the armour is 0, and a plain byte otherwise', () => {
    expect(protection(1, [0, 9, 0, 0], 7, () => 0)).toBe(1);
    expect(protection(0, [0, 9, 0, 0], 7, () => 0)).toBe(0);
    expect(protection(4, [0, 9, 0, 0], 7, () => 0)).toBe(7);
  });
});

describe('wounds', () => {
  it('puts an injury in the serious byte when the draw is below it', () => {
    expect(injury(10, () => 9)).toEqual({ light: 0, serious: 10 });
    expect(injury(10, () => 10)).toEqual({ light: 10, serious: 0 });
  });
  it('does nothing when the protection takes all the damage', () => {
    expect(wound(5, 5, 2, () => 0)).toMatchObject({ injury: 0, bleeding: 0, lightInjury: 0, seriousInjury: 0 });
  });
  it('scales by the location and caps at 250', () => {
    expect(wound(30, 0, 0, () => 99)).toMatchObject({ injury: 150, seriousInjury: 150 });
    expect(wound(100, 0, 0, () => 99).injury).toBe(250);
  });
  it('works out bleeding and the serious flag', () => {
    const result = wound(20, 5, 1, (most) => (most === 99 ? 10 : most === 255 ? 255 : 20));
    expect(result.injury).toBe(15);
    expect(result.bleeding).toBe(32);
    expect(result.bleedsSeriously).toBe(false);
    expect(result.seriousInjuryFlag).toBe(true);
  });
});

describe('the out-of-action check', () => {
  it('is decided without a draw when the sum is over life or within half of it', () => {
    expect(outOfAction(30, 31, 60, () => 0)).toBe(true);
    expect(outOfAction(10, 10, 60, () => 99)).toBe(false);
  });
  it('draws against life in between', () => {
    expect(outOfAction(20, 20, 60, () => 59)).toBe(false);
    expect(outOfAction(20, 20, 60, () => 60)).toBe(true);
  });
});

describe('shattering weapons', () => {
  it('needs a character attacking the special monster with a weapon of kind above 2', () => {
    expect(weaponShatters(true, true, 5, 3, 0, 0)).toBe(true);
    expect(weaponShatters(true, true, 0, 3, 5, 4)).toBe(true);
    expect(weaponShatters(true, true, 5, 2, 5, 1)).toBe(false);
    expect(weaponShatters(false, true, 5, 3, 0, 0)).toBe(false);
    expect(weaponShatters(true, false, 5, 3, 0, 0)).toBe(false);
  });
});
