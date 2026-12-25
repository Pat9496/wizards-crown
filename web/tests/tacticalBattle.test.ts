import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { TacticalBattle, SCREEN_HEIGHT, SCREEN_WIDTH } from '../src/game/tacticalBattle.ts';

const images = findImages();
const dos = images.dos;
const BLOCKING = new Set([1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61, 62]);

function openSpot(map: Uint8Array): { x: number; y: number } {
  for (let y = 2; y < 26; y++)
    for (let x = 2; x < 20; x++) {
      let open = true;
      for (let dy = 0; dy < 3; dy++) for (let dx = 0; dx < 8; dx++) if (BLOCKING.has(map[(y + dy) * 30 + x + dx] & 0x3f)) open = false;
      if (open) return { x, y };
    }
  throw new Error('no open ground');
}

function build(): TacticalBattle {
  const files = dos!;
  const data = loadGameData(images);
  const map = files.read('dmapa.src');
  const spot = openSpot(map);
  const records = data.startParty.dos!.characters.map((c, i) => {
    const record = c.record.slice();
    record[79] = spot.x + (i % 2);
    record[80] = spot.y + ((i >> 1) % 3);
    record[81] = 2;
    return record;
  });
  return new TacticalBattle({
    exe: files.read('wc.exe'),
    letter: 0,
    map,
    extras: files.read('hardataa.src'),
    settings: files.read('ddata.src'),
    records,
    header: data.startParty.dos!.header,
    random: (most) => Math.floor(Math.random() * (most + 1)),
    files,
    group: { monsters: [12], sizes: [3] },
    positions: {
      x: Array.from({ length: 24 }, (_, i) => spot.x + 6 + (i % 2)),
      y: Array.from({ length: 24 }, (_, i) => spot.y + ((i >> 1) % 3)),
    },
    terrain: files.read('batterr.dst'),
    column: spot.x,
    row: spot.y,
  });
}

describe.skipIf(!dos)('the original tactical battle run in the interpreter', () => {
  it('waits for the answer about quick combat and draws nothing before it is given', () => {
    const battle = build();
    battle.start();
    expect(battle.finished).toBe(false);
  });
  it('plays a quick combat to its end when it is asked for', () => {
    const battle = build();
    battle.start();
    battle.press(0x79);
    for (let k = 0; k < 40 && battle.phase !== 'camp'; k++) battle.press(0x0d);
    expect(battle.phase).toBe('camp');
    battle.press(0x78);
    for (let k = 0; k < 4 && !battle.finished; k++) battle.press(0x79);
    expect(battle.finished).toBe(true);
    const result = battle.result();
    expect(result.records).toHaveLength(8);
    expect(result.monsters.length).toBeGreaterThan(0);
    expect(result.monsters.every((fighter) => fighter.state === 0x80 || fighter.state === 0xff || fighter.state === 1)).toBe(true);
  });
  it('plays the battle on the board and draws it, waiting for each command', () => {
    const battle = build();
    battle.start();
    battle.press(0x6e);
    expect(battle.finished).toBe(false);
    const screen = battle.screen();
    expect(screen).toHaveLength(SCREEN_WIDTH * SCREEN_HEIGHT * 4);
    expect(screen.some((value, k) => k % 4 === 0 && value > 0)).toBe(true);
    for (let k = 0; k < 30 && !battle.finished; k++) battle.press(0x71);
    expect(battle.machine.cpu.waiting || battle.finished).toBe(true);
  });
  it('fights outdoors on the map the party stands on, and lets the player place the party', () => {
    const files = dos!;
    const data = loadGameData(images);
    const battle = new TacticalBattle({
      exe: files.read('wc.exe'),
      letter: 0,
      map: files.read('dmapa.src'),
      extras: files.read('hardataa.src'),
      settings: files.read('ddata.src'),
      records: data.startParty.dos!.characters.map((c) => c.record.slice()),
      header: data.startParty.dos!.header,
      random: (most) => Math.floor(Math.random() * (most + 1)),
      files,
      group: { monsters: [], sizes: [] },
      positions: { x: [], y: [] },
      terrain: files.read('batterr.dst'),
      column: 15,
      row: 28,
      outdoor: { map: 0, group: 0x2d },
    });
    battle.start();
    battle.press(0x6e);
    expect(battle.finished).toBe(false);
    expect(battle.screen().some((value, k) => k % 4 === 0 && value > 0)).toBe(true);
  });
  it('leaves the placement phase with x and y and goes on to the fight', () => {
    const files = dos!;
    const data = loadGameData(images);
    const battle = new TacticalBattle({
      exe: files.read('wc.exe'),
      letter: 0,
      map: files.read('dmapa.src'),
      extras: files.read('hardataa.src'),
      settings: files.read('ddata.src'),
      records: data.startParty.dos!.characters.map((c) => c.record.slice()),
      header: data.startParty.dos!.header,
      random: (most) => Math.floor(Math.random() * (most + 1)),
      files,
      group: { monsters: [], sizes: [] },
      positions: { x: [], y: [] },
      terrain: files.read('batterr.dst'),
      column: 15,
      row: 28,
      outdoor: { map: 0, group: 0x2d },
    });
    battle.start();
    battle.press(0x6e);
    expect(battle.phase).toBe('setup');
    battle.press(0x78);
    expect(battle.phase).toBe('setup');
    battle.press(0x79);
    expect(battle.phase).toBe('fight');
  });
  describe('after a lost dungeon fight', () => {
    const COINS = 0x25;
    const ITEMS_AT = 82;
    const ITEM_SLOTS = 10;
    const ITEM_SIZE = 8;

    function seeded(): (most: number) => number {
      let state = 12345;
      return (most) => {
        state = (state * 1103515245 + 12345) & 0x7fffffff;
        return Math.floor(state / 65536) % (most + 1);
      };
    }

    function carried(record: Uint8Array): number {
      let count = 0;
      for (let k = 0; k < ITEM_SLOTS; k++) if ((record[ITEMS_AT + k * ITEM_SIZE] & 0x80) === 0) count++;
      return count;
    }

    function lose(defeat: number | undefined): { before: Uint8Array[]; after: Uint8Array[]; robbed: boolean; finished: boolean } {
      const files = dos!;
      const data = loadGameData(images);
      const before = data.startParty.dos!.characters.map((c, i) => {
        const record = c.record.slice();
        record[24] = 1;
        record[25] = 1;
        record[COINS] = 7;
        record[COINS + 1] = 9;
        record[79] = 11 + (i % 2);
        record[80] = 4 + ((i >> 1) % 3);
        record[81] = 2;
        return record;
      });
      const battle = new TacticalBattle({
        exe: files.read('wc.exe'),
        letter: 0,
        map: files.read('dmapa.src'),
        extras: files.read('hardataa.src'),
        settings: files.read('ddata.src'),
        records: before.map((record) => record.slice()),
        header: data.startParty.dos!.header,
        random: seeded(),
        files,
        group: { monsters: [12], sizes: [8] },
        positions: {
          x: Array.from({ length: 24 }, (_, i) => 18 + (i % 2)),
          y: Array.from({ length: 24 }, (_, i) => 3 + ((i >> 1) % 3)),
        },
        terrain: files.read('batterr.dst'),
        column: 11,
        row: 4,
        ...(defeat === undefined ? {} : { defeat }),
      });
      battle.start();
      battle.press(0x79);
      for (let k = 0; k < 40 && battle.phase !== 'camp' && !battle.finished; k++) battle.press(0x0d);
      for (let k = 0; k < 6 && !battle.finished; k++) {
        battle.press(0x78);
        battle.press(0x79);
      }
      return { before, after: battle.result().records, robbed: battle.robbed, finished: battle.finished };
    }

    it('robs the party of its coins and most of its items when the loss flag is 1', () => {
      const { before, after, robbed, finished } = lose(1);
      expect(finished).toBe(true);
      expect(robbed).toBe(true);
      expect(after.map((record) => record[COINS])).toEqual(Array(8).fill(0));
      expect(after.map((record) => record[COINS + 1])).toEqual(Array(8).fill(0));
      const had = before.reduce((sum, record) => sum + carried(record), 0);
      const kept = after.reduce((sum, record) => sum + carried(record), 0);
      expect(had).toBeGreaterThan(0);
      expect(kept).toBeLessThan(had);
    });

    it('lets the party wake up with its goods when the loss flag is 0', () => {
      const robbedParty = lose(1);
      const { after, robbed, finished } = lose(0);
      expect(finished).toBe(true);
      expect(robbed).toBe(false);
      expect(after.map((record) => record[COINS])).toEqual(Array(8).fill(7));
      const kept = after.reduce((sum, record) => sum + carried(record), 0);
      expect(kept).toBeGreaterThan(robbedParty.after.reduce((sum, record) => sum + carried(record), 0));
      expect(kept).toBe(lose(undefined).after.reduce((sum, record) => sum + carried(record), 0));
    });

    it('does not rob the party when no loss flag is given', () => {
      const { after, robbed } = lose(undefined);
      expect(robbed).toBe(false);
      expect(after.map((record) => record[COINS])).toEqual(Array(8).fill(7));
    });
  });
});
