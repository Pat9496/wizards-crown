import { createBattle, playRound, type Report } from './battleRun.ts';
import type { Random } from './encounter.ts';
import type { Fighter, Outcome, Poison } from './fight.ts';
import { characterFighter, monsterFighter, type FighterItem } from './fighters.ts';
import type { EncounterGroup } from './model.ts';

export const MAX_MONSTERS = 24;
export const MAX_ROUNDS = 60;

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
      const member = characterFighter(record, items);
      if (poisons[k]) member.poison = { ...poisons[k] };
      return member;
    }),
    foes.slice(0, MAX_MONSTERS),
    true,
  );
  const log: Report[] = [];
  let outcome = playRound(battle, random, 0, undefined, log);
  for (let round = 1; round < MAX_ROUNDS && outcome === 'going'; round++) outcome = playRound(battle, random, 0, undefined, log);
  const label = (slot: number) => labels[slot < 8 ? slot : records.length + slot - 8];
  const lines = log.map((entry) => {
    const what =
      entry.result.kind === 'miss'
        ? 'misses'
        : entry.result.kind === 'blocked'
          ? 'is stopped by protection'
          : `hits for ${entry.result.damage}${entry.result.down ? ' and puts it down' : ''}`;
    return `${label(entry.attacker)} attacks ${label(entry.defender)} and ${what}.`;
  });
  return { outcome, lines, party: battle.party, defeated: outcome === 'won' ? sources.slice(0, MAX_MONSTERS) : [] };
}
