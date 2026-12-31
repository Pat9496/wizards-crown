import type { Version } from '../data/images.ts';
import type { LiveBoard } from '../game/dungeon/liveBoard.ts';
import type { LiveFights } from '../game/dungeon/liveFights.ts';
import type { LiveRoutines } from '../game/dungeon/routines/live.ts';
import type { FighterItem } from '../game/fighters.ts';
import type { Shadow } from './dungeonShadow.ts';
import { BOARD_DEFAULT, QUICK_DEFAULT, ROUTINES_DEFAULT, type CreatureRules, type Rules } from '../game/session.ts';

export interface RulesState {
  inline: boolean;
  routines: boolean;
  quick: boolean;
  board: boolean;
  creatures: CreatureRules;
  battle: Version;
  itemTable: FighterItem[];
  live: LiveRoutines | undefined;
  fights: LiveFights | undefined;
  boardFights: LiveBoard | undefined;
  shadow: Shadow | undefined;
  attachBoard: (() => void) | undefined;
}

export function createRulesState(battle: Version): RulesState {
  return {
    inline: true,
    routines: ROUTINES_DEFAULT,
    quick: QUICK_DEFAULT,
    board: BOARD_DEFAULT,
    creatures: 'default',
    battle,
    itemTable: [],
    live: undefined,
    fights: undefined,
    boardFights: undefined,
    shadow: undefined,
    attachBoard: undefined,
  };
}

export function snapshotRules(state: RulesState, robbed: boolean): Rules {
  return {
    creatures: state.creatures,
    battle: state.battle,
    robbed,
    inline: state.inline,
    routines: state.routines,
    quick: state.quick,
    board: state.board,
  };
}

export function applyLoadedRules(state: RulesState, loaded: Rules, versions: readonly Version[], available: readonly Version[]): void {
  state.creatures = loaded.creatures === 'default' || versions.includes(loaded.creatures) ? loaded.creatures : 'default';
  if (available.includes(loaded.battle)) state.battle = loaded.battle;
  state.inline = loaded.inline;
  state.routines = loaded.routines;
  state.quick = loaded.quick;
  state.board = loaded.board;
}
