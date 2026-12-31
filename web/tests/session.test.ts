import { describe, expect, it } from 'vitest';
import { fighter } from '../src/game/fight.ts';
import type { StartParty } from '../src/game/model.ts';
import { keepChange } from '../src/game/dungeonChanges.ts';
import {
  BOARD_DEFAULT,
  QUICK_DEFAULT,
  ROUTINES_DEFAULT,
  applyBattle,
  load,
  characters,
  newSession,
  partyLost,
  save,
} from '../src/game/session.ts';

function start(): StartParty {
  const header = new Uint8Array(544);
  header[4] = 9;
  header.fill(170, 60, 165);
  const make = (flag: number, life: number) => {
    const record = new Uint8Array(162);
    record[31] = flag;
    record[25] = life;
    return { name: 'X', record };
  };
  return { header, characters: [make(2, 50), make(0, 0), make(1, 40)] };
}

describe('a game session', () => {
  it('starts in the city with the header counters and hour and copies the records', () => {
    const party = start();
    const session = newSession(party);
    expect(session.position).toEqual({ map: 0, x: 15, y: 28 });
    expect(session.counters).toHaveLength(105);
    expect(session.counters[0]).toBe(170);
    expect(session.clock.day).toBe(9);
    session.records[0][25] = 1;
    expect(party.characters[0].record[25]).toBe(50);
  });
  it('turns the in-use mark 2 of the start file into 1, the value the shops and fights test for', () => {
    const session = newSession(start());
    expect(session.records.map((r) => r[31])).toEqual([1, 0, 1]);
  });
  it('counts characters with a non-zero in-use byte as characters', () => {
    expect(characters(newSession(start()))).toEqual([0, 2]);
  });
  it('writes life and injuries back from the fighters, character by character', () => {
    const session = newSession(start());
    applyBattle(session, [fighter({ life: 12, serious: 3, light: 4 }), fighter({ life: 0 })]);
    expect([session.records[0][25], session.records[0][29], session.records[0][30]]).toEqual([12, 3, 4]);
    expect(session.records[2][25]).toBe(0);
  });
  it('is lost when no character has any life left', () => {
    const session = newSession(start());
    expect(partyLost(session)).toBe(false);
    session.records[0][25] = 0;
    session.records[2][25] = 0;
    expect(partyLost(session)).toBe(true);
  });
  it('saves and loads without changing anything', () => {
    const session = newSession(start());
    session.position = { map: 2, x: 7, y: 9 };
    const again = load(save(session), 162);
    expect(again).toEqual(session);
  });
  it('keeps the poison of each character through a battle and through a save', () => {
    const session = newSession(start());
    const poisoned = fighter({ life: 30 });
    poisoned.poison = { rounds: 4, light: 8, life: 2, skill: 12 };
    applyBattle(session, [fighter({ life: 12 }), poisoned]);
    expect(session.poison[2]).toEqual({ rounds: 4, light: 8, life: 2, skill: 12 });
    expect(load(save(session), 162).poison).toEqual(session.poison);
  });
  it('loads a save made before poison was kept', () => {
    const session = newSession(start());
    const old = JSON.parse(save(session)) as Record<string, unknown>;
    delete old.poison;
    expect(load(JSON.stringify(old), 162).poison).toEqual(session.poison);
  });
  it('keeps the story bytes of the header through a save', () => {
    const header = new Uint8Array(544);
    header[320] = 7;
    const session = newSession({ header, characters: start().characters });
    expect(session.story[4]).toBe(7);
    expect(load(save(session), 162).story[4]).toBe(7);
  });
  it('keeps the changed dungeons through a save and loads a save made before they were kept', () => {
    const session = newSession(start());
    expect(session.dungeons).toEqual({});
    session.dungeons = keepChange(session.dungeons, 4, Uint8Array.of(1, 2, 3), Uint8Array.of(9, 8));
    const again = load(save(session), 162);
    expect(again.dungeons).toEqual(session.dungeons);
    expect([...again.dungeons.E.map]).toEqual([1, 2, 3]);
    const old = JSON.parse(save(session)) as Record<string, unknown>;
    delete old.dungeons;
    expect(load(JSON.stringify(old), 162).dungeons).toEqual({});
  });
  it('keeps the dungeon the party stands in through a save and loads a save made without one', () => {
    const session = newSession(start());
    expect(load(save(session), 162).inside).toBeUndefined();
    session.inside = 6;
    expect(load(save(session), 162).inside).toBe(6);
    session.inside = 0;
    expect(load(save(session), 162).inside).toBe(0);
    session.inside = undefined;
    expect('inside' in JSON.parse(save(session))).toBe(false);
  });
  it('refuses a damaged dungeon number in a save', () => {
    const saved = JSON.parse(save(newSession(start()))) as Record<string, unknown>;
    for (const inside of [12, -1, 1.5, '3', null]) expect(() => load(JSON.stringify({ ...saved, inside }), 162)).toThrow();
  });
  it('refuses damaged dungeon data in a save', () => {
    const session = newSession(start());
    const saved = JSON.parse(save(session)) as Record<string, unknown>;
    expect(() => load(JSON.stringify({ ...saved, dungeons: { M: { map: '00', settings: '00' } } }), 162)).toThrow();
    expect(() => load(JSON.stringify({ ...saved, dungeons: { A: { map: 'zz', settings: '00' } } }), 162)).toThrow();
    expect(() => load(JSON.stringify({ ...saved, dungeons: [] }), 162)).toThrow();
  });
  it('keeps both rules choices through a save and loads a save made before they were kept', () => {
    const session = newSession(start());
    expect(session.rules).toEqual({
      creatures: 'default',
      battle: 'dos',
      robbed: true,
      inline: true,
      routines: ROUTINES_DEFAULT,
      quick: QUICK_DEFAULT,
      board: BOARD_DEFAULT,
    });
    session.rules = {
      creatures: 'atari-st',
      battle: 'c64',
      robbed: false,
      inline: false,
      routines: !ROUTINES_DEFAULT,
      quick: !QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    };
    expect(load(save(session), 162).rules).toEqual({
      creatures: 'atari-st',
      battle: 'c64',
      robbed: false,
      inline: false,
      routines: !ROUTINES_DEFAULT,
      quick: !QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    });
    const old = JSON.parse(save(session)) as Record<string, unknown>;
    delete old.rules;
    expect(load(JSON.stringify(old), 162).rules).toEqual({
      creatures: 'default',
      battle: 'dos',
      robbed: true,
      inline: true,
      routines: ROUTINES_DEFAULT,
      quick: QUICK_DEFAULT,
      board: BOARD_DEFAULT,
    });
    const before = JSON.parse(save(session)) as { rules: Record<string, unknown> };
    delete before.rules.robbed;
    expect(load(JSON.stringify(before), 162).rules).toEqual({
      creatures: 'atari-st',
      battle: 'c64',
      robbed: true,
      inline: false,
      routines: !ROUTINES_DEFAULT,
      quick: !QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    });
    const withoutInline = JSON.parse(save(session)) as { rules: Record<string, unknown> };
    delete withoutInline.rules.inline;
    expect(load(JSON.stringify(withoutInline), 162).rules).toEqual({
      creatures: 'atari-st',
      battle: 'c64',
      robbed: false,
      inline: true,
      routines: !ROUTINES_DEFAULT,
      quick: !QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    });
    const withoutRoutines = JSON.parse(save(session)) as { rules: Record<string, unknown> };
    delete withoutRoutines.rules.routines;
    expect(load(JSON.stringify(withoutRoutines), 162).rules).toEqual({
      creatures: 'atari-st',
      battle: 'c64',
      robbed: false,
      inline: false,
      routines: ROUTINES_DEFAULT,
      quick: !QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    });
    const withoutQuick = JSON.parse(save(session)) as { rules: Record<string, unknown> };
    delete withoutQuick.rules.quick;
    expect(load(JSON.stringify(withoutQuick), 162).rules).toEqual({
      creatures: 'atari-st',
      battle: 'c64',
      robbed: false,
      inline: false,
      routines: !ROUTINES_DEFAULT,
      quick: QUICK_DEFAULT,
      board: !BOARD_DEFAULT,
    });
  });
  it('keeps the board fight choice, defaults it to off and loads a save made before it was kept', () => {
    expect(BOARD_DEFAULT).toBe(false);
    const session = newSession(start());
    session.rules = { ...session.rules, board: true };
    expect(load(save(session), 162).rules.board).toBe(true);
    const withoutBoard = JSON.parse(save(session)) as { rules: Record<string, unknown> };
    delete withoutBoard.rules.board;
    expect(load(JSON.stringify(withoutBoard), 162).rules.board).toBe(BOARD_DEFAULT);
  });
  it('refuses damaged rules in a save', () => {
    const saved = JSON.parse(save(newSession(start()))) as Record<string, unknown>;
    for (const rules of [
      [],
      null,
      'dos',
      { creatures: 'amiga', battle: 'dos' },
      { creatures: 'dos', battle: 'default' },
      { creatures: 'dos' },
      { battle: 'dos' },
      { creatures: 'dos', battle: 'dos', robbed: 'yes' },
      { creatures: 'dos', battle: 'dos', robbed: 1 },
      { creatures: 'dos', battle: 'dos', robbed: null },
      { creatures: 'dos', battle: 'dos', inline: 'yes' },
      { creatures: 'dos', battle: 'dos', inline: 0 },
      { creatures: 'dos', battle: 'dos', inline: null },
      { creatures: 'dos', battle: 'dos', routines: 'yes' },
      { creatures: 'dos', battle: 'dos', routines: 0 },
      { creatures: 'dos', battle: 'dos', routines: null },
      { creatures: 'dos', battle: 'dos', quick: 'yes' },
      { creatures: 'dos', battle: 'dos', quick: 0 },
      { creatures: 'dos', battle: 'dos', quick: null },
      { creatures: 'dos', battle: 'dos', board: 'yes' },
      { creatures: 'dos', battle: 'dos', board: 0 },
      { creatures: 'dos', battle: 'dos', board: null },
    ])
      expect(() => load(JSON.stringify({ ...saved, rules }), 162)).toThrow();
  });
  it('refuses damaged saves', () => {
    expect(() => load('not json', 162)).toThrow();
    expect(() => load('{}', 162)).toThrow();
    const session = newSession(start());
    const damaged = JSON.parse(save(session)) as { records: string[] };
    damaged.records[0] = damaged.records[0].slice(2);
    expect(() => load(JSON.stringify(damaged), 162)).toThrow();
    expect(() => load(JSON.stringify({ ...JSON.parse(save(session)), position: { map: 'a', x: 1, y: 1 } }), 162)).toThrow();
  });
});
