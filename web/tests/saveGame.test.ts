import { describe, expect, it } from 'vitest';
import { saveBlocked, saveGame, type SaveState } from '../src/ui/saveGame.ts';
import { defaultRules, load, newSession } from '../src/game/session.ts';
import type { StartParty } from '../src/game/model.ts';

const record = new Uint8Array(162);
const party = (): StartParty => {
  const header = new Uint8Array(544);
  header.fill(170, 60, 165);
  return { header, characters: [{ name: 'X', record: record.slice() }] };
};

const freshSession = () => newSession(party());

describe('saveBlocked', () => {
  const exploring = { loading: false, board: false };

  it('never blocks outside a dungeon', () => {
    expect(saveBlocked({ exploring: undefined, tactical: true, fight: true })).toBe(false);
  });

  it('blocks while a dungeon is loading, on the board, in a tactical battle or in a fight', () => {
    expect(saveBlocked({ exploring: { ...exploring, loading: true }, tactical: false, fight: false })).toBe(true);
    expect(saveBlocked({ exploring: { ...exploring, board: true }, tactical: false, fight: false })).toBe(true);
    expect(saveBlocked({ exploring, tactical: true, fight: false })).toBe(true);
    expect(saveBlocked({ exploring, tactical: false, fight: true })).toBe(true);
  });

  it('lets a quiet dungeon be saved', () => {
    expect(saveBlocked({ exploring, tactical: false, fight: false })).toBe(false);
  });
});

describe('saveGame', () => {
  const stored: string[] = [];
  const kept: number[] = [];
  const state = (over: Partial<SaveState>): SaveState => ({
    session: undefined,
    recordSize: record.length,
    rules: defaultRules(),
    exploring: undefined,
    keepDungeon: (dungeon) => kept.push(dungeon),
    store: (text) => stored.push(text),
    ...over,
  });

  it('refuses without a game', () => {
    stored.length = 0;
    expect(saveGame(state({}))).toBe('There is no game to save.');
    expect(stored).toEqual([]);
  });

  it('stores a save that loads again and clears inside outside a dungeon', () => {
    stored.length = 0;
    const session = freshSession();
    session.inside = 3;
    expect(saveGame(state({ session }))).toBe('Game saved.');
    expect(stored).toHaveLength(1);
    expect(load(stored[0] ?? '', record.length).inside).toBeUndefined();
  });

  it('keeps the dungeon and records where the party stands', () => {
    stored.length = 0;
    kept.length = 0;
    const session = freshSession();
    expect(saveGame(state({ session, exploring: 5 }))).toBe('Game saved.');
    expect(kept).toEqual([5]);
    expect(load(stored[0] ?? '', record.length).inside).toBe(5);
  });

  it('restores inside and reports failure when the store throws', () => {
    const session = freshSession();
    session.inside = 2;
    const message = saveGame(
      state({
        session,
        exploring: 7,
        store: () => {
          throw new Error('full');
        },
      }),
    );
    expect(message).toBe('The game could not be saved.');
    expect(session.inside).toBe(2);
  });

  it('copies the given rules into the session', () => {
    const session = freshSession();
    const rules = { ...defaultRules(), robbed: false };
    saveGame(state({ session, rules }));
    expect(session.rules.robbed).toBe(false);
  });
});
