import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { dungeonTexts, installDungeonTexts } from '../src/game/dungeon/texts.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop, type LoopSnapshot } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import type { DungeonEntry } from '../src/game/model.ts';
import { monsterStats } from '../src/game/model.ts';
import { withChosenMonsters } from '../src/game/monsterFiles.ts';
import type { FileSource } from '../src/game/dosEnvironment.ts';
import { boardShown, robbedIn } from '../src/ui/dungeonExplore.ts';
import { fighterCommands, readFighters } from '../src/game/fightView.ts';
import { actingSlot, fightText, recordName } from '../src/ui/fightFrame.ts';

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

function build(letter = 'A', entry?: DungeonEntry, party?: number): DungeonLoop {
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
    records: start.characters.slice(0, party).map((c) => c.record),
    header: start.header,
    random: () => 0,
    files,
    entry: entry ?? data!.dungeonEntries.dos![letter][0],
  });
}

function alone(
  letter: string,
  column: number,
  row: number,
  facing: number,
  strength: number,
  random: (most: number) => number,
): DungeonLoop {
  const files = dos!;
  const start = data!.startParty.dos!;
  const lower = letter.toLowerCase();
  return new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: letter.charCodeAt(0) - 65,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(`ddat${lower}.src`),
    records: start.characters.slice(0, 1).map((c) => {
      const record = c.record.slice();
      record[21] = strength;
      return record;
    }),
    header: start.header,
    random,
    files,
    entry: { columns: [column], rows: [row], facing: [facing] },
  });
}

function standing(letter: string, column: number, row: number, facing: number, party?: number): DungeonLoop {
  const base = data!.dungeonEntries.dos![letter][0];
  return build(
    letter,
    {
      columns: base.columns.map(() => column),
      rows: base.rows.map(() => row),
      facing: base.facing.map(() => facing),
    },
    party,
  );
}

function at(
  letter: string,
  column: number,
  row: number,
  facing: number,
  active = 'a',
  party?: number,
): { loop: DungeonLoop; at: LoopSnapshot } {
  const loop = standing(letter, column, row, facing, party);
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

function entranceOf(letter: string): [number, number, number] {
  const entry = data!.dungeonEntries.dos![letter][0];
  return [entry.columns[0], entry.rows[0], entry.facing[0]];
}

function ready(party?: number): { loop: DungeonLoop; at: LoopSnapshot } {
  const loop = build('A', undefined, party);
  loop.start();
  loop.snapshot();
  return { loop, at: press(loop, KEY_A) };
}

const SEGMENT = 0x2225;
const RESULT_BYTE = 0x82ca;
const DEFEAT_FLAG = 0x6df3;
const DEFEAT_TABLE = 0x4c60;
const PARTY_RECORDS = 0x6df7;
const RECORD_SIZE = 162;
const COIN_BYTE = 0x25;

function seeded(): (most: number) => number {
  let state = 12345;
  return (most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
}

function custom(
  letter: string,
  column: number,
  row: number,
  facing: number,
  random: (most: number) => number,
  edit: (record: Uint8Array, k: number) => void = () => undefined,
  members = 8,
): DungeonLoop {
  const files = dos!;
  const start = data!.startParty.dos!;
  const index = letter.charCodeAt(0) - 65;
  const lower = letter.toLowerCase();
  const characters = start.characters.slice(0, members);
  return new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: characters.map((c, k) => {
      const record = c.record.slice();
      edit(record, k);
      return record;
    }),
    header: start.header,
    random,
    files,
    entry: { columns: characters.map(() => column), rows: characters.map(() => row), facing: characters.map(() => facing) },
  });
}

function inline(loop: DungeonLoop, ...hooks: (keyof typeof HOOK_ADDRESSES)[]): LoopSnapshot {
  for (const hook of hooks) loop.machine.cpu.hooks.delete(HOOK_ADDRESSES[hook]);
  loop.start();
  loop.snapshot();
  return press(loop, KEY_A);
}

function byte(loop: DungeonLoop, address: number): number {
  return loop.machine.cpu.read8(SEGMENT, address);
}

function weakParty(record: Uint8Array): void {
  record[24] = 1;
  record[25] = 1;
  record[COIN_BYTE] = 7;
  record[COIN_BYTE + 1] = 9;
}

function untilCamp(loop: DungeonLoop): LoopSnapshot {
  let last = press(loop, 0x0d);
  for (let k = 0; k < 8 && !clean(last).includes('eXit Camp'); k++) last = press(loop, 0x0d);
  return last;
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
    expect(press(ready(1).loop, 0x38)).toMatchObject({ column: 2, row: 13, facing: 0 });
    expect(press(ready(1).loop, 0x32)).toMatchObject({ column: 2, row: 15, facing: 4 });
    const { loop } = ready(1);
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
      const settings = loop.settings();
      expect(settings.length).toBe(files.read(`ddat${lower}.src`).length);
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
    const settings = loop.settings();
    expect(settings.length).toBe(312);
    expect(same(settings, files.read('ddatb.src'))).toBe(312);
    expect(press(loop, KEY_RIGHT_TURN)).toMatchObject({ column: 19, row: 4, facing: 6 });
  }, 120000);

  it('reads the settings with the length of the current dungeon file after the hole in C leads to B', () => {
    const { loop } = at('C', 17, 9, 2);
    expect(loop.settings().length).toBe(289);
    press(loop, 0x36, 0x79, KEY_A);
    expect(loop.settings().length).toBe(312);
    expect(loop.machine.settings().length).toBe(289);
  }, 120000);

  it('opens a locked door with O after a yes when the draw for the strength is 50 or more', () => {
    for (const [draw, opened] of [
      [49, false],
      [50, true],
    ] as const) {
      const loop = alone('A', 23, 2, 4, 100, () => draw);
      loop.start();
      loop.snapshot();
      press(loop, KEY_A);
      press(loop, 0x6f);
      const forced = press(loop, 0x79);
      expect(clean(forced).includes('You fail to open it.')).toBe(!opened);
      expect(loop.machine.map()[3 * 30 + 23] & 0x3f).toBe(opened ? 19 : 18);
    }
  });

  it('draws the lock once with the strength of the active character as the most', () => {
    const draws: number[] = [];
    const loop = alone('A', 23, 2, 4, 77, (most) => {
      draws.push(most);
      return 0;
    });
    loop.start();
    loop.snapshot();
    press(loop, KEY_A, 0x6f, 0x79);
    expect(draws).toEqual([77]);
  });

  it('refuses a move onto a square that another character of the party holds', () => {
    const crowded = at('A', 5, 14, 2).loop;
    const holders = Array.from({ length: 8 }, (_, k) => {
      const record = crowded.machine.record(k);
      return `${record[79]},${record[80]}`;
    });
    for (const square of ['5,13', '5,15', '4,14']) expect(holders).toContain(square);
    expect(holders).not.toContain('6,14');
    for (const [key, column, row] of [
      [0x38, 5, 14],
      [0x32, 5, 14],
      [0x34, 5, 14],
      [0x36, 6, 14],
    ] as const) {
      const { loop } = at('A', 5, 14, 2);
      expect(press(loop, key)).toMatchObject({ column, row });
    }
    for (const [key, column, row] of [
      [0x38, 5, 13],
      [0x32, 5, 15],
      [0x34, 4, 14],
      [0x36, 6, 14],
    ] as const) {
      const loop = alone('A', 5, 14, 2, 16, () => 0);
      loop.start();
      loop.snapshot();
      press(loop, KEY_A);
      expect(press(loop, key)).toMatchObject({ column, row });
    }
  });

  it('turns a dark dungeon good to see in with Foxfire and with Night Vision for one point each', () => {
    for (const [spell, record48, flag] of [
      [0x66, 0, 1],
      [0x6e, 1, 0],
    ] as const) {
      const { loop, at: view } = at('C', ...entranceOf('C'), 'h');
      expect(clean(view)).toEqual(expect.arrayContaining(['Visibility:', 'poor']));
      const before = loop.machine.record(7);
      press(loop, 0x73);
      const cast = press(loop, spell);
      expect(clean(cast)).toEqual(expect.arrayContaining(['Visibility:', 'good']));
      const after = loop.machine.record(7);
      expect(after[32]).toBe(before[32] - 1);
      expect(after[48]).toBe(record48);
      expect(loop.machine.cpu.read8(0x2225, 0x8bca)).toBe(flag);
    }
  });

  it('asks before leaving the Rusty Nail by its west door and finishes the loop after a yes', () => {
    for (const [row, from] of [
      [13, 14],
      [15, 16],
    ] as const) {
      const { loop } = at('A', 0, from, 0, 'a', 1);
      const asked = press(loop, 0x38);
      expect([asked.column, asked.row]).toEqual([0, row]);
      expect(clean(asked)).toEqual(expect.arrayContaining(['Are you leaving the Rusty Nail']));
      expect(loop.finished).toBe(false);
      press(loop, 0x79);
      expect(loop.finished).toBe(true);
      expect(loop.outcome).toBe(1);
    }
  });

  it('goes by the stairs of H, J and K to the dungeon and the entrance the program picks', () => {
    for (const [letter, column, row, facing, key, text, target, arrival] of [
      ['H', 26, 15, 0, 0x38, 'Do you want to go downstairs', 6, [20, 14, 6]],
      ['H', 15, 26, 2, 0x36, 'Do you want to go downstairs', 6, [15, 18, 4]],
      ['J', 2, 3, 0, 0x38, 'Do you want to go upstairs', 8, [20, 27, 6]],
      ['K', 1, 2, 0, 0x38, 'Do you want to go downstairs', 11, [25, 26, 4]],
    ] as const) {
      const { loop } = at(letter, column, row, facing);
      expect(clean(press(loop, key))).toContain(text);
      const gone = press(loop, 0x79);
      expect(gone.dungeon).toBe(target);
      const arrived = press(loop, KEY_A);
      expect([arrived.column, arrived.row, arrived.facing, arrived.dungeon]).toEqual([...arrival, target]);
    }
  }, 120000);

  it('prints a monster return error for the battle results that no routine of the dispatcher takes', () => {
    for (const result of [1, 3, 4, 6, 7, 8]) {
      const { loop } = at('A', 11, 4, 0);
      const original = loop.machine.cpu.hooks.get(HOOK_ADDRESSES.battle)!;
      loop.machine.cpu.hooks.set(HOOK_ADDRESSES.battle, (c) => {
        original(c);
        c.write8(0x2225, 0x82ca, result);
      });
      expect(clean(press(loop, 0x66))).toContain('monster return error');
    }
  });

  it('runs the fight of the program inside the loop when the battle hook is taken out', () => {
    const loop = custom('A', 11, 4, 0, seeded());
    inline(loop, 'battle', 'afterBattle');
    const asked = press(loop, 0x66);
    expect(clean(asked)).toContain('Use quick combat (y/n) ?');
    expect(clean(asked)).toContain('ASSASSIN');
    expect(byte(loop, RESULT_BYTE)).toBe(255);
    const answered = press(loop, 0x79);
    expect(byte(loop, RESULT_BYTE)).toBe(5);
    expect(clean(answered)).toContain('Pause, or Magic');
    const board = custom('A', 11, 4, 0, seeded());
    inline(board, 'battle', 'afterBattle');
    press(board, 0x66);
    const fought = press(board, KEY_N);
    expect(byte(board, RESULT_BYTE)).toBe(2);
    expect(clean(fought)).toContain('Type order (');
    expect(board.finished).toBe(false);
    expect(board.waiting).toBe(true);
  });

  it('keeps what happens to a lost party in a table by group and in the flag the dungeon sets', () => {
    const loop = custom('A', 11, 4, 0, seeded());
    inline(loop, 'battle', 'afterBattle');
    const counts = new Map<number, number>();
    const quiet: number[] = [];
    for (let group = 0; group < 81; group++) {
      const value = byte(loop, DEFEAT_TABLE + group);
      counts.set(value, (counts.get(value) ?? 0) + 1);
      if (value === 0) quiet.push(group);
    }
    expect(Object.fromEntries(counts)).toEqual({ 0: 3, 1: 28, 255: 50 });
    expect(quiet).toEqual([0, 38, 55]);
    expect(byte(loop, DEFEAT_FLAG)).toBe(0);
    press(loop, 0x66);
    expect(byte(loop, DEFEAT_FLAG)).toBe(1);
  });

  it('robs a party that loses a dungeon fight, empties its coins and leaves the dungeon', () => {
    const loop = custom('A', 11, 4, 0, seeded(), weakParty);
    inline(loop, 'battle', 'afterBattle');
    press(loop, 0x66, 0x79);
    const lost = press(loop, 0x0d);
    expect(clean(lost)).toContain('The characters are robbed.');
    expect(Array.from({ length: 8 }, (_, k) => byte(loop, PARTY_RECORDS + k * RECORD_SIZE + COIN_BYTE))).toEqual(Array(8).fill(0));
    const camp = clean(untilCamp(loop));
    expect(camp).toContain('eXit Camp');
    press(loop, 0x78, 0x79);
    const left = press(loop, 0x79);
    expect(left.selector).toBe(0);
    expect(clean(left)).toContain('Which character will be on point ?');
    expect(clean(press(loop, KEY_A))).toContain('Pointman lead ( 1 = none, or 2 - 9)');
    press(loop, 0x32);
    expect(loop.finished).toBe(true);
    expect(loop.outcome).toBe(0);
  });

  it('lets the party wake up unrobbed after a lost fight when the flag is 0 and stops for good when it is 255', () => {
    const woken = custom('A', 11, 4, 0, seeded(), weakParty);
    inline(woken, 'battle', 'afterBattle');
    press(woken, 0x66);
    woken.machine.cpu.write8(SEGMENT, DEFEAT_FLAG, 0);
    press(woken, 0x79);
    expect(clean(press(woken, 0x0d))).toContain('You wake up and find your enemies gone.');
    expect(byte(woken, PARTY_RECORDS + COIN_BYTE)).toBe(7);
    const killed = custom('A', 11, 4, 0, seeded(), weakParty);
    inline(killed, 'battle', 'afterBattle');
    press(killed, 0x66);
    killed.machine.cpu.write8(SEGMENT, DEFEAT_FLAG, 0xff);
    press(killed, 0x79);
    const over = clean(press(killed, 0x0d));
    expect(over).toContain('Everyone is killed, the adventure is');
    expect(over).toContain('over for these brave warriors.');
    expect(killed.finished).toBe(false);
    expect(killed.waiting).toBe(false);
    expect(press(killed, 0x0d).events).toEqual([]);
  });

  it('prints nothing after a lost fight for the other flag values and goes on to the camp', () => {
    for (const flag of [2, 0x80, 0x81]) {
      const loop = custom('A', 11, 4, 0, seeded(), weakParty);
      inline(loop, 'battle', 'afterBattle');
      press(loop, 0x66);
      loop.machine.cpu.write8(SEGMENT, DEFEAT_FLAG, flag);
      press(loop, 0x79);
      const shown = clean(press(loop, 0x0d));
      expect(shown).not.toContain('The characters are robbed.');
      expect(shown).not.toContain('You wake up and find your enemies gone.');
      expect(shown).toContain('eXit Camp');
    }
  });

  it('asks about the lockpicks before the lock is forced and wants them readied', () => {
    const { loop } = at('A', 23, 2, 4, 'e');
    const locked = press(loop, 0x6f);
    expect(clean(locked)).toContain('It is locked.');
    expect(clean(locked)).toContain('Do you wish to pick the lock (y/n)?');
    const without = clean(press(loop, 0x79));
    expect(without).toContain('To pick the lock you must ready your    lockpicks.');
    expect(without).toContain('Do you want to force the lock (y/n)?');
  });

  it('picks a lock when the draw reaches its difficulty, using the picklock skill of a character with readied lockpicks', () => {
    const picks = (record: Uint8Array, k: number): void => {
      if (k !== 4) return;
      record.set([9, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52 + 8 * 4);
      record[0x43] = 60;
    };
    const attempt = (draw: number): { texts: string[]; door: number; asked: number[] } => {
      const asked: number[] = [];
      const loop = custom('A', 23, 2, 4, (most) => (asked.push(most), Math.min(draw, most)), picks);
      loop.start();
      loop.snapshot();
      press(loop, KEY_E);
      press(loop, 0x6f);
      const result = clean(press(loop, 0x79));
      return { texts: result, door: loop.machine.map()[3 * 30 + 23] & 0x3f, asked };
    };
    const failed = attempt(49);
    expect(failed.texts).toContain('You fail to open it.');
    expect(failed.door).toBe(18);
    expect(failed.asked).toEqual([60]);
    const opened = attempt(50);
    expect(opened.texts).not.toContain('You fail to open it.');
    expect(opened.door).toBe(19);
  });

  it('forces a lock with the strength of the character and shows no gain from a readied crowbar', () => {
    const edit = (crowbar: boolean) => (record: Uint8Array, k: number) => {
      if (k !== 4) return;
      record[0x15] = 13;
      if (crowbar) record.set([11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52 + 8 * 4);
    };
    for (const crowbar of [false, true]) {
      const asked: number[] = [];
      const loop = custom('A', 23, 2, 4, (most) => (asked.push(most), Math.min(255, most)), edit(crowbar));
      loop.start();
      loop.snapshot();
      press(loop, KEY_E, 0x6f, KEY_N);
      expect(clean(press(loop, 0x79))).toContain('You fail to open it.');
      expect(asked).toEqual([13]);
    }
  });

  it('can enter the squares next to the west and east exits of A and the third staircase of H with a single character', () => {
    for (const [letter, column, row, from] of [
      ['A', 0, 14, 13],
      ['A', 28, 2, 1],
    ] as const) {
      const loop = custom(letter, column === 0 ? 0 : 28, from, 0, seeded(), undefined, 1);
      loop.start();
      loop.snapshot();
      press(loop, KEY_A);
      const entered = press(loop, 0x32);
      expect([entered.column, entered.row]).toEqual([column, row]);
      expect(clean(entered)).toContain('Are you leaving the Rusty Nail');
      press(loop, 0x79);
      expect(loop.finished).toBe(true);
      expect(loop.outcome).toBe(1);
    }
    const stairs = custom('H', 9, 7, 0, seeded(), undefined, 1);
    stairs.start();
    stairs.snapshot();
    press(stairs, KEY_A);
    const entered = press(stairs, 0x32);
    expect([entered.column, entered.row]).toEqual([9, 8]);
    expect(clean(entered)).toContain('Do you want to go downstairs');
    const down = press(stairs, 0x79);
    expect(down.dungeon).toBe(8);
    const arrived = press(stairs, KEY_A);
    expect([arrived.column, arrived.row, arrived.facing, arrived.dungeon]).toEqual([7, 1, 2, 8]);
  });
});

const MONSTER_BUFFER = 0x7c56;
const MONSTER_RECORD = 56;
const MONSTER_NAME = 21;
const STRONG_LIFE = [0xff, 0x7f];

function strongParty(record: Uint8Array): void {
  record[24] = STRONG_LIFE[0];
  record[25] = STRONG_LIFE[1];
}

function strongWithCoins(record: Uint8Array): void {
  strongParty(record);
  record[COIN_BYTE] = 7;
  record[COIN_BYTE + 1] = 9;
}

function fighting(options: {
  edit?: (record: Uint8Array, k: number) => void;
  inline?: boolean;
  robbery?: boolean;
  files?: FileSource;
}): DungeonLoop {
  const files = options.files ?? dos!;
  const start = data!.startParty.dos!;
  const characters = start.characters;
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: 0,
    map: files.read('dmapa.src').slice(0, 900),
    extras: files.read('hardataa.src'),
    settings: files.read('ddata.src'),
    records: characters.map((c, k) => {
      const record = c.record.slice();
      options.edit?.(record, k);
      return record;
    }),
    header: start.header,
    random: seeded(),
    files,
    entry: { columns: characters.map(() => 11), rows: characters.map(() => 4), facing: characters.map(() => 0) },
    ...(options.inline === undefined ? {} : { inline: options.inline }),
    ...(options.robbery === undefined ? {} : { robbery: options.robbery }),
  });
  loop.start();
  loop.snapshot();
  press(loop, KEY_A);
  return loop;
}

describe.skipIf(!dos)('dungeon fights inside the loop', () => {
  it('runs the fight of the program by itself when the loop is built inline, with no battle or camp events', () => {
    const loop = fighting({ inline: true });
    const asked = press(loop, 0x66);
    expect(clean(asked)).toContain('Use quick combat (y/n) ?');
    expect(kinds(asked)).not.toContain('battle');
    expect(byte(loop, RESULT_BYTE)).toBe(255);
    const fought = press(loop, 0x79);
    expect(kinds(fought)).not.toContain('camp');
    expect(byte(loop, RESULT_BYTE)).toBe(5);
  });

  it('still hands the fight to the battle hook when the loop is not built inline', () => {
    const loop = fighting({});
    const fought = press(loop, 0x66);
    expect(kinds(fought)).toContain('battle');
    expect(clean(fought)).not.toContain('Use quick combat (y/n) ?');
  });

  it('shows the battle board only while the board is up, going by the texts the program prints', () => {
    const loop = fighting({ inline: true, edit: strongParty });
    let board = false;
    const seen = (snapshot: LoopSnapshot): boolean => (board = boardShown(board, snapshot.events));
    expect(seen(press(loop, 0x66))).toBe(false);
    expect(seen(press(loop, KEY_N))).toBe(true);
    expect(seen(press(loop, 0x3f))).toBe(true);
    expect(seen(press(loop, KEY_ESCAPE))).toBe(true);
    const quick = fighting({ inline: true, edit: strongParty });
    let shown = false;
    const watch = (snapshot: LoopSnapshot): boolean => (shown = boardShown(shown, snapshot.events));
    expect(watch(press(quick, 0x66))).toBe(false);
    expect(watch(press(quick, 0x79))).toBe(false);
    expect(watch(press(quick, 0x0d))).toBe(false);
  });

  it('lets the fight frame read the fighters, the acting name and the commands from the loop while the board is up', () => {
    const loop = fighting({ inline: true, edit: strongParty });
    press(loop, 0x66);
    press(loop, KEY_N);
    const cpu = loop.machine.cpu;
    const fighters = readFighters(cpu);
    const party = fighters.filter((fighter) => fighter.index < 8);
    const monsters = fighters.filter((fighter) => fighter.index >= 8);
    const starters = data!.startParty.dos!.characters.map((character) => character.record[41]);
    expect(party.map((fighter) => fighter.picture)).toEqual(starters);
    expect(monsters.length).toBeGreaterThan(0);
    expect(monsters.every((fighter) => fighter.picture < 64)).toBe(true);
    installDungeonTexts(dos!.read('wc.exe'));
    const text = fightText(loop.machine.events, dungeonTexts.fight.injury);
    const slot = actingSlot(
      text.name,
      Array.from({ length: 8 }, (_, k) => recordName(loop.machine.record(k))),
    );
    expect(slot).not.toBeUndefined();
    const commands = fighterCommands(cpu, slot!);
    expect(commands).toEqual(expect.arrayContaining(['a', 'd', 'q']));
    expect(press(loop, 0x3f).events.length).toBeGreaterThan(0);
  });

  it('shows the robbery text to the viewer once and only for a party that is robbed', () => {
    const robbed = fighting({ inline: true, edit: weakParty });
    press(robbed, 0x66, 0x79);
    expect(robbedIn(press(robbed, 0x0d).events)).toBe(true);
    const woken = fighting({ inline: true, robbery: false, edit: weakParty });
    press(woken, 0x66, 0x79);
    expect(robbedIn(press(woken, 0x0d).events)).toBe(false);
  });

  it('robs a party that loses and leaves the dungeon by default', () => {
    const loop = fighting({ inline: true, edit: weakParty });
    press(loop, 0x66, 0x79);
    const lost = press(loop, 0x0d);
    expect(clean(lost)).toContain('The characters are robbed.');
    expect(byte(loop, DEFEAT_FLAG)).toBe(1);
    expect(Array.from({ length: 8 }, (_, k) => byte(loop, PARTY_RECORDS + k * RECORD_SIZE + COIN_BYTE))).toEqual(Array(8).fill(0));
    untilCamp(loop);
    press(loop, 0x78, 0x79);
    press(loop, 0x79);
    press(loop, KEY_A);
    press(loop, 0x32);
    expect(loop.finished).toBe(true);
    expect(loop.outcome).toBe(0);
  });

  it('lets a party that loses wake up with its coins when robbery is off', () => {
    const loop = fighting({ inline: true, robbery: false, edit: weakParty });
    press(loop, 0x66);
    expect(byte(loop, DEFEAT_FLAG)).toBe(1);
    press(loop, 0x79);
    const lost = press(loop, 0x0d);
    expect(clean(lost)).toContain('You wake up and find your enemies gone.');
    expect(clean(lost)).not.toContain('The characters are robbed.');
    expect(byte(loop, PARTY_RECORDS + COIN_BYTE)).toBe(7);
    expect(loop.finished).toBe(false);
  });

  it('takes the robbery option from the loop even when it is changed after the loop was built', () => {
    const loop = fighting({ inline: true, edit: weakParty });
    expect(loop.robbery).toBe(true);
    loop.robbery = false;
    press(loop, 0x66, 0x79);
    expect(clean(press(loop, 0x0d))).toContain('You wake up and find your enemies gone.');
    expect(byte(loop, PARTY_RECORDS + COIN_BYTE)).toBe(7);
  });

  it('goes on to the camp after a won fight, keeps the coins and sets the flag back to 0', () => {
    const loop = fighting({ inline: true, edit: strongWithCoins });
    press(loop, 0x66);
    expect(byte(loop, DEFEAT_FLAG)).toBe(1);
    const won = press(loop, 0x79);
    expect(clean(won)).not.toContain('The characters are robbed.');
    const camp = clean(press(loop, 0x0d));
    expect(camp).toContain('eXit Camp');
    expect(byte(loop, DEFEAT_FLAG)).toBe(0);
    expect(byte(loop, PARTY_RECORDS + COIN_BYTE)).toBeGreaterThanOrEqual(7);
    expect(loop.finished).toBe(false);
  });

  it('loads the monster stats of the chosen files for the fight inside the loop', () => {
    const changed = data!.monsters.map((monster) => {
      const stats = monsterStats(monster, 'dos').slice();
      stats[18] = (stats[18] + 1) & 0xff;
      return stats;
    });
    const group = [3, 2, 0];
    const loop = fighting({ inline: true, files: withChosenMonsters(dos!, () => changed) });
    press(loop, 0x66);
    const cpu = loop.machine.cpu;
    const base = cpu.read16(SEGMENT, MONSTER_BUFFER);
    group.forEach((monster, slot) => {
      const stats = Array.from({ length: 35 }, (_, k) => cpu.read8(SEGMENT, base + slot * MONSTER_RECORD + MONSTER_NAME + k));
      expect(stats).toEqual([...changed[monster]]);
      expect(stats).not.toEqual([...monsterStats(data!.monsters[monster], 'dos')]);
    });
  });

  it('loads the DOS stats byte for byte when no other version is chosen', () => {
    const loop = fighting({ inline: true, files: withChosenMonsters(dos!, () => undefined) });
    press(loop, 0x66);
    const cpu = loop.machine.cpu;
    const base = cpu.read16(SEGMENT, MONSTER_BUFFER);
    const file = dos!.read('monsrec.dat');
    [3, 2, 0].forEach((monster, slot) => {
      const loaded = Array.from({ length: MONSTER_RECORD }, (_, k) => cpu.read8(SEGMENT, base + slot * MONSTER_RECORD + k));
      expect(loaded).toEqual([...file.subarray(monster * MONSTER_RECORD, (monster + 1) * MONSTER_RECORD)]);
    });
  });
});

describe.skipIf(!dos)('the locks of the dungeon doors', () => {
  const FORCE = 0x79;
  const NO = 0x6e;

  function alonePlaced(
    letter: string,
    column: number,
    row: number,
    facing: number,
    random: (most: number) => number,
    edit: (record: Uint8Array) => void = () => undefined,
  ): DungeonLoop {
    const loop = custom(
      letter,
      column,
      row,
      facing,
      random,
      (record) => {
        record[21] = 255;
        record[0x20] = 0;
        edit(record);
      },
      1,
    );
    loop.start();
    loop.snapshot();
    press(loop, KEY_A);
    return loop;
  }

  function answerLock(loop: DungeonLoop, first: LoopSnapshot, kindsSeen: Event['kind'][] = []): string[] {
    let shown = clean(first);
    kindsSeen.push(...kinds(first));
    const all = [...shown];
    for (let k = 0; k < 6; k++) {
      const last = shown.join(' ');
      const key = last.includes('cast unlock') || last.includes('pick the lock') ? NO : last.includes('force the lock') ? FORCE : 0;
      if (!key) break;
      const next = press(loop, key);
      kindsSeen.push(...kinds(next));
      shown = clean(next);
      all.push(...shown);
    }
    return all;
  }

  function cell(loop: DungeonLoop, column: number, row: number): number {
    return loop.machine.map()[row * 30 + column];
  }

  it('asks about casting unlock of a character with spell points and opens the door when the draw plus one reaches the difficulty', () => {
    for (const [draw, opened] of [
      [48, false],
      [49, true],
    ] as const) {
      const asked: number[] = [];
      const loop = custom(
        'A',
        23,
        2,
        4,
        (most) => (asked.push(most), Math.min(draw, most)),
        (record, k) => {
          if (k !== 4) return;
          record[0x20] = 3;
          record[0x4c] = 60;
        },
      );
      loop.start();
      loop.snapshot();
      press(loop, KEY_E);
      expect(clean(press(loop, 0x6f))).toEqual(['It is locked.', 'Do you wish to cast unlock (y/n)?']);
      const cast = clean(press(loop, FORCE));
      expect(asked).toEqual([60]);
      expect(loop.machine.record(4)[0x20]).toBe(2);
      expect(cell(loop, 23, 3) & 0x3f).toBe(opened ? 19 : 18);
      if (opened) expect(cast).not.toContain('The spell fails.');
      else expect(cast).toEqual(['The spell fails.', 'It is locked.', 'Do you wish to cast unlock (y/n)?']);
    }
  });

  it('halves the picklock draw only when nothing lights the dungeon, and neither the force nor the spell draw', () => {
    const run = (route: 'pick' | 'force' | 'spell', setup: (loop: DungeonLoop) => void): number[] => {
      const asked: number[] = [];
      const loop = custom(
        'A',
        23,
        2,
        4,
        (most) => (asked.push(most), 0),
        (record, k) => {
          if (k !== 4) return;
          record[21] = 40;
          if (route === 'pick') {
            record.set([9, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52 + 8 * 4);
            record[0x43] = 60;
          }
          if (route === 'spell') {
            record[0x20] = 3;
            record[0x4c] = 60;
          }
        },
      );
      loop.start();
      loop.snapshot();
      press(loop, KEY_E);
      setup(loop);
      press(loop, 0x6f);
      if (route === 'force') press(loop, NO, FORCE);
      else press(loop, FORCE);
      return asked;
    };
    const cpu = (loop: DungeonLoop) => loop.machine.cpu;
    const dark = (loop: DungeonLoop) => {
      cpu(loop).write16(SEGMENT, 0x8bcc, 0);
      for (let k = 0; k < 8; k++) cpu(loop).write8(SEGMENT, PARTY_RECORDS + k * RECORD_SIZE + 0x30, 0);
    };
    expect(run('pick', () => undefined)).toEqual([60]);
    expect(run('pick', dark)).toEqual([30]);
    expect(
      run('pick', (loop) => {
        dark(loop);
        cpu(loop).write16(SEGMENT, 0x8bca, 1);
      }),
    ).toEqual([60]);
    expect(
      run('pick', (loop) => {
        dark(loop);
        cpu(loop).write8(SEGMENT, PARTY_RECORDS + 4 * RECORD_SIZE + 0x30, 1);
      }),
    ).toEqual([60]);
    expect(
      run('pick', (loop) => {
        dark(loop);
        cpu(loop).write8(SEGMENT, PARTY_RECORDS + 0 * RECORD_SIZE + 0x30, 1);
      }),
    ).toEqual([30]);
    expect(
      run('pick', (loop) => {
        dark(loop);
        cpu(loop).write8(SEGMENT, 0x8c56, 1);
      }),
    ).toEqual([60]);
    expect(run('force', dark)).toEqual([40]);
    expect(run('spell', dark)).toEqual([60]);
  }, 120000);

  it('takes the difficulty of a door from the settings block at 0x20 plus the square type', () => {
    const doors: [string, number, number, number, number, number][] = [
      ['A', 23, 3, 23, 2, 50],
      ['A', 14, 5, 13, 5, 20],
      ['A', 14, 16, 14, 15, 40],
      ['D', 6, 5, 6, 4, 10],
      ['D', 21, 22, 21, 21, 5],
      ['E', 7, 9, 7, 8, 40],
      ['E', 12, 9, 12, 8, 50],
      ['F', 1, 3, 1, 2, 20],
      ['G', 1, 2, 1, 1, 10],
      ['H', 26, 3, 26, 2, 40],
      ['L', 3, 1, 3, 0, 20],
    ];
    for (const [letter, column, row, x, y, difficulty] of doors) {
      const dungeon = data!.dungeons[letter.charCodeAt(0) - 65];
      const type = dungeon.extras.dos!.layers[0][row * 30 + column];
      expect(dungeon.settings.dos![0x20 + type]).toBe(difficulty);
      const facing = y < row ? 4 : y > row ? 0 : x < column ? 2 : 6;
      for (const draw of [difficulty - 1, difficulty]) {
        const loop = alonePlaced(letter, x, y, facing, (most) => Math.min(draw, most));
        const before = cell(loop, column, row);
        answerLock(loop, press(loop, 0x6f));
        expect(cell(loop, column, row) !== before).toBe(draw === difficulty);
      }
    }
  }, 240000);

  it('opens a door at once when its difficulty is 0', () => {
    for (const [letter, column, row, x, y, facing] of [
      ['A', 23, 5, 23, 4, 4],
      ['E', 12, 3, 12, 2, 4],
    ] as const) {
      const dungeon = data!.dungeons[letter.charCodeAt(0) - 65];
      const type = dungeon.extras.dos!.layers[0][row * 30 + column];
      expect(dungeon.settings.dos![0x20 + type]).toBe(0);
      const loop = alonePlaced(letter, x, y, facing, () => 0);
      const before = cell(loop, column, row);
      const opened = clean(press(loop, 0x6f));
      expect(opened).not.toContain('It is locked.');
      expect(cell(loop, column, row)).not.toBe(before);
    }
  }, 120000);

  it('lets a failed force take five minutes of the clock and nothing else in A', () => {
    const loop = alonePlaced('A', 23, 2, 4, () => 0);
    const minutes = byte(loop, 0x6de2);
    const seen: Event['kind'][] = [];
    const shown = answerLock(loop, press(loop, 0x6f), seen);
    expect(shown).toContain('You fail to open it.');
    expect(byte(loop, 0x6de2)).toBe(minutes + 5);
    expect(byte(loop, 0x6de3)).toBe(0);
    expect(seen).not.toContain('battle');
    expect(cell(loop, 23, 3) & 0x3f).toBe(18);
  });

  it('starts a fight after a failed force in C when the draw stays under the settings byte, halved in the dark', () => {
    expect(data!.dungeons[2].settings.dos![0x28]).toBe(10);
    for (const [lit, second, fight] of [
      [true, 9, true],
      [true, 10, false],
      [false, 19, true],
      [false, 20, false],
    ] as const) {
      let calls = 0;
      const loop = alonePlaced('C', 10, 21, 4, (most) => {
        calls++;
        return calls === 1 ? 0 : calls === 2 ? second : Math.min(most, 0);
      });
      loop.machine.cpu.write16(SEGMENT, 0x8bcc, lit ? 1 : 0);
      const seen: Event['kind'][] = [];
      answerLock(loop, press(loop, 0x6f), seen);
      expect(seen.includes('battle')).toBe(fight);
      expect(byte(loop, 0x6de2)).toBe(5);
    }
  }, 120000);

  it('finds a readied crowbar only at the item slots at the start of the data group, not in the character', () => {
    const run = (mode: 'none' | 'character' | 'data'): number[] => {
      const asked: number[] = [];
      const loop = custom(
        'A',
        23,
        2,
        4,
        (most) => (asked.push(most), 0),
        (record, k) => {
          if (k !== 4) return;
          record[21] = 40;
          if (mode === 'character') record.set([11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52 + 8 * 4);
        },
      );
      loop.start();
      loop.snapshot();
      press(loop, KEY_E);
      if (mode === 'data') {
        for (let slot = 0; slot < 10; slot++)
          [11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128].forEach((value, k) => loop.machine.cpu.write8(SEGMENT, 0x52 + 8 * slot + k, value));
      }
      press(loop, 0x6f, NO, FORCE);
      return asked;
    };
    expect(run('none')).toEqual([40]);
    expect(run('character')).toEqual([40]);
    expect(run('data')).toEqual([160]);
  }, 120000);

  it('opens the J doors at 7,3 and 13,27 onto a fight', () => {
    for (const [column, row, draw] of [
      [7, 3, 8],
      [13, 27, 70],
    ] as const) {
      const random = seeded();
      let calls = 0;
      const loop = alonePlaced('J', column, row + 1, 0, (most) => (++calls === 1 ? Math.min(draw, most) : random(most)));
      const shown = answerLock(loop, press(loop, 0x6f));
      expect(shown).toContain('Which character will be on point ?');
      expect(cell(loop, column, row) & 0x3f).not.toBe(row === 3 ? 7 : 6);
    }
  }, 120000);

  it('offers the unlock spell to Soul Wind, the only character with spell points, when she stands at the door', () => {
    const asked: number[] = [];
    const soulWind = data!.startParty.dos!.characters[7].record;
    expect(soulWind[0x20]).toBe(5);
    expect(soulWind[0x4c]).toBe(49);
    const loop = custom(
      'A',
      23,
      2,
      4,
      (most) => (asked.push(most), most),
      (record) => record.set(soulWind),
      1,
    );
    loop.start();
    loop.snapshot();
    press(loop, KEY_A);
    expect(clean(press(loop, 0x6f))).toEqual(['It is locked.', 'Do you wish to cast unlock (y/n)?']);
    press(loop, FORCE);
    expect(asked).toEqual([49]);
    expect(loop.machine.record(0)[0x20]).toBe(4);
    expect(cell(loop, 23, 3) & 0x3f).toBe(19);
  });
});
