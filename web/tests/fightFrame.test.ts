import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DATA_SEGMENT, type Event } from '../src/game/dungeonMachine.ts';
import { TacticalBattle, type FighterView } from '../src/game/tacticalBattle.ts';
import { TILE_BYTE } from '../src/ui/dungeonWindow.ts';
import {
  FIGHT_KEYS,
  actingSlot,
  fightFigures,
  fightSlots,
  fightText,
  parseFightLabels,
  recordName,
  statusLines,
  typeOrder,
} from '../src/ui/fightFrame.ts';
import { fightHitTest } from '../src/ui/frameInput.ts';
import {
  BUTTON,
  COLUMN_RIGHT,
  COLUMN_X,
  FIGHT_HELP_TOP,
  FIGHT_SLOT_COUNT,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  GREY,
  ICON_X,
  ICON_Y,
  INK,
  LABEL,
  composeFrame,
  drawFightCommand,
  drawFightHelp,
  fightSlotTop,
  type FightSlot,
} from '../src/ui/outdoorFrame.ts';

const LABELS = [
  'ATTAK',
  'SPELL',
  'DEFEN',
  'ERECT',
  'PRONE',
  'GUARD',
  'INSP',
  'KILL',
  'LOAD',
  'MAGIC',
  'DOOR',
  'PRAY',
  'QUIT',
  'ITEM',
  'SNEAK',
  'AIM',
  'TURN',
  'VIEW',
  'WHAT',
  'DODGE',
];

const bytesOf = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'latin1'));

describe('parseFightLabels', () => {
  const file = (labels: readonly string[]): Uint8Array =>
    bytesOf(`CAST\0TALK\0WAIT\0${labels.join('\0')}\0\0STOPS BLEEDING\0`.replace('CAST', '\0CAST'));

  it('reads the twenty command words that follow the first one', () => {
    expect(parseFightLabels(file(LABELS))).toEqual(LABELS);
  });

  it('sets the high bit aside and rejects a run that is short or not capitals', () => {
    expect(parseFightLabels(Uint8Array.from(file(LABELS), (byte) => byte | 0x80))).toEqual(LABELS);
    expect(parseFightLabels(file(LABELS.slice(0, 19)))).toEqual([]);
    expect(parseFightLabels(file([...LABELS.slice(0, 19), 'do dge']))).toEqual([]);
    expect(parseFightLabels(bytesOf('nothing here'))).toEqual([]);
    expect(parseFightLabels(bytesOf('\0ATTAK\0SPELL'))).toEqual([]);
    expect(parseFightLabels(new Uint8Array())).toEqual([]);
  });
});

describe('fightSlots', () => {
  it('interleaves the first ten words on the odd slots and the last ten on the even ones', () => {
    const slots = fightSlots(LABELS);
    expect(slots).toHaveLength(FIGHT_SLOT_COUNT);
    expect(slots.slice(0, 6).map((slot) => slot.label)).toEqual(['ATTAK', 'DOOR', 'SPELL', 'PRAY', 'DEFEN', 'QUIT']);
    expect(slots.slice(0, 6).map((slot) => slot.key)).toEqual(['a', 'o', 'c', 'p', 'd', 'q']);
    expect(slots[19]).toMatchObject({ label: 'DODGE', key: 'z', grey: true });
    expect(slots[18]).toMatchObject({ label: 'MAGIC', key: 'm', grey: false });
    expect(slots.map((slot) => slot.grey)).toEqual(Array.from({ length: FIGHT_SLOT_COUNT }, (_, n) => n % 2 === 1));
    expect(new Set(slots.map((slot) => slot.key)).size).toBe(FIGHT_SLOT_COUNT);
    expect(slots.every((slot) => slot.enabled)).toBe(true);
  });

  it('orders the keys as the command words', () => {
    expect(FIGHT_KEYS.join('')).toBe('acdefgiklmopqrstuvwz');
  });

  it('keeps the keys and leaves the words empty without labels', () => {
    const slots = fightSlots([]);
    expect(slots.map((slot) => slot.label)).toEqual(Array(FIGHT_SLOT_COUNT).fill(''));
    expect([...slots.map((slot) => slot.key)].sort()).toEqual([...FIGHT_KEYS].sort());
  });
});

describe('fightText', () => {
  const text = (value: string): Event => ({ kind: 'text', text: value });
  const clear: Event = { kind: 'clear' };

  it('takes the name after the last clear when the status prompt follows', () => {
    const events = [clear, text('IMP'), text('  '), text('is dodging.'), clear, text('"BATTLEAXE" HAROLD'), text('Injury:'), text('Life:')];
    expect(fightText(events)).toEqual({ name: '"BATTLEAXE" HAROLD', lines: [] });
  });

  it('joins what was said since the last clear into one line', () => {
    const events = [clear, text('SOUL WIND'), text('Injury:'), clear, text('IMP'), text('  '), text('begins to scan.')];
    expect(fightText(events)).toEqual({ name: undefined, lines: ['IMP begins to scan.'] });
  });

  it('drops control characters and empty texts and ignores other events', () => {
    const events: Event[] = [text('Use quick combat (\u0002y/\u0002n) ?'), { kind: 'question', answer: true }, text(' \u0001 ')];
    expect(fightText(events)).toEqual({ name: undefined, lines: ['Use quick combat (y/n) ?'] });
    expect(fightText([])).toEqual({ name: undefined, lines: [] });
  });

  it('needs the injury marker and not just any other prompt word', () => {
    expect(fightText([clear, text('SOUL WIND'), text('Life:')])).toEqual({ name: undefined, lines: ['SOUL WIND Life:'] });
    expect(fightText([clear, text('SOUL WIND'), text('Injury:')])).toEqual({ name: 'SOUL WIND', lines: [] });
  });

  it('does not take a lone marker for a status prompt', () => {
    expect(fightText([clear, text('Injury:')])).toEqual({ name: undefined, lines: ['Injury:'] });
  });
});

describe('actingSlot', () => {
  it('finds the party slot of the name', () => {
    expect(actingSlot('SOUL WIND', ['MILES', '', 'SOUL WIND'])).toBe(2);
    expect(actingSlot('NOBODY', ['MILES'])).toBeUndefined();
    expect(actingSlot(undefined, ['MILES'])).toBeUndefined();
    expect(actingSlot('', ['', 'MILES'])).toBeUndefined();
  });
});

describe('recordName', () => {
  it('reads the name up to its zero bytes', () => {
    const record = new Uint8Array(40);
    record.set(bytesOf('  "BATTLEAXE" HAROLD'), 0);
    record[30] = 0x41;
    expect(recordName(record)).toBe('"BATTLEAXE" HAROLD');
    expect(recordName(new Uint8Array(40))).toBe('');
  });
});

describe('statusLines and typeOrder', () => {
  const fighter: FighterView = { index: 1, id: 0x81, x: 3, y: 4, state: 3, injury: 0, bleeding: 12, life: 170 };

  it('prints the injury, bleeding and life in three-character fields', () => {
    expect(statusLines('KULGAN', fighter)).toEqual(['KULGAN', 'INJURY:  0 BLEEDING: 12 LIFE:170']);
    expect(statusLines('KULGAN', { ...fighter, injury: 7, bleeding: 100, life: 5 })[1]).toBe('INJURY:  7 BLEEDING:100 LIFE:5');
    expect(statusLines('KULGAN', undefined)).toEqual(['KULGAN']);
  });

  it('lists the twenty keys on two lines under the label', () => {
    expect(typeOrder()).toEqual(['TYPE ORDER: A,C,D,E,F,G,I,K,L,M,', '            O,P,Q,R,S,T,U,V,W,Z,']);
  });
});

describe('fightFigures', () => {
  const records = Array.from({ length: 8 }, (_, k) => {
    const record = new Uint8Array(0x60);
    record[TILE_BYTE] = 30 + k;
    return record;
  });
  const group = { monsters: [12, 42], sizes: [2, 2] };
  const fighter = (index: number, id: number, x: number, y: number): FighterView => ({
    index,
    id,
    x,
    y,
    state: 3,
    injury: 0,
    bleeding: 0,
    life: 9,
  });
  const tile = (monster: number): number | undefined => (monster === 42 ? 26 : monster === 12 ? 61 : undefined);

  it('draws characters with record byte 43 and monsters with the tile of their group slot', () => {
    const figures = fightFigures([fighter(0, 0x80, 2, 5), fighter(8, 0, 8, 5), fighter(10, 1, 8, 6)], records, group, tile, undefined);
    expect(figures).toEqual([
      { x: 2, y: 5, tile: 30, active: false },
      { x: 8, y: 5, tile: 61, active: false },
      { x: 8, y: 6, tile: 26, active: false },
    ]);
  });

  it('puts the acting character last and marks it active', () => {
    const figures = fightFigures([fighter(0, 0x80, 2, 5), fighter(3, 0x83, 3, 6), fighter(9, 0, 8, 5)], records, group, tile, 0);
    expect(figures.map((figure) => figure.tile)).toEqual([33, 61, 30]);
    expect(figures.map((figure) => figure.active)).toEqual([false, false, true]);
  });

  it('skips a monster that is not in the group or has no picture', () => {
    expect(fightFigures([fighter(8, 3, 1, 1), fighter(9, 0, 1, 1)], records, { monsters: [99], sizes: [1] }, tile, undefined)).toEqual([]);
  });

  it('skips a character without a record', () => {
    expect(fightFigures([fighter(5, 0x85, 1, 1)], records.slice(0, 2), group, tile, undefined)).toEqual([]);
  });
});

describe('drawFightCommand', () => {
  const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
  const at = (rgba: Uint8ClampedArray, x: number, y: number): number[] => {
    const n = (y * FRAME_WIDTH + x) * 4;
    return [rgba[n], rgba[n + 1], rgba[n + 2], rgba[n + 3]];
  };
  const slot = (over: Partial<FightSlot> = {}): FightSlot => ({ key: 'a', label: 'ATTAK', enabled: true, grey: false, ...over });

  it('places the slots seven rows apart from row 11 and fills an enabled one solid', () => {
    expect(fightSlotTop(0)).toBe(11);
    expect(fightSlotTop(4)).toBe(39);
    expect(fightSlotTop(19)).toBe(144);
    const rgba = blank();
    drawFightCommand(rgba, slot(), 0);
    for (const x of [COLUMN_X, COLUMN_RIGHT]) expect(at(rgba, x, 11)).toEqual([...BUTTON, 255]);
    expect(at(rgba, COLUMN_X, 17)).toEqual([...BUTTON, 255]);
    expect(at(rgba, COLUMN_X, 10)[3]).toBe(0);
    expect(at(rgba, COLUMN_X, 18)[3]).toBe(0);
    expect(at(rgba, COLUMN_RIGHT + 1, 11)[3]).toBe(0);
  });

  it('paints the label in black, centred in the button', () => {
    const rgba = blank();
    drawFightCommand(rgba, slot(), 0);
    let dark = 0;
    for (let y = 11; y < 18; y++)
      for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++) if (at(rgba, x, y).join() === [...LABEL, 255].join()) dark++;
    expect(dark).toBeGreaterThan(10);
    const short = blank();
    drawFightCommand(short, slot({ label: 'AIM' }), 0);
    const first = (image: Uint8ClampedArray): number => {
      for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++)
        for (let y = 11; y < 18; y++) if (at(image, x, y).join() === [...LABEL, 255].join()) return x;
      return -1;
    };
    expect(first(rgba)).toBeLessThan(first(short));
    expect(first(rgba)).toBe(COLUMN_X + 1);
  });

  it('draws the grey tone for the second group', () => {
    const rgba = blank();
    drawFightCommand(rgba, slot({ grey: true }), 1);
    expect(at(rgba, COLUMN_X, fightSlotTop(1))).toEqual([...GREY, 255]);
  });

  it('draws a disabled slot through a checkerboard of the same tone', () => {
    const rgba = blank();
    drawFightCommand(rgba, slot({ enabled: false }), 1);
    const top = fightSlotTop(1);
    for (let y = top; y < top + 7; y++)
      for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++) {
        const lit = at(rgba, x, y)[3] === 255;
        const colour = at(rgba, x, y).slice(0, 3).join();
        if (lit && colour !== LABEL.join()) expect((x + y) % 2).toBe(1);
        if (lit && colour === LABEL.join()) expect((x + y) % 2).toBe(0);
      }
    expect(at(rgba, COLUMN_X, top)[3]).toBe(0);
    expect(at(rgba, COLUMN_X + 1, top)[3]).toBe(255);
  });

  it('draws the help slot with a key letter above a notched button', () => {
    expect(FIGHT_HELP_TOP).toBe(164);
    const rgba = blank();
    drawFightHelp(rgba, INK);
    expect(at(rgba, COLUMN_X, FIGHT_HELP_TOP)[3]).toBe(0);
    expect(at(rgba, COLUMN_X + 6, FIGHT_HELP_TOP)).toEqual([...BUTTON, 255]);
    expect(at(rgba, COLUMN_X, FIGHT_HELP_TOP + 6)).toEqual([...BUTTON, 255]);
    let letter = 0;
    for (let y = FIGHT_HELP_TOP - 5; y < FIGHT_HELP_TOP; y++)
      for (let x = COLUMN_X; x < COLUMN_X + 6; x++) if (at(rgba, x, y).join() === [...INK, 255].join()) letter++;
    expect(letter).toBeGreaterThan(0);
    const inked = (y: number): boolean =>
      Array.from({ length: 6 }, (_, k) => at(rgba, COLUMN_X + k, y).join() === [...INK, 255].join()).some(Boolean);
    expect(inked(FIGHT_HELP_TOP - 6)).toBe(false);
    expect(inked(FIGHT_HELP_TOP - 5)).toBe(true);
    expect(inked(FIGHT_HELP_TOP - 1) || inked(FIGHT_HELP_TOP - 2)).toBe(true);
  });
});

describe('fightHitTest', () => {
  const slots = fightSlots(LABELS);

  it('finds the slot under the point and the help button', () => {
    expect(fightHitTest({ x: COLUMN_X + 3, y: 11 }, slots)).toEqual({ kind: 'command', key: 'a' });
    expect(fightHitTest({ x: COLUMN_X + 3, y: 17 }, slots)).toEqual({ kind: 'command', key: 'a' });
    expect(fightHitTest({ x: COLUMN_X + 3, y: 18 }, slots)).toEqual({ kind: 'command', key: 'o' });
    expect(fightHitTest({ x: COLUMN_RIGHT, y: 144 }, slots)).toEqual({ kind: 'command', key: 'z' });
    expect(fightHitTest({ x: COLUMN_X, y: FIGHT_HELP_TOP }, slots)).toEqual({ kind: 'command', key: '?' });
    expect(fightHitTest({ x: COLUMN_X, y: FIGHT_HELP_TOP + 6 }, slots)).toEqual({ kind: 'command', key: '?' });
  });

  it('ignores points between the column and the window or in the gaps', () => {
    expect(fightHitTest({ x: COLUMN_X - 1, y: 20 }, slots)).toBeUndefined();
    expect(fightHitTest({ x: COLUMN_X, y: 10 }, slots)).toBeUndefined();
    expect(fightHitTest({ x: COLUMN_X, y: 152 }, slots)).toBeUndefined();
    expect(fightHitTest({ x: COLUMN_X, y: FIGHT_HELP_TOP + 7 }, slots)).toBeUndefined();
  });

  it('still reads the direction pad', () => {
    expect(fightHitTest({ x: ICON_X + 5, y: ICON_Y + 4 }, slots)).toEqual({ kind: 'direction', dx: -1, dy: -1 });
  });
});

describe('composeFrame with the fight column', () => {
  const window = new Uint8ClampedArray(18 * 16 * 10 * 4);

  it('draws four text rows and the fight column instead of the dungeon column', () => {
    const lines = ['KULGAN', 'INJURY:  0 BLEEDING:  0 LIFE:170', ...typeOrder()];
    const rgba = composeFrame(window, lines, [0, 0, 0], INK, { fight: fightSlots(LABELS), textRows: 4 });
    const rows = (image: Uint8ClampedArray, from: number, to: number): number => {
      let lit = 0;
      for (let y = from; y < to; y++) for (let x = 0; x < 280; x++) if (image[(y * FRAME_WIDTH + x) * 4] !== 0) lit++;
      return lit;
    };
    const fewer = composeFrame(window, lines, [0, 0, 0], INK, { fight: fightSlots(LABELS) });
    expect(rows(rgba, 190, 200)).toBeGreaterThan(rows(fewer, 190, 200));
    const top = fightSlotTop(1);
    expect(rgba[(top * FRAME_WIDTH + COLUMN_X) * 4]).toBe(GREY[0]);
  });
});

const images = findImages();
const dos = images.dos;

describe.skipIf(!dos)('TacticalBattle.fighters', () => {
  it('lists the living fighters with their squares, group slots and life', () => {
    const files = dos!;
    const data = loadGameData(images);
    const map = files.read('dmapa.src');
    const records = data.startParty.dos!.characters.map((c, i) => {
      const record = c.record.slice();
      record[79] = 2 + (i % 2);
      record[80] = 5 + ((i >> 1) % 3);
      record[81] = 2;
      return record;
    });
    const battle = new TacticalBattle({
      exe: files.read('wc.exe'),
      letter: 0,
      map,
      extras: files.read('hardataa.src'),
      settings: files.read('ddata.src'),
      records,
      header: data.startParty.dos!.header,
      random: (most) => Math.floor(Math.random() * (most + 1)),
      files,
      group: { monsters: [12, 42], sizes: [2, 2] },
      positions: {
        x: Array.from({ length: 24 }, (_, i) => 8 + (i % 2)),
        y: Array.from({ length: 24 }, (_, i) => 5 + ((i >> 1) % 3)),
      },
      terrain: files.read('batterr.dst'),
      column: 2,
      row: 5,
    });
    battle.start();
    battle.press(0x6e);
    expect(battle.phase).toBe('fight');
    expect(battle.group).toEqual({ monsters: [12, 42], sizes: [2, 2] });
    const fighters = battle.fighters();
    const party = fighters.filter((fighter) => fighter.index < 8);
    const monsters = fighters.filter((fighter) => fighter.index >= 8);
    expect(party).toHaveLength(8);
    expect(party.map((fighter) => fighter.id)).toEqual([0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87]);
    expect(party.map((fighter) => [fighter.x, fighter.y])).toEqual(records.map((record) => [record[79], record[80]]));
    expect(party[0].life).toBe(records[0][25]);
    expect(monsters).toHaveLength(4);
    expect(monsters.map((fighter) => fighter.id).sort()).toEqual([0, 0, 1, 1]);
    expect(fighters.every((fighter) => fighter.state !== 0 && fighter.state !== 0xff)).toBe(true);
    const cpu = battle.machine.cpu;
    const entry = (k: number, offset: number): number => 0x7c58 + k * 0x32 + offset;
    const DS = DATA_SEGMENT;
    cpu.write8(DS, entry(0, 5), 3);
    cpu.write8(DS, entry(0, 6), 4);
    cpu.write8(DS, entry(0, 7), 5);
    cpu.write8(DS, entry(0, 8), 6);
    cpu.write8(DS, entry(1, 3), 0xff);
    cpu.write8(DS, entry(2, 3), 0);
    cpu.write8(DS, entry(3, 3), 0x80);
    const changed = battle.fighters();
    expect(changed.find((fighter) => fighter.index === 0)).toMatchObject({ injury: 7, bleeding: 11 });
    expect(changed.some((fighter) => fighter.index === 1 || fighter.index === 2)).toBe(false);
    expect(changed.find((fighter) => fighter.index === 3)?.state).toBe(0x80);
    const text = fightText(battle.machine.events);
    const names = Array.from({ length: 8 }, (_, k) => recordName(battle.machine.record(k)));
    expect(text.name !== undefined ? actingSlot(text.name, names) : 0).not.toBeUndefined();
  });
});
