import { createBattle, playRound, type Battle, type Commands, type Report } from './battleRun.ts';
import type { Random } from './encounter.ts';
import type { Fighter, Outcome, Poison } from './fight.ts';
import type { Effect } from './spells.ts';
import { characterFighter, monsterFighter, type FighterItem } from './fighters.ts';
import type { EncounterGroup } from './model.ts';

export const MAX_MONSTERS = 24;
export const MAX_ROUNDS = 60;

export interface Fight {
  battle: Battle;
  labels: string[];
  sources: Uint8Array[];
  log: Report[];
  outcome: Outcome;
  rounds: number;
  partySize: number;
}

export interface FightResult {
  outcome: Outcome;
  lines: string[];
  party: Fighter[];
  defeated: Uint8Array[];
}

export function groupSize(number: number, random: Random, dungeon = false): number {
  if (dungeon) return number;
  return random(number) + 1 + (number >> 1);
}

export function startFight(
  records: readonly Uint8Array[],
  names: readonly string[],
  group: EncounterGroup,
  monsters: readonly { name: string; stats: Uint8Array }[],
  items: readonly FighterItem[],
  random: Random,
  dungeon = false,
  poisons: readonly Poison[] = [],
): Fight {
  const labels = [...names];
  const sources: Uint8Array[] = [];
  const foes = group.monsters.flatMap((id, k) =>
    id === 255 || !monsters[id]
      ? []
      : Array.from({ length: groupSize(group.sizes[k], random, dungeon) }, () => {
          labels.push(monsters[id].name);
          sources.push(monsters[id].stats);
          return monsterFighter(monsters[id].stats, items);
        }),
  );
  const battle = createBattle(
    records.map((record, k) => {
      const fighter = characterFighter(record, items);
      if (poisons[k]) fighter.poison = { ...poisons[k] };
      return fighter;
    }),
    foes.slice(0, MAX_MONSTERS),
    true,
  );
  return { battle, labels, sources, log: [], outcome: 'going', rounds: 0, partySize: records.length };
}

export function fightLabel(fight: Fight, slot: number): string {
  return fight.labels[slot < 8 ? slot : fight.partySize + slot - 8] ?? `fighter ${slot}`;
}

function spellText(effect: Effect): string {
  switch (effect.kind) {
    case 'damage':
      if (effect.result.kind === 'none') return 'and nothing happens';
      if (effect.result.kind === 'blocked') return 'and the protection stops it';
      return effect.result.dead ? 'and kills it' : effect.result.down ? 'and puts it down' : 'and wounds it';
    case 'poison':
      return effect.poisoned ? 'and poisons it' : 'but it resists the poison';
    case 'fizzle':
      return 'but the spell fizzles';
    case 'armor':
      return 'and the side is better protected';
    default:
      return 'and nothing happens';
  }
}

export function reportLine(fight: Fight, entry: Report, spellNames: readonly string[] = []): string {
  const who = fightLabel(fight, entry.attacker);
  const target = fightLabel(fight, entry.defender);
  if ('spell' in entry) return `${who} casts ${spellNames[entry.spell] ?? `spell ${entry.spell}`} at ${target} ${spellText(entry.effect)}.`;
  const what =
    entry.result.kind === 'miss'
      ? 'misses'
      : entry.result.kind === 'blocked'
        ? 'is stopped by protection'
        : `hits for ${entry.result.damage}${entry.result.down ? ' and puts it down' : ''}`;
  return `${who} attacks ${target} and ${what}.`;
}

export function fightRound(fight: Fight, random: Random, commands?: Commands, spellNames: readonly string[] = []): string[] {
  const before = fight.log.length;
  fight.outcome = playRound(fight.battle, random, 0, undefined, fight.log, commands);
  fight.rounds += 1;
  return fight.log.slice(before).map((entry) => reportLine(fight, entry, spellNames));
}

export function finishFight(fight: Fight, spellNames: readonly string[] = []): FightResult {
  return {
    outcome: fight.outcome,
    lines: fight.log.map((entry) => reportLine(fight, entry, spellNames)),
    party: fight.battle.party,
    defeated: fight.outcome === 'won' ? fight.sources.slice(0, MAX_MONSTERS) : [],
  };
}

export function fightGroup(
  records: readonly Uint8Array[],
  names: readonly string[],
  group: EncounterGroup,
  monsters: readonly { name: string; stats: Uint8Array }[],
  items: readonly FighterItem[],
  random: Random,
  dungeon = false,
  poisons: readonly Poison[] = [],
): FightResult {
  const fight = startFight(records, names, group, monsters, items, random, dungeon, poisons);
  fightRound(fight, random);
  while (fight.rounds < MAX_ROUNDS && fight.outcome === 'going') fightRound(fight, random);
  return finishFight(fight);
}
