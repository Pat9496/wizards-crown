import { load, save, type Rules, type Session } from '../game/session.ts';

export interface SaveState {
  session: Session | undefined;
  recordSize: number | undefined;
  rules: Rules;
  exploring: number | undefined;
  keepDungeon: (dungeon: number) => void;
  store: (text: string) => void;
}

export interface BusyState {
  exploring: { loading: boolean; board: boolean } | undefined;
  tactical: boolean;
  fight: boolean;
}

export function saveBlocked(state: BusyState): boolean {
  return state.exploring !== undefined && (state.exploring.loading || state.tactical || state.exploring.board || state.fight);
}

export function saveGame(state: SaveState): string {
  const { session } = state;
  if (!session) return 'There is no game to save.';
  const before = session.inside;
  if (state.exploring !== undefined) {
    state.keepDungeon(state.exploring);
    session.inside = state.exploring;
  } else session.inside = undefined;
  session.rules = state.rules;
  try {
    const text = save(session);
    if (state.recordSize) load(text, state.recordSize);
    state.store(text);
  } catch {
    session.inside = before;
    return 'The game could not be saved.';
  }
  return 'Game saved.';
}
