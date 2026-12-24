import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop, type LoopSnapshot } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import type { DungeonEntry } from '../src/game/model.ts';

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

const data = dos ? loadGameData(images) : undefined;

function build(letter = 'A', entry?: DungeonEntry): DungeonLoop {
  const files = dos!;
  const start = data!.startParty.dos!;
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
    entry: entry ?? data!.dungeonEntries.dos![letter][0],
  });
}

function standing(letter: string, column: number, row: number, facing: number): DungeonLoop {
  const base = data!.dungeonEntries.dos![letter][0];
  return build(letter, {
    columns: base.columns.map(() => column),
    rows: base.rows.map(() => row),
    facing: base.facing.map(() => facing),
  });
}

function at(letter: string, column: number, row: number, facing: number, active = 'a'): { loop: DungeonLoop; at: LoopSnapshot } {
  const loop = standing(letter, column, row, facing);
  loop.start();
  loop.snapshot();
  return { loop, at: press(loop, active.charCodeAt(0)) };
}

function clean(snapshot: LoopSnapshot): string[] {
  return texts(snapshot)
    .map((text) =>
      [...text]
        .filter((c) => c.charCodeAt(0) > 2)
        .join('')
        .trim(),
    )
    .filter((text) => text !== '');
}

function kinds(snapshot: LoopSnapshot): Event['kind'][] {
  return snapshot.events.filter((event) => event.kind !== 'interrupt' && event.kind !== 'text').map((event) => event.kind);
}

function same(a: Uint8Array, b: Uint8Array): number {
  return a.reduce((count, value, k) => count + (value === b[k] ? 1 : 0), 0);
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

  it('starts at every entrance of the twelve dungeons and waits for an order', () => {
    const failed: string[] = [];
    for (const [letter, entries] of Object.entries(data!.dungeonEntries.dos!)) {
      entries.forEach((entry, k) => {
        const loop = build(letter, entry);
        loop.start();
        loop.snapshot();
        const snapshot = press(loop, KEY_A);
        const expected = [entry.columns[0], entry.rows[0], entry.facing[0], letter.charCodeAt(0) - 65];
        const found = [snapshot.column, snapshot.row, snapshot.facing, snapshot.dungeon];
        if (loop.finished || !loop.waiting || !texts(snapshot).includes('Type order (<,>,') || found.join() !== expected.join())
          failed.push(`${letter}${k}: ${found.join()} instead of ${expected.join()}`);
      });
    }
    expect(failed).toEqual([]);
  }, 120000);

  it('fights with F what stands in front of the party and ends the dungeon turn after the fight', () => {
    const { loop } = at('A', 11, 4, 0);
    const fight = press(loop, 0x66);
    expect(kinds(fight)).toEqual(['save', 'battle', 'camp', 'save']);
    const battle = fight.events.find((event) => event.kind === 'battle');
    expect(battle).toMatchObject({ monsters: [3, 2, 0], sizes: [2, 1, 18] });
    expect(fight.selector).toBe(0);
    expect(clean(fight)).toContain('Which character will be on point ?');
    expect(loop.finished).toBe(false);
    expect(clean(press(loop, KEY_A))).toContain('Pointman lead ( 1 = none, or 2 - 9)');
    const done = press(loop, 0x32);
    expect(loop.finished).toBe(true);
    expect(loop.outcome).toBe(0);
    expect(done.leader).toBe(2);
  });

  it('ignores F, O and T where nothing stands in front of the party', () => {
    for (const key of [0x66, 0x6f, 0x74]) {
      const { loop } = at('A', 11, 8, 0);
      const after = press(loop, key);
      expect(after.events.filter((event) => event.kind !== 'interrupt')).toEqual([]);
      expect(loop.waiting).toBe(true);
    }
  });

  it('talks with T to the people in the tavern and acts on the answer', () => {
    const dagger = at('A', 11, 4, 0).loop;
    const offer = press(dagger, 0x74);
    expect(clean(offer)).toContain('Psst. Do you want to buy a magic dagger for 500 copper (y/n)?');
    expect(kinds(offer)).toEqual(['clear', 'question']);
    expect(press(dagger, 0x79).events).toContainEqual({ kind: 'message', index: 1 });

    const drinks = at('A', 13, 21, 0).loop;
    expect(clean(press(drinks, 0x74))).toContain('Hey, will ya buy us some drinks (y/n)?');
    expect(press(drinks, 0x79).events).toContainEqual({ kind: 'message', index: 10 });
    const refused = at('A', 13, 21, 0).loop;
    press(refused, 0x74);
    expect(press(refused, 0x6e).events).toContainEqual({ kind: 'message', index: 9 });
  });

  it('answers T with nothing to say where no person stands', () => {
    const { loop } = at('I', 5, 6, 0);
    expect(clean(press(loop, 0x74))).toContain('There is no response.');
  });

  it('opens a door with O and offers to force a locked one', () => {
    const { loop } = at('A', 23, 2, 4);
    const locked = press(loop, 0x6f);
    expect(clean(locked)).toEqual(expect.arrayContaining(['It is locked.', 'Do you want to force the lock (y/n)?']));
    expect(press(loop, 0x79).events).toContainEqual({ kind: 'question', answer: true });
    expect(clean(loop.snapshot())).toEqual([]);

    const forced = at('A', 23, 2, 4).loop;
    press(forced, 0x6f);
    expect(clean(press(forced, 0x79))).toContain('You fail to open it.');
    const declined = at('A', 23, 2, 4).loop;
    press(declined, 0x6f);
    const back = press(declined, 0x6e);
    expect(clean(back)).not.toContain('You fail to open it.');
    expect(clean(back)).toContain('Type order (<,>,');
  });

  it('starts the fight behind a door that opens onto monsters', () => {
    const { loop } = at('E', 11, 3, 2);
    const opened = press(loop, 0x6f);
    expect(clean(opened)).toContain('the nursery');
    expect(kinds(opened)).toEqual(['clear', 'save', 'battle', 'camp', 'save']);
  });

  it('shows the spells of a character with S and returns to the prompt', () => {
    const idle = at('A', 2, 14, 2).loop;
    expect(press(idle, 0x73).events.filter((event) => event.kind !== 'interrupt')).toEqual([]);
    const { loop } = at('A', 2, 14, 2, 'h');
    const menu = press(loop, 0x73);
    expect(clean(menu)).toContain('Foxfire, Night Vision or eXit');
    expect(clean(press(loop, 0x78))).toContain('Type order (<,>,');
    press(loop, 0x73);
    expect(clean(press(loop, 0x66))).toContain('Type order (<,>,');
  });

  it('shows the sheet of a character with C and returns with X', () => {
    const { loop } = at('A', 2, 14, 2);
    const list = press(loop, 0x63);
    expect(clean(list)).toContain('Select which character (a-h) or eXit');
    const sheet = press(loop, KEY_A);
    expect(clean(sheet)).toEqual(expect.arrayContaining(['Name :', 'LORD MILES OF ESLAKE', 'BRIGANDINE', 'LONGSWORD']));
    const other = at('A', 2, 14, 2).loop;
    press(other, 0x63);
    expect(clean(press(other, 0x78))).toContain('Type order (<,>,');
  });

  it('runs the program own camp when the camp hook is taken out', () => {
    const { loop } = at('A', 2, 14, 2);
    loop.machine.cpu.hooks.delete(HOOK_ADDRESSES.afterBattle);
    const camp = press(loop, KEY_M);
    expect(clean(camp)).toEqual(expect.arrayContaining(['Pray for healing', 'Heal a character', 'eXit Camp']));
    expect(kinds(camp)).not.toContain('camp');
    expect(clean(press(loop, 0x78))).toContain('Do you really want to leave ? (y/n)');
  });

  it('leaves the dungeon from an exit square after a yes', () => {
    for (const [letter, column, row, text] of [
      ['B', 0, 1, 'Do you wish to leave this area'],
      ['G', 15, 1, 'Do you really want to leave'],
    ] as const) {
      const { loop } = at(letter, column, row, 0);
      const asked = press(loop, 0x38);
      expect(clean(asked)).toContain(text);
      expect(loop.finished).toBe(false);
      const left = press(loop, 0x79);
      expect(kinds(left)).toEqual(['question', 'save']);
      expect(loop.finished).toBe(true);
      expect(loop.outcome).toBe(1);
      expect(left.selector).toBe(0);
    }
  });

  it('stays in the dungeon after a no at an exit square', () => {
    const { loop } = at('B', 0, 1, 0);
    press(loop, 0x38);
    const stayed = press(loop, 0x6e);
    expect(loop.finished).toBe(false);
    expect(clean(stayed)).toContain('Type order (<,>,');
  });

  it('goes to another dungeon by the stairs and puts the party on that dungeon entrance', () => {
    const files = dos!;
    for (const [letter, column, row, facing, key, text, target, entrance] of [
      ['E', 20, 10, 0, 0x38, 'Do you want to go downstairs', 3, 2],
      ['I', 7, 3, 2, 0x36, 'Do you want to go upstairs', 7, 0],
    ] as const) {
      const { loop } = at(letter, column, row, facing);
      const asked = press(loop, key);
      expect(clean(asked)).toContain(text);
      expect(asked.dungeon).toBe(letter.charCodeAt(0) - 65);
      const gone = press(loop, 0x79);
      expect(kinds(gone)).toEqual(['question', 'save']);
      expect(gone.dungeon).toBe(target);
      expect(gone.selector & 0x80).toBe(0x80);
      const arrived = press(loop, KEY_A);
      const entry = data!.dungeonEntries.dos![String.fromCharCode(65 + target)][entrance];
      expect([arrived.column, arrived.row, arrived.facing, arrived.dungeon]).toEqual([
        entry.columns[0],
        entry.rows[0],
        entry.facing[0],
        target,
      ]);
      expect(texts(arrived)).toContain('Type order (<,>,');
      const lower = String.fromCharCode(97 + target);
      expect(same(loop.machine.map(), files.read(`dmap${lower}.src`).slice(0, 900))).toBeGreaterThan(850);
      const settings = loop.machine.settings();
      expect(same(settings, files.read(`ddat${lower}.src`))).toBe(settings.length);
    }
  }, 120000);

  it('reads the settings of the new dungeon through the pointer the program loaded them to', () => {
    const files = dos!;
    const { loop } = at('E', 20, 10, 0);
    const before = loop.machine.settings();
    expect(same(before, files.read('ddate.src'))).toBeGreaterThan(before.length - 10);
    press(loop, 0x38, 0x79, KEY_A);
    const after = loop.machine.settings();
    expect(same(after, files.read('ddatd.src'))).toBe(after.length);
    expect(same(after, before)).toBeLessThan(after.length);
    const edited = after.slice();
    edited[0] ^= 0xff;
    loop.machine.loadState(loop.machine.map(), edited);
    expect(loop.machine.settings()[0]).toBe(edited[0]);
  }, 120000);

  it('goes up through the hole in dungeon C without rope, loads dungeon B and keeps its memory', () => {
    const files = dos!;
    const { loop } = at('C', 17, 9, 2);
    const asked = press(loop, 0x36);
    expect(clean(asked).some((text) => text.includes('You see a hole in the ceiling.'))).toBe(true);
    expect([asked.column, asked.row]).toEqual([18, 9]);
    const refused = press(loop, 0x79);
    expect(clean(refused)).toContain('You will need 50 feet of rope.');
    expect(refused.selector).toBe(0x82);
    const arrived = press(loop, KEY_A);
    expect(clean(arrived).filter((text) => /Disk error|Not enough memory|Alloc error/.test(text))).toEqual([]);
    expect(loop.finished).toBe(false);
    expect([arrived.column, arrived.row, arrived.facing, arrived.dungeon]).toEqual([19, 4, 4, 1]);
    expect(clean(arrived)).toContain('Type order (<,>,');
    expect(same(loop.machine.map(), files.read('dmapb.src').slice(0, 900))).toBeGreaterThan(850);
    const settings = loop.machine.settings();
    expect(same(settings, files.read('ddatb.src'))).toBe(settings.length);
    expect(press(loop, KEY_RIGHT_TURN)).toMatchObject({ column: 19, row: 4, facing: 6 });
  }, 120000);
});
