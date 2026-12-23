import { describe, expect, it } from 'vitest';
import { bandageSlot, firstAid, healWounds, pray, skillValue } from '../src/game/camp.ts';
import { EMPTY_SLOT, ITEM_OFFSET } from '../src/game/town.ts';

const record = () => {
  const r = new Uint8Array(162);
  for (let slot = 0; slot < 10; slot++) r[ITEM_OFFSET + slot * 8] = EMPTY_SLOT;
  return r;
};
const category = (item: number) => (item === 7 ? 21 : 0);

describe('skill value', () => {
  it('adds the bonus of equipped items that name the skill', () => {
    const r = record();
    r[49 + 15] = 40;
    r[ITEM_OFFSET] = 3;
    r[ITEM_OFFSET + 4] = 15;
    r[ITEM_OFFSET + 5] = 20;
    expect(skillValue(r, 15)).toBe(40);
    r[ITEM_OFFSET + 7] = 0x80;
    expect(skillValue(r, 15)).toBe(60);
  });
});

describe('healing wounds', () => {
  it('turns what the healing does not cure into light wounds', () => {
    const r = record();
    r[29] = 10;
    r[30] = 250;
    healWounds(r, 29, 30, 4);
    expect([r[29], r[30]]).toEqual([0, 255]);
  });
  it('cures everything when the amount covers the serious wounds', () => {
    const r = record();
    r[29] = 3;
    r[30] = 5;
    healWounds(r, 29, 30, 9);
    expect([r[29], r[30]]).toEqual([0, 5]);
  });
});

describe('first aid', () => {
  it('needs skill and then bandages', () => {
    const healer = record();
    expect(firstAid(healer, record(), category, () => 0)).toEqual({ kind: 'noSkill' });
    healer[49 + 15] = 40;
    expect(bandageSlot(healer, category)).toBe(-1);
    expect(firstAid(healer, record(), category, () => 0)).toEqual({ kind: 'noBandages' });
  });
  it('heals the patient and sometimes uses up the bandage', () => {
    const healer = record();
    healer[49 + 15] = 40;
    healer[ITEM_OFFSET + 8] = 7;
    const patient = record();
    patient[29] = 6;
    const result = firstAid(healer, patient, category, (most) => (most === 255 ? 240 : 4));
    expect(result).toEqual({ kind: 'healed', amount: 4, usedUp: true });
    expect([patient[29], patient[30]]).toEqual([0, 2]);
    expect(healer[ITEM_OFFSET + 8]).toBe(EMPTY_SLOT);
  });
});

describe('prayer', () => {
  const priest = () => {
    const r = record();
    r[34] = 1;
    r[43] = 50;
    r[31] = 1;
    return r;
  };
  it('is refused without the gift, without power or when the praying member is dead', () => {
    const none = priest();
    none[34] = 0;
    expect(pray(none, record(), 0)).toEqual({ kind: 'unable' });
    const tired = priest();
    tired[43] = 3;
    expect(pray(tired, record(), 0)).toEqual({ kind: 'unable' });
    const dead = priest();
    dead[31] = 3;
    expect(pray(dead, record(), 0)).toEqual({ kind: 'unable' });
  });
  it('costs power and stops normal bleeding only for the first prayer', () => {
    const healer = priest();
    const patient = record();
    patient[46] = 5;
    patient[29] = 7;
    expect(pray(healer, patient, 0)).toEqual({ kind: 'prayed', cost: 4 });
    expect([healer[43], patient[46], patient[29]]).toEqual([46, 0, 7]);
  });
  it('heals all injuries with the fourth prayer', () => {
    const patient = record();
    patient[29] = 3;
    patient[30] = 4;
    patient[46] = 5;
    patient[47] = 6;
    pray(priest(), patient, 3);
    expect([patient[29], patient[30], patient[46], patient[47]]).toEqual([0, 0, 0, 0]);
  });
  it('restores life and raises the dead with the last two', () => {
    const patient = record();
    patient[24] = 40;
    patient[31] = 3;
    pray(priest(), patient, 5);
    expect([patient[31], patient[25]]).toEqual([1, 40]);
  });
});
