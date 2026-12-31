import type { Version } from '../data/images.ts';
import type { Position } from '../game/world.ts';

export type Kind = 'outdoor' | 'dungeon';

export interface WalkState {
  kind: Kind;
  source: Version | 'default';
  walker: Position | undefined;
  outside: Position | undefined;
  previous: Position | undefined;
  counters: Uint8Array;
}

export function createWalkState(): WalkState {
  return { kind: 'outdoor', source: 'default', walker: undefined, outside: undefined, previous: undefined, counters: new Uint8Array(0) };
}
