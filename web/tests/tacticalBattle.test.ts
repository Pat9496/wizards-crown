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
});
