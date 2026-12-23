import { fighter, type Fighter } from './fight.ts';

export interface FighterItem {
  category: number;
  damage: number;
  kind: number;
  protection: readonly number[];
}

const ITEM_BYTES = 8;
const ITEM_OFFSET = 82;
const ITEM_SLOTS = 10;
const SKILL_BASE = 49;
const SHIELD_CLASS = 8;
export const REGENERATES = 2;

function add255(value: number, amount: number): number {
  return Math.min(255, value + amount);
}

export function characterFighter(record: Uint8Array, items: readonly FighterItem[]): Fighter {
  const skill = (id: number) => record[SKILL_BASE + id];
  const result = fighter({
    speed: record[22],
    strength: record[21],
    life: record[25],
    light: record[30],
    serious: record[29],
    weapon: record[21] >> 2,
    kind: 0,
    attackSkill: skill(0),
    shield: skill(SHIELD_CLASS),
    armour: [0, 0, 0, 0],
    armourOther: 0,
  });
  const armour = [0, 0, 0, 0, 0];
  let weaponClass = 1;
  let closeCombat = skill(0);
  let base = skill(0);
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const at = ITEM_OFFSET + slot * ITEM_BYTES;
    if (at + ITEM_BYTES > record.length) break;
    const type = record[at];
    if ((type & 0x80) !== 0 || (record[at + 7] & 0x80) === 0) continue;
    const item = items[type];
    if (!item) continue;
    const bonusSkill = record[at + 4];
    const bonus = record[at + 5];
    if (bonusSkill === SHIELD_CLASS) result.shield = add255(result.shield, bonus);
    if (bonusSkill === 0) base = add255(base, bonus);
    if (item.category < SHIELD_CLASS) {
      weaponClass = item.category < 2 ? 1 - item.category : item.category === 4 && record[at + 1] !== 0x53 ? 0 : item.category;
      closeCombat = skill(item.category);
      if (bonusSkill === item.category) closeCombat = add255(closeCombat, bonus);
      if (item.damage !== 0) {
        result.weapon = item.damage;
        result.kind = item.kind;
      }
    } else if (item.category === SHIELD_CLASS) {
      result.shieldStrength = Math.max(...item.protection);
    } else if (item.category !== 0x12) {
      item.protection.forEach((p, i) => (armour[i] = add255(armour[i], p)));
    }
  }
  result.attackSkill = closeCombat;
  result.armour = armour.slice(0, 4);
  result.armourOther = armour[4];
  result.baseDefence = (weaponClass >= 6 ? base : closeCombat) >> 1;
  return result;
}

export function monsterFighter(stats: Uint8Array, items: readonly FighterItem[]): Fighter {
  const result = fighter({
    speed: stats[1],
    strength: stats[0],
    life: stats[2],
    weapon: stats[11],
    kind: stats[12],
    attackSkill: stats[26],
    baseDefence: stats[26] >> 1,
    shield: stats[25],
    armour: [stats[19], stats[20], stats[21], stats[22]],
    armourOther: stats[23],
    recovering: [stats[6], stats[7], stats[8], stats[9]].includes(REGENERATES),
    poisonKinds: [stats[6], stats[7], stats[8], stats[9]],
  });
  const weapon = stats[31] > 0 ? items[stats[31]] : undefined;
  if (weapon) {
    result.weapon = add255(result.weapon, weapon.damage);
    result.kind = weapon.kind;
  }
  if (stats[32] > 0) result.shieldStrength = stats[32] === 0x31 ? 4 : 6;
  return result;
}
