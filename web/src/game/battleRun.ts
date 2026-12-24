import { BOARD_HEIGHT, BOARD_WIDTH, canEnter, decide, type Piece } from './board.ts';
import type { Random } from './encounter.ts';
import { attack, battleOutcome, endOfRound, type Fighter, type Outcome, type Result } from './fight.ts';
import { castSpell, ARMOR, type Effect } from './spells.ts';
import { runRound, SLOTS } from './turns.ts';

export const PARTY_SLOTS = 8;
export const PARTY_HEAD_START = 20;

export interface Battle {
  party: Fighter[];
  monsters: Fighter[];
  counters: number[];
  maxLife: number[];
  armoured: [boolean, boolean];
  pieces?: Piece[];
  tiles?: Uint8Array;
}

export type Report =
  | { attacker: number; defender: number; result: Result }
  | { attacker: number; defender: number; spell: number; effect: Effect };

export type Command =
  | { kind: 'attack'; target?: number }
  | { kind: 'cast'; spell: number; target?: number; fizzle?: boolean }
  | { kind: 'wait' };

export type Commands = (slot: number) => Command | undefined;

export type Choose = (attacker: number, opponents: readonly number[]) => number | undefined;

export function placeOnBoard(partySize: number, monsterCount: number): Piece[] {
  const party = Array.from({ length: partySize }, (_, k): Piece => ({ x: 2, y: 1 + k, facing: 2 }));
  const monsters = Array.from(
    { length: monsterCount },
    (_, k): Piece => ({ x: BOARD_WIDTH - 3 - Math.floor(k / BOARD_HEIGHT), y: k % BOARD_HEIGHT, facing: 6 }),
  );
  return [...party, ...monsters];
}

export function createBattle(party: Fighter[], monsters: Fighter[], onBoard = false): Battle {
  if (party.length > PARTY_SLOTS || monsters.length > SLOTS - PARTY_SLOTS)
    throw new Error('A battle holds at most 8 characters and 24 monsters');
  return {
    party,
    monsters,
    counters: Array.from({ length: SLOTS }, (_, slot) => (slot < PARTY_SLOTS ? PARTY_HEAD_START : 0)),
    maxLife: [...party, ...monsters].map((fighter) => fighter.life),
    armoured: [false, false],
    ...(onBoard ? { pieces: placeOnBoard(party.length, monsters.length), tiles: new Uint8Array(BOARD_WIDTH * BOARD_HEIGHT) } : {}),
  };
}

function pieceOf(battle: Battle, slot: number): Piece | undefined {
  if (!battle.pieces) return undefined;
  return battle.pieces[slot < PARTY_SLOTS ? slot : battle.party.length + slot - PARTY_SLOTS];
}

function slotOf(battle: Battle, slot: number): Fighter | undefined {
  return slot < PARTY_SLOTS ? battle.party[slot] : battle.monsters[slot - PARTY_SLOTS];
}

export function opponents(battle: Battle, slot: number): number[] {
  const own = slot < PARTY_SLOTS;
  const side = own ? battle.monsters : battle.party;
  const offset = own ? PARTY_SLOTS : 0;
  return side.flatMap((fighter, k) => (fighter.dead || fighter.down ? [] : [offset + k]));
}

export function playRound(
  battle: Battle,
  random: Random,
  hesitation = 0,
  choose: Choose = (_, list) => list[0],
  log: Report[] = [],
  commands?: Commands,
): Outcome {
  const speeds = Array.from({ length: SLOTS }, (_, slot) => slotOf(battle, slot)?.speed ?? 0);
  runRound(
    battle.counters,
    speeds,
    (slot) => {
      const actor = slotOf(battle, slot);
      if (!actor || actor.dead || actor.down) return false;
      if (slot >= PARTY_SLOTS && random(7) < hesitation) return false;
      const command = slot < PARTY_SLOTS ? commands?.(slot) : undefined;
      if (command?.kind === 'wait') return false;
      if (command?.kind === 'cast') {
        const side = slot < PARTY_SLOTS ? 0 : 1;
        const target = command.target ?? opponents(battle, slot)[0];
        const victim = target === undefined ? undefined : slotOf(battle, target);
        if (command.fizzle) {
          log.push({ attacker: slot, defender: target ?? slot, spell: command.spell, effect: { kind: 'fizzle' } });
          return false;
        }
        const spent = command.spell === ARMOR && battle.armoured[side];
        const effect: Effect = spent
          ? { kind: 'nothing' }
          : castSpell(command.spell, actor, victim, side === 0 ? battle.party : battle.monsters, random);
        if (command.spell === ARMOR) battle.armoured[side] = true;
        log.push({ attacker: slot, defender: target ?? slot, spell: command.spell, effect });
        return battleOutcome(battle.party, battle.monsters) !== 'going';
      }
      const mine = pieceOf(battle, slot);
      if (mine && battle.tiles) {
        const list = opponents(battle, slot);
        const places = list.map((other) => pieceOf(battle, other)!);
        const occupied = (x: number, y: number) =>
          [...battle.party, ...battle.monsters].some(
            (fighter, k) => !fighter.dead && battle.pieces![k].x === x && battle.pieces![k].y === y,
          );
        const action = decide(mine, places, (square) =>
          canEnter(battle.tiles![square.y * BOARD_WIDTH + square.x], occupied(square.x, square.y)),
        );
        if (action.kind === 'turn') mine.facing = action.facing;
        if (action.kind === 'move') {
          mine.x = action.to.x;
          mine.y = action.to.y;
          mine.facing = action.facing;
        }
        if (action.kind !== 'attack') return false;
        const defender = list[action.target];
        const hurt = slotOf(battle, defender);
        if (!hurt) return false;
        log.push({ attacker: slot, defender, result: attack(actor, hurt, random) });
        return battleOutcome(battle.party, battle.monsters) !== 'going';
      }
      const list = opponents(battle, slot);
      const picked =
        command?.kind === 'attack' && command.target !== undefined && list.includes(command.target) ? command.target : undefined;
      const target = picked ?? choose(slot, list);
      const victim = target === undefined ? undefined : slotOf(battle, target);
      if (target === undefined || !victim) return false;
      log.push({ attacker: slot, defender: target, result: attack(actor, victim, random) });
      return battleOutcome(battle.party, battle.monsters) !== 'going';
    },
    random,
  );
  [...battle.party, ...battle.monsters].forEach((fighter, k) => endOfRound(fighter, battle.maxLife[k]));
  return battleOutcome(battle.party, battle.monsters);
}
