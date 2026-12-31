import { describe, expect, it } from 'vitest';
import { applyLoadedRules, createRulesState, snapshotRules } from '../src/ui/rulesState.ts';
import { BOARD_DEFAULT, QUICK_DEFAULT, ROUTINES_DEFAULT, defaultRules, type Rules } from '../src/game/session.ts';
import type { Version } from '../src/data/images.ts';

const all: Version[] = ['dos', 'atari-st', 'c64'];

const loaded = (over: Partial<Rules>): Rules => ({
  creatures: 'c64',
  battle: 'atari-st',
  robbed: false,
  inline: false,
  routines: false,
  quick: false,
  board: true,
  ...over,
});

describe('createRulesState', () => {
  it('starts with the defaults, the given battle rules and no live objects', () => {
    const state = createRulesState('atari-st');
    expect(state).toEqual({
      inline: true,
      routines: ROUTINES_DEFAULT,
      quick: QUICK_DEFAULT,
      board: BOARD_DEFAULT,
      creatures: 'default',
      battle: 'atari-st',
      itemTable: [],
      live: undefined,
      fights: undefined,
      boardFights: undefined,
      shadow: undefined,
      attachBoard: undefined,
    });
  });

  it('gives each state its own item table', () => {
    const a = createRulesState('dos');
    const b = createRulesState('dos');
    a.itemTable.push({ category: 1, damage: 0, kind: 0, protection: [0, 0, 0, 0, 0] });
    expect(b.itemTable).toEqual([]);
  });
});

describe('snapshotRules', () => {
  it('matches the default rules for a fresh state', () => {
    expect(snapshotRules(createRulesState('dos'), true)).toEqual(defaultRules());
  });

  it('takes every field from the state and the robbed flag from the argument', () => {
    const state = createRulesState('dos');
    state.creatures = 'c64';
    state.battle = 'atari-st';
    state.inline = false;
    state.routines = false;
    state.quick = false;
    state.board = true;
    expect(snapshotRules(state, false)).toEqual(loaded({}));
    expect(snapshotRules(state, true).robbed).toBe(true);
  });
});

describe('applyLoadedRules', () => {
  it('copies every loaded setting that is allowed', () => {
    const state = createRulesState('dos');
    applyLoadedRules(state, loaded({}), all, all);
    expect(snapshotRules(state, false)).toEqual(loaded({}));
  });

  it('falls back to the default creatures for a version that is not included', () => {
    const state = createRulesState('dos');
    applyLoadedRules(state, loaded({ creatures: 'c64' }), ['dos'], ['dos']);
    expect(state.creatures).toBe('default');
  });

  it('keeps the default creatures when the loaded ones are default', () => {
    const state = createRulesState('dos');
    state.creatures = 'c64';
    applyLoadedRules(state, loaded({ creatures: 'default' }), [], all);
    expect(state.creatures).toBe('default');
  });

  it('keeps the current battle rules when the loaded ones are not available', () => {
    const state = createRulesState('dos');
    applyLoadedRules(state, loaded({ battle: 'c64' }), all, ['dos']);
    expect(state.battle).toBe('dos');
  });

  it('leaves the item table and the live objects alone', () => {
    const state = createRulesState('dos');
    const table = [{ category: 2, damage: 0, kind: 0, protection: [0, 0, 0, 0, 0] as [number, number, number, number, number] }];
    state.itemTable = table;
    applyLoadedRules(state, loaded({}), all, all);
    expect(state.itemTable).toBe(table);
    expect(state.live).toBeUndefined();
  });
});
