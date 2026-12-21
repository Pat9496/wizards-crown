import type { Random } from './encounter.ts';
import { attack, battleOutcome, endOfRound, type Fighter, type Outcome, type Result } from './fight.ts';
import { runRound, SLOTS } from './turns.ts';

export const PARTY_SLOTS = 8;

export interface Battle {
  party: Fighter[];
  monsters: Fighter[];
  counters: number[];
  maxLife: number[];
}

export interface Report {
  attacker: number;
  defender: number;
  result: Result;
}

export type Choose = (attacker: number, opponents: readonly number[]) => number | undefined;

export function createBattle(party: Fighter[], monsters: Fighter[]): Battle {
  if (party.length > PARTY_SLOTS || monsters.length > SLOTS - PARTY_SLOTS)
    throw new Error('A battle holds at most 8 characters and 24 monsters');
  return {
    party,
    monsters,
    counters: Array<number>(SLOTS).fill(0),
    maxLife: [...party, ...monsters].map((member) => member.life),
  };
}

function slotOf(battle: Battle, slot: number): Fighter | undefined {
  return slot < PARTY_SLOTS ? battle.party[slot] : battle.monsters[slot - PARTY_SLOTS];
}

export function opponents(battle: Battle, slot: number): number[] {
  const own = slot < PARTY_SLOTS;
  const side = own ? battle.monsters : battle.party;
  const offset = own ? PARTY_SLOTS : 0;
  return side.flatMap((member, k) => (member.dead || member.down ? [] : [offset + k]));
}

export function playRound(
  battle: Battle,
  random: Random,
  hesitation = 0,
  choose: Choose = (_, list) => list[0],
  log: Report[] = [],
): Outcome {
  const speeds = Array.from({ length: SLOTS }, (_, slot) => slotOf(battle, slot)?.speed ?? 0);
  runRound(
    battle.counters,
    speeds,
    (slot) => {
      const actor = slotOf(battle, slot);
      if (!actor || actor.dead || actor.down) return false;
      if (slot >= PARTY_SLOTS && random(7) < hesitation) return false;
      const target = choose(slot, opponents(battle, slot));
      const victim = target === undefined ? undefined : slotOf(battle, target);
      if (target === undefined || !victim) return false;
      log.push({ attacker: slot, defender: target, result: attack(actor, victim, random) });
      return battleOutcome(battle.party, battle.monsters) !== 'going';
    },
    random,
  );
  [...battle.party, ...battle.monsters].forEach((member, k) => endOfRound(member, battle.maxLife[k]));
  return battleOutcome(battle.party, battle.monsters);
}
