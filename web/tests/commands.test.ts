import { describe, expect, it } from 'vitest';
import { createBattle, playRound, type Report } from '../src/game/battleRun.ts';
import { fighter } from '../src/game/fight.ts';
import { ARMOR, LIFE_BLAST, magicSlots, spendCharge } from '../src/game/spells.ts';

const quick = () => fighter({ speed: 30, attackSkill: 0, life: 200 });

describe('party commands in a round', () => {
  it('lets a member cast a spell at a chosen monster', () => {
    const target = fighter({ life: 30, speed: 0 });
    const other = fighter({ life: 30, speed: 0 });
    const battle = createBattle([quick()], [other, target]);
    const log: Report[] = [];
    playRound(
      battle,
      () => 0,
      7,
      undefined,
      log,
      () => ({ kind: 'cast', spell: LIFE_BLAST, target: 9 }),
    );
    expect(log[0]).toMatchObject({ attacker: 0, defender: 9, spell: LIFE_BLAST });
    expect(target.life).toBe(0);
    expect(other.life).toBe(30);
  });
  it('lets a member wait', () => {
    const battle = createBattle([quick()], [fighter({ life: 30 })]);
    const log: Report[] = [];
    playRound(
      battle,
      () => 0,
      7,
      undefined,
      log,
      () => ({ kind: 'wait' }),
    );
    expect(log).toHaveLength(0);
  });
  it('attacks the chosen monster', () => {
    const battle = createBattle(
      [fighter({ speed: 30, attackSkill: 200, weapon: 100, kind: 4, life: 200 })],
      [fighter({ life: 10 }), fighter({ life: 10 })],
    );
    const log: Report[] = [];
    playRound(
      battle,
      () => 0,
      7,
      undefined,
      log,
      () => ({ kind: 'attack', target: 9 }),
    );
    expect(log[0]).toMatchObject({ attacker: 0, defender: 9 });
  });
  it('plays armor only once per side', () => {
    const member = fighter({ speed: 30, life: 100, armour: [0, 0, 0, 0] });
    const battle = createBattle([member], [fighter({ life: 30 })]);
    playRound(
      battle,
      () => 0,
      7,
      undefined,
      [],
      () => ({ kind: 'cast', spell: ARMOR }),
    );
    playRound(
      battle,
      () => 0,
      7,
      undefined,
      [],
      () => ({ kind: 'cast', spell: ARMOR }),
    );
    expect(member.armour).toEqual([6, 6, 6, 6]);
  });
});

describe('magic items', () => {
  const holder = () => {
    const r = new Uint8Array(162);
    for (let s = 0; s < 10; s++) r[82 + s * 8] = 0xff;
    return r;
  };
  const put = (r: Uint8Array, slot: number, spell: number, charge: number) => {
    const at = 82 + slot * 8;
    r.set([4, 0xfe, spell, charge, 0xff, 0xff, 1, 0], at);
  };
  it('lists the items that carry a spell', () => {
    const r = holder();
    put(r, 1, 16, 3);
    put(r, 4, 0xff, 0);
    expect(magicSlots(r)).toEqual([{ slot: 1, spell: 16 }]);
  });
  it('counts charges down and empties the spell on the last one', () => {
    const r = holder();
    put(r, 0, 16, 2);
    expect(spendCharge(r, 0)).toBe(16);
    expect(r[85]).toBe(1);
    expect(spendCharge(r, 0)).toBe(16);
    expect(r[84]).toBe(0xff);
    expect(spendCharge(r, 0)).toBeUndefined();
  });
  it('never runs out for an item with no charge counter', () => {
    const r = holder();
    put(r, 0, 20, 0);
    expect(spendCharge(r, 0)).toBe(20);
    expect(spendCharge(r, 0)).toBe(20);
  });
  it('uses up a single-use item completely', () => {
    const r = holder();
    put(r, 2, 17, 0x80);
    expect(spendCharge(r, 2)).toBe(17);
    expect(r[82 + 16]).toBe(0xff);
    expect(spendCharge(r, 2)).toBeUndefined();
  });
});

describe('a fight played round by round', () => {
  it('matches the automatic fight when no commands are given', async () => {
    const { startFight, fightRound, finishFight, fightGroup } = await import('../src/game/fightGroup.ts');
    const record = new Uint8Array(162);
    record[31] = 1;
    record[25] = 100;
    record[24] = 100;
    for (let s = 0; s < 10; s++) record[82 + s * 8] = 0xff;
    const monsters = [{ name: 'Rat', stats: new Uint8Array(35) }];
    const group = { monsters: [0], sizes: [1] } as never;
    const dice = () => {
      let k = 0;
      return (most: number) => k++ % (most + 1);
    };
    const auto = fightGroup([record.slice()], ['A'], group, monsters, [], dice(), true);
    const random = dice();
    const fight = startFight([record.slice()], ['A'], group, monsters, [], random, true);
    fightRound(fight, random);
    while (fight.rounds < 60 && fight.outcome === 'going') fightRound(fight, random);
    expect(finishFight(fight).lines).toEqual(auto.lines);
  });
});
