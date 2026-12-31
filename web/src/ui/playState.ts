import type { DungeonLoop } from '../game/dungeonLoop.ts';
import type { BattlePositions, DungeonMachine } from '../game/dungeonMachine.ts';
import type { Session } from '../game/session.ts';
import type { TacticalBattle } from '../game/tacticalBattle.ts';
import type { Fight } from '../game/fightGroup.ts';
import type { Held } from './dungeonExplore.ts';

export interface Delve {
  x: number;
  y: number;
  raw: Uint8Array;
  settings: Uint8Array;
  machine: DungeonMachine;
  loop?: DungeonLoop;
  log: string[];
  held: Held;
  board: boolean;
  robbed: boolean;
}

export interface PendingBattle {
  monsters: number[];
  sizes: number[];
  positions: BattlePositions;
}

export interface ActiveFight {
  fight: Fight;
  live: number[];
}

export interface PlayState {
  session: Session | undefined;
  delve: Delve | undefined;
  index: number;
  tactical: TacticalBattle | undefined;
  pendingBattle: PendingBattle | undefined;
  activeFight: ActiveFight | undefined;
}

export function createPlayState(): PlayState {
  return { session: undefined, delve: undefined, index: 0, tactical: undefined, pendingBattle: undefined, activeFight: undefined };
}
