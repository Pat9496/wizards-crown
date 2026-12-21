import { describe, expect, it } from 'vitest';
import { dosItems, dosWeaponStats } from '../src/data/items.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { characterFighter, monsterFighter, type FighterItem } from '../src/game/fighters.ts';

const items: FighterItem[] = [];
items[26] = { category: 0, damage: 4, kind: 2, protection: [0, 0, 0, 0, 0] };
items[31] = { category: 1, damage: 10, kind: 1, protection: [0, 0, 0, 0, 0] };
items[50] = { category: 8, damage: 0, kind: 0, protection: [6, 6, 6, 0, 0] };
items[54] = { category: 13, damage: 0, kind: 0, protection: [6, 8, 5, 0, 0] };
items[60] = { category: 1, damage: 12, kind: 1, protection: [0, 0, 0, 0, 0] };

function record(equipped: [number, number][]): Uint8Array {
  const r = new Uint8Array(162);
  r[21] = 16;
  r[25] = 55;
  r[49] = 30;
  r[50] = 81;
  r[57] = 57;
  r.fill(0xff, 82);
  equipped.forEach(([type, flag], slot) => {
    const at = 82 + slot * 8;
    r.set([type, 0xff, 0xff, 0xff, 0xff, 0xff, 1, flag], at);
  });
  return r;
}

describe('a character as a fighter', () => {
  it('fights unarmed with a quarter of its strength when nothing is wielded', () => {
    const f = characterFighter(record([]), items);
    expect(f).toMatchObject({ weapon: 4, kind: 0, attackSkill: 30, life: 55, shield: 57, baseDefence: 15 });
  });
  it('takes damage, kind and skill from the equipped weapon and ignores one that is not equipped', () => {
    const f = characterFighter(
      record([
        [26, 0x00],
        [31, 0x80],
      ]),
      items,
    );
    expect(f).toMatchObject({ weapon: 10, kind: 1, attackSkill: 81, baseDefence: 40 });
  });
  it('adds the protection of equipped armour and takes the shield strength from its largest value', () => {
    const f = characterFighter(
      record([
        [54, 0x80],
        [50, 0x80],
      ]),
      items,
    );
    expect(f.armour).toEqual([6, 8, 5, 0]);
    expect(f.shieldStrength).toBe(6);
  });
  it('reads the two injury bytes from the record', () => {
    const r = record([]);
    r[29] = 7;
    r[30] = 3;
    expect(characterFighter(r, items)).toMatchObject({ serious: 7, light: 3 });
  });
});

describe('a monster as a fighter', () => {
  it('maps the stat bytes onto strength, life, damage, skills and protection', () => {
    const stats = new Uint8Array(35);
    stats[0] = 9;
    stats[2] = 40;
    stats[11] = 6;
    stats[12] = 1;
    stats[19] = 2;
    stats[22] = 5;
    stats[23] = 7;
    stats[25] = 20;
    stats[26] = 50;
    expect(monsterFighter(stats, items)).toMatchObject({
      strength: 9,
      life: 40,
      weapon: 6,
      kind: 1,
      attackSkill: 50,
      baseDefence: 25,
      shield: 20,
      armour: [2, 0, 0, 5],
      armourOther: 7,
    });
  });
  it('recovers every round when one of the ability stats 6 to 9 is 2', () => {
    const stats = new Uint8Array(35);
    expect(monsterFighter(stats, items).recovering).toBe(false);
    stats[8] = 2;
    expect(monsterFighter(stats, items).recovering).toBe(true);
  });
  it('adds a carried weapon and sets the shield strength from the shield item', () => {
    const stats = new Uint8Array(35);
    stats[11] = 6;
    stats[31] = 60;
    stats[32] = 0x31;
    expect(monsterFighter(stats, items)).toMatchObject({ weapon: 18, kind: 1, shieldStrength: 4 });
  });
});

describe('the starting party as fighters', () => {
  const images = findImages();
  it('gives Lord Miles his longsword, shield and armour', () => {
    if (!images.dos) return;
    const exe = images.dos.read('wc.exe');
    const stats = dosWeaponStats(exe);
    const table = dosItems(exe).map((item, k) => ({
      category: item.category,
      damage: stats[k].damage,
      kind: stats[k].kind,
      protection: stats[k].protection,
    }));
    const party = loadGameData(images).startParty.dos;
    const miles = characterFighter(party!.characters[0].record, table);
    expect(miles).toMatchObject({ weapon: 10, kind: 1, attackSkill: 81, shield: 57, shieldStrength: 6, life: 55 });
    expect(miles.armour).toEqual([6, 8, 5, 0]);
  });
});
