import { damageStrength, defenceValue, hitLocation, hitMargin, outOfAction, protection, shieldAbsorbs, wound } from './battle.ts';
import type { Random } from './encounter.ts';

export interface Poison {
  rounds: number;
  light: number;
  life: number;
  skill: number;
}

export const POISON_ROUNDS = 10;
export const POISON_FIRST = 6;
export const POISON_LIGHT = [4, 8, 16];
export const POISON_LIFE = [2, 4, 8];

export function noPoison(): Poison {
  return { rounds: 0, light: 0, life: 0, skill: 0 };
}

export interface Fighter {
  speed: number;
  attackSkill: number;
  baseDefence: number;
  shield: number;
  shieldStrength: number;
  armour: readonly number[];
  armourOther: number;
  strength: number;
  weapon: number;
  kind: number;
  life: number;
  light: number;
  serious: number;
  bleedLight: number;
  bleedSerious: number;
  seriousFlag: boolean;
  down: boolean;
  dead: boolean;
  recovering: boolean;
  poison: Poison;
  poisonKinds: number[];
}

export type Result =
  | { kind: 'miss' }
  | { kind: 'blocked'; absorbed: boolean }
  | { kind: 'hit'; absorbed: boolean; location: number; damage: number; down: boolean };

export function fighter(overrides: Partial<Fighter> = {}): Fighter {
  return {
    speed: 0,
    attackSkill: 0,
    baseDefence: 0,
    shield: 0,
    shieldStrength: 0,
    armour: [0, 0, 0, 0],
    armourOther: 0,
    strength: 0,
    weapon: 0,
    kind: 0,
    life: 1,
    light: 0,
    serious: 0,
    bleedLight: 0,
    bleedSerious: 0,
    seriousFlag: false,
    down: false,
    dead: false,
    recovering: false,
    poison: noPoison(),
    poisonKinds: [],
    ...overrides,
  };
}

function add255(value: number, amount: number): number {
  return Math.min(255, value + amount);
}

export function inflict(defender: Fighter, damage: number, armour: number, location: number, random: Random): void {
  const result = wound(damage, armour, location, random);
  defender.light = add255(defender.light, result.lightInjury);
  defender.serious = add255(defender.serious, result.seriousInjury);
  if (result.bleedsSeriously) defender.bleedSerious = add255(defender.bleedSerious, result.bleeding);
  else defender.bleedLight = add255(defender.bleedLight, result.bleeding);
  defender.seriousFlag = defender.seriousFlag || result.seriousInjuryFlag;
}

export function attack(attacker: Fighter, defender: Fighter, random: Random): Result {
  const defence = defenceValue({
    base: defender.baseDefence,
    shield: defender.shield,
    helpless: defender.down,
    attackerMode5: false,
    monsterIgnoresShield: false,
    shieldFacesAttacker: false,
  });
  if (hitMargin(attacker.attackSkill, defence, random) < 0) return { kind: 'miss' };
  const absorbed = defender.shield > 0 && !defender.down && shieldAbsorbs(attacker.attackSkill, defender.shield, random);
  const damage = damageStrength(
    {
      weapon: attacker.weapon,
      kind: attacker.kind,
      attackerMode: 0,
      attackerState: 0,
      targetedDefender: false,
      strength: attacker.strength,
      defenderIsMonsterKind4: false,
    },
    random,
  );
  const location = hitLocation(attacker.kind, random);
  const armour = protection(attacker.kind, defender.armour, defender.armourOther, random) + (absorbed ? defender.shieldStrength : 0);
  if (damage <= armour) return { kind: 'blocked', absorbed };
  inflict(defender, damage, armour, location, random);
  const kind = [0, 1, 2].find((k) => attacker.poisonKinds.includes(POISON_FIRST + k));
  if (kind !== undefined) {
    defender.poison.rounds = POISON_ROUNDS;
    defender.poison.light = Math.max(defender.poison.light, POISON_LIGHT[kind]);
    defender.poison.life = Math.max(defender.poison.life, POISON_LIFE[kind]);
  }
  defender.down = outOfAction(defender.light, defender.serious, defender.life, random);
  return { kind: 'hit', absorbed, location, damage, down: defender.down };
}

export const RECOVERY = [4, 8, 3, 5];
export const REGENERATION = 5;

function subtract(value: number, amount: number): number {
  return Math.max(0, value - amount);
}

export function endOfRound(target: Fighter, maxLife: number, recovering = target.recovering): void {
  if (target.dead) return;
  if (target.poison.rounds > 0) {
    target.poison.rounds -= 1;
    target.light = add255(target.light, target.poison.light);
    target.life = subtract(target.life, target.poison.life);
    if (target.poison.rounds === 0) target.poison.skill = 0;
  }
  target.life = subtract(target.life, target.bleedLight + target.bleedSerious);
  if (target.life === 0) {
    target.dead = true;
    return;
  }
  if (recovering) {
    target.light = subtract(target.light, RECOVERY[0]);
    target.serious = subtract(target.serious, RECOVERY[1]);
    target.bleedLight = subtract(target.bleedLight, RECOVERY[2]);
    target.bleedSerious = subtract(target.bleedSerious, RECOVERY[3]);
    target.life = Math.min(maxLife, target.life + REGENERATION);
  }
  if (target.light + target.serious >= target.life) target.down = true;
}

export type Outcome = 'won' | 'lost' | 'going';

function able(side: readonly Fighter[]): boolean {
  return side.some((fighter) => !fighter.dead && !fighter.down);
}

export function battleOutcome(party: readonly Fighter[], monsters: readonly Fighter[]): Outcome {
  if (!able(monsters)) return 'won';
  if (!able(party)) return 'lost';
  return 'going';
}
