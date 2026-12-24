import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop, type LoopSnapshot } from '../src/game/dungeonLoop.ts';

const images = findImages();
const dos = images.dos;
const KEY_A = 0x61;
const KEY_B = 0x62;
const KEY_E = 0x65;
const KEY_M = 0x6d;
const KEY_N = 0x6e;
const KEY_ESCAPE = 0x1b;
const KEY_HELP = 0x3f;
const KEY_LEFT_TURN = 0x3c;
const KEY_RIGHT_TURN = 0x3e;
const IDLE_KEYS = [0x66, 0x6f, 0x73, 0x74, 0x31, 0x33, 0x34, 0x35, 0x39, 0x62, 0x64, 0x78];

function build(letter = 'A'): DungeonLoop {
  const files = dos!;
  const data = loadGameData(images);
  const start = data.startParty.dos!;
  const index = letter.charCodeAt(0) - 65;
  const lower = letter.toLowerCase();
  return new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: start.characters.map((c) => c.record),
    header: start.header,
    random: () => 0,
    files,
    entry: data.dungeonEntries.dos![letter][0],
  });
}

function texts(snapshot: LoopSnapshot): string[] {
  return snapshot.events.flatMap((event) => (event.kind === 'text' ? [event.text] : []));
}

function press(loop: DungeonLoop, ...keys: number[]): LoopSnapshot {
  for (const key of keys) loop.press(key);
  return loop.snapshot();
}

function ready(): { loop: DungeonLoop; at: LoopSnapshot } {
  const loop = build();
  loop.start();
  loop.snapshot();
  return { loop, at: press(loop, KEY_A) };
}

describe.skipIf(!dos)('the original dungeon command loop run in the interpreter', () => {
  it('lists the party and waits for the choice of the active character', () => {
    const loop = build();
    loop.start();
    const first = loop.snapshot();
    expect(loop.finished).toBe(false);
    expect(loop.waiting).toBe(true);
    expect(texts(first)).toContain('Current party members :');
    expect(texts(first).some((text) => text.startsWith('Who will be active'))).toBe(true);
    expect([first.column, first.row, first.facing, first.selector]).toEqual([2, 14, 2, 1]);
  });

  it('draws the view and waits for an order once the active character is chosen', () => {
    const { loop, at } = ready();
    expect(loop.finished).toBe(false);
    expect(loop.waiting).toBe(true);
    expect(texts(at)).toContain('Visibility:');
    expect(texts(at)).toContain('Type order (<,>,');
    expect(at.drawn).toBeGreaterThan(1000);
    expect([at.column, at.row, at.facing, at.leader]).toEqual([2, 14, 2, 0]);
  });

  it('turns a quarter turn with < and > without moving', () => {
    const { loop } = ready();
    expect(press(loop, KEY_RIGHT_TURN)).toMatchObject({ column: 2, row: 14, facing: 4 });
    expect(press(loop, KEY_RIGHT_TURN)).toMatchObject({ facing: 6 });
    expect(press(loop, KEY_RIGHT_TURN)).toMatchObject({ facing: 0 });
    expect(press(loop, KEY_LEFT_TURN)).toMatchObject({ facing: 6 });
    expect(press(loop, KEY_LEFT_TURN, KEY_LEFT_TURN)).toMatchObject({ column: 2, row: 14, facing: 2 });
  });

  it('moves one square in the direction of a digit and faces that way', () => {
    expect(press(ready().loop, 0x38)).toMatchObject({ column: 2, row: 13, facing: 0 });
    expect(press(ready().loop, 0x32)).toMatchObject({ column: 2, row: 15, facing: 4 });
    const { loop } = ready();
    const stepped = press(loop, 0x36);
    expect(stepped).toMatchObject({ column: 3, row: 14, facing: 2 });
    expect(stepped.events.some((event) => event.kind === 'message' && event.index === 18)).toBe(true);
    expect(texts(stepped)).toContain('Type order (<,>,');
  });

  it('ignores the keys that are no order here and keeps waiting', () => {
    for (const key of IDLE_KEYS) {
      const { loop } = ready();
      const after = press(loop, key);
      expect([after.column, after.row, after.facing, after.leader]).toEqual([2, 14, 2, 0]);
      expect(after.events.filter((event) => event.kind !== 'interrupt')).toEqual([]);
      expect(loop.finished).toBe(false);
      expect(loop.waiting).toBe(true);
    }
  });

  it('examines the square in front of the party with E', () => {
    const { loop } = ready();
    expect(texts(press(loop, KEY_E))).toContain('Nothing is found.');
  });

  it('makes the next character active with N', () => {
    const { loop } = ready();
    const next = press(loop, KEY_N);
    expect(next.leader).toBe(1);
    expect(texts(next)).toContain('SIR COL OF WESTMARCH');
  });

  it('makes camp with M, which reports a camp event and asks again who is active', () => {
    const { loop } = ready();
    const camped = press(loop, KEY_M);
    expect(camped.events.some((event) => event.kind === 'camp')).toBe(true);
    expect(texts(camped).some((text) => text.startsWith('Who will be active'))).toBe(true);
  });

  it('shows the help pages with ? and returns to the prompt with Escape', () => {
    const { loop } = ready();
    const help = press(loop, KEY_HELP);
    expect(texts(help).some((text) => text.includes('change facing'))).toBe(true);
    expect(texts(press(loop, KEY_ESCAPE))).toContain('Type order (<,>,');
  });

  it('asks how a character should follow after A and a chosen character', () => {
    const { loop } = ready();
    const alter = press(loop, KEY_A);
    expect(texts(alter).some((text) => text.startsWith('Alter who'))).toBe(true);
    expect(texts(press(loop, KEY_B)).some((text) => text.includes('Following?'))).toBe(true);
  });

  it('never meets an unsupported interrupt or DOS service for any printable key', () => {
    const failed: string[] = [];
    for (let key = 0x20; key < 0x7f; key++) {
      try {
        const { loop } = ready();
        press(loop, key);
        if (loop.finished) failed.push(`${key}: finished`);
      } catch (error) {
        failed.push(`${key}: ${String(error)}`);
      }
    }
    expect(failed).toEqual([]);
  }, 120000);
});
