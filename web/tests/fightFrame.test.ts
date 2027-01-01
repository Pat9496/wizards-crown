import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { dungeonTexts, installDungeonTexts } from '../src/game/dungeon/texts.ts';
import { loadGameData } from '../src/data/load.ts';
import { DATA_SEGMENT, type Event } from '../src/game/dungeonMachine.ts';
import type { FighterView } from '../src/game/fightView.ts';
import { TacticalBattle } from '../src/game/tacticalBattle.ts';
import { TILE_BYTE } from '../src/ui/dungeonWindow.ts';
import {
  FIGHT_KEYS,
  actingSlot,
  fightFigures,
  fightSlots,
  fightText,
  helpLabel,
  orderLabel,
  parseFightLabels,
  recordName,
  statusLines,
  orderKeys,
} from '../src/ui/fightFrame.ts';
import { fightHitTest } from '../src/ui/frameInput.ts';
import { glyphPixel, glyphRows } from '../src/ui/font6.ts';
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
  drawTypeOrder,
  TYPE_ORDER_ROW,
  textPosition,
  fightSlotTop,
  type FightSlot,
} from '../src/ui/outdoorFrame.ts';

const LABELS = [
  'ALPHA',
  'BRAVO',
  'CHARL',
  'DELTA',
  'ECHO',
  'FOXTR',
  'GOLF',
  'HOTEL',
  'INDIA',
  'JULIE',
  'KILO',
  'LIMA',
  'MIKE',
  'NOVEM',
  'OSCAR',
  'PAPA',
  'QUEBE',
  'ROMEO',
  'SIERR',
  'TANGO',
];
const ORDER_LABEL = 'LEAD IN: ';
const HELP_LABEL = 'AID';
const WORDS = { injury: 'Sore:', bleeding: 'Drip:', life: 'Force:', typeOrder: 'Lead in (', help: '?=Aid)' };

const bytesOf = (text: string): Uint8Array => Uint8Array.from(Buffer.from(text, 'latin1'));

describe('parseFightLabels', () => {
  const file = (labels: readonly string[]): Uint8Array => bytesOf(`\0ONE\0TWO\0THREE\0${labels.join('\0')}\0\0some words\0`);

  it('reads the last twenty words of the first run of capitals that is long enough', () => {
    expect(parseFightLabels(file(LABELS))).toEqual(LABELS);
  });

  it('sets the high bit aside and rejects a run that is short or not capitals', () => {
    expect(parseFightLabels(Uint8Array.from(file(LABELS), (byte) => byte | 0x80))).toEqual(LABELS);
    expect(parseFightLabels(bytesOf(`\0SHORT\0RUN\0\0${LABELS.join('\0')}\0`))).toEqual(LABELS);
    expect(parseFightLabels(bytesOf(`\0${LABELS.join('\0')}`))).toEqual(LABELS);
    expect(parseFightLabels(file(LABELS.slice(0, 16)))).toEqual([]);
    expect(parseFightLabels(file([...LABELS.slice(0, 5), 'do dge', ...LABELS.slice(6)]))).toEqual([]);
    expect(parseFightLabels(bytesOf('nothing here'))).toEqual([]);
    expect(parseFightLabels(bytesOf('\0ALPHA\0BRAVO'))).toEqual([]);
    expect(parseFightLabels(new Uint8Array())).toEqual([]);
  });
});

describe('fightSlots', () => {
  it('interleaves the first ten words on the odd slots and the last ten on the even ones', () => {
    const slots = fightSlots(LABELS);
    expect(slots).toHaveLength(FIGHT_SLOT_COUNT);
    expect(slots.slice(0, 6).map((slot) => slot.label)).toEqual(['ALPHA', 'KILO', 'BRAVO', 'LIMA', 'CHARL', 'MIKE']);
    expect(slots.slice(0, 6).map((slot) => slot.key)).toEqual(['a', 'o', 'c', 'p', 'd', 'q']);
    expect(slots[19]).toMatchObject({ label: 'TANGO', key: 'z', grey: true });
    expect(slots[18]).toMatchObject({ label: 'JULIE', key: 'm', grey: false });
    expect(slots.map((slot) => slot.grey)).toEqual(Array.from({ length: FIGHT_SLOT_COUNT }, (_, n) => n % 2 === 1));
    expect(new Set(slots.map((slot) => slot.key)).size).toBe(FIGHT_SLOT_COUNT);
    expect(slots.every((slot) => slot.enabled)).toBe(true);
  });

  it('orders the keys as the command words', () => {
    expect(FIGHT_KEYS.join('')).toBe('acdefgiklmopqrstuvwz');
  });

  it('enables only the keys that are available', () => {
    const slots = fightSlots(LABELS, new Set(['a', 'q', 'z']));
    expect(slots.filter((slot) => slot.enabled).map((slot) => slot.key)).toEqual(['a', 'q', 'z']);
    expect(fightSlots(LABELS, new Set()).some((slot) => slot.enabled)).toBe(false);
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
    const events = [clear, text('CREATURE'), text('  '), text('is dodging.'), clear, text('FIGHTER ONE'), text('Status:'), text('Other:')];
    expect(fightText(events, 'Status:')).toEqual({ name: 'FIGHTER ONE', lines: [] });
  });

  it('joins what was said since the last clear into one line', () => {
    const events = [clear, text('FIGHTER TWO'), text('Status:'), clear, text('CREATURE'), text('  '), text('begins to scan.')];
    expect(fightText(events, 'Status:')).toEqual({ name: undefined, lines: ['CREATURE begins to scan.'] });
  });

  it('drops control characters and empty texts and ignores other events', () => {
    const events: Event[] = [text('Use quick combat (\u0002y/\u0002n) ?'), { kind: 'question', answer: true }, text(' \u0001 ')];
    expect(fightText(events, 'Status:')).toEqual({ name: undefined, lines: ['Use quick combat (y/n) ?'] });
    expect(fightText([], 'Status:')).toEqual({ name: undefined, lines: [] });
  });

  it('needs the injury marker and not just any other prompt word', () => {
    expect(fightText([clear, text('FIGHTER TWO'), text('Other:')], 'Status:')).toEqual({ name: undefined, lines: ['FIGHTER TWO Other:'] });
    expect(fightText([clear, text('FIGHTER TWO'), text('Status:')], 'Status:')).toEqual({ name: 'FIGHTER TWO', lines: [] });
  });

  it('does not take a lone marker for a status prompt', () => {
    expect(fightText([clear, text('Status:')], 'Status:')).toEqual({ name: undefined, lines: ['Status:'] });
  });
});

describe('actingSlot', () => {
  it('finds the party slot of the name', () => {
    expect(actingSlot('FIGHTER TWO', ['FIGHTER THREE', '', 'FIGHTER TWO'])).toBe(2);
    expect(actingSlot('NOBODY', ['FIGHTER THREE'])).toBeUndefined();
    expect(actingSlot(undefined, ['FIGHTER THREE'])).toBeUndefined();
    expect(actingSlot('', ['', 'FIGHTER THREE'])).toBeUndefined();
  });
});

describe('recordName', () => {
  it('reads the name up to its zero bytes', () => {
    const record = new Uint8Array(40);
    record.set(bytesOf('  FIGHTER ONE'), 0);
    record[30] = 0x41;
    expect(recordName(record)).toBe('FIGHTER ONE');
    expect(recordName(new Uint8Array(40))).toBe('');
  });
});

describe('statusLines', () => {
  const fighter: FighterView = { index: 1, id: 0x81, x: 3, y: 4, state: 3, injury: 0, bleeding: 12, life: 170, picture: 4 };

  it('prints the injury, bleeding and life in three-character fields', () => {
    expect(statusLines('KULGAN', fighter, WORDS)).toEqual(['KULGAN', 'SORE:  0 DRIP: 12 FORCE:170']);
    expect(statusLines('KULGAN', { ...fighter, injury: 7, bleeding: 100, life: 5 }, WORDS)[1]).toBe('SORE:  7 DRIP:100 FORCE:5');
    expect(statusLines('KULGAN', undefined, WORDS)).toEqual(['KULGAN']);
    expect(statusLines('KULGAN', fighter, { ...WORDS, bleeding: '' })).toEqual(['KULGAN']);
  });
});

describe('fight words', () => {
  it('turns the type order text into a label and the help text into its word', () => {
    expect(orderLabel(WORDS)).toBe('LEAD IN: ');
    expect(orderLabel({ typeOrder: '' })).toBe('');
    expect(orderLabel({ typeOrder: '(' })).toBe('');
    expect(helpLabel(WORDS)).toBe('AID');
    expect(helpLabel({ help: '' })).toBe('');
    expect(helpLabel({ help: 'no equals' })).toBe('');
  });

  it('never takes an empty marker for a status prompt', () => {
    const events: Event[] = [{ kind: 'clear' }, { kind: 'text', text: 'ONE' }, { kind: 'text', text: 'TWO' }];
    expect(fightText(events, '')).toEqual({ name: undefined, lines: ['ONE TWO'] });
  });

  it('draws no label when none is given', () => {
    const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
    const plain = blank();
    const labelled = blank();
    drawFightHelp(plain, INK, '');
    drawFightHelp(labelled, INK, HELP_LABEL);
    const inks = (image: Uint8ClampedArray): number => image.filter((value, n) => n % 4 === 0 && value === LABEL[0]).length;
    expect(inks(plain)).toBeLessThan(inks(labelled));
  });
});

describe('orderKeys', () => {
  it('lists the twenty keys, the first ten red and the last ten grey', () => {
    const keys = orderKeys();
    expect(keys.map((entry) => entry.key).join('')).toBe('acdefgiklmopqrstuvwz');
    expect(keys.map((entry) => entry.grey)).toEqual(Array.from({ length: 20 }, (_, n) => n >= 10));
    expect(keys.every((entry) => entry.enabled)).toBe(true);
  });

  it('marks the keys that are not available as disabled', () => {
    const keys = orderKeys(new Set(['a', 'q']));
    expect(keys.filter((entry) => entry.enabled).map((entry) => entry.key)).toEqual(['a', 'q']);
  });
});

describe('fightFigures', () => {
  const fighter = (index: number, picture: number, x: number, y: number): FighterView => ({
    index,
    id: index,
    x,
    y,
    state: 3,
    injury: 0,
    bleeding: 0,
    life: 9,
    picture,
  });

  it('draws every fighter with its own picture at its square', () => {
    const figures = fightFigures([fighter(0, 30, 2, 5), fighter(8, 61, 8, 5), fighter(10, 26, 8, 6)], undefined);
    expect(figures).toEqual([
      { x: 2, y: 5, tile: 30, active: false },
      { x: 8, y: 5, tile: 61, active: false },
      { x: 8, y: 6, tile: 26, active: false },
    ]);
  });

  it('puts the acting fighter last and marks it active', () => {
    const figures = fightFigures([fighter(0, 30, 2, 5), fighter(3, 33, 3, 6), fighter(9, 61, 8, 5)], 0);
    expect(figures.map((figure) => figure.tile)).toEqual([33, 61, 30]);
    expect(figures.map((figure) => figure.active)).toEqual([false, false, true]);
  });

  it('marks nobody active when the acting fighter is not on the board', () => {
    expect(fightFigures([fighter(1, 30, 2, 5)], 4).map((figure) => figure.active)).toEqual([false]);
    expect(fightFigures([], 0)).toEqual([]);
  });
});

describe('drawFightCommand', () => {
  const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
  const at = (rgba: Uint8ClampedArray, x: number, y: number): number[] => {
    const n = (y * FRAME_WIDTH + x) * 4;
    return [rgba[n], rgba[n + 1], rgba[n + 2], rgba[n + 3]];
  };
  const slot = (over: Partial<FightSlot> = {}): FightSlot => ({ key: 'a', label: 'ALPHA', enabled: true, grey: false, ...over });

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
    drawFightHelp(rgba, INK, HELP_LABEL);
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
  const lit = (image: Uint8ClampedArray, from: number, to: number): number => {
    let count = 0;
    for (let y = from; y < to; y++) for (let x = 0; x < 280; x++) if (image[(y * FRAME_WIDTH + x) * 4] !== 0) count++;
    return count;
  };

  it('draws four text rows when asked and the fight column instead of the dungeon column', () => {
    const lines = ['one', 'two', 'three', 'four'];
    const rgba = composeFrame(window, lines, [0, 0, 0], INK, { fight: fightSlots(LABELS), textRows: 4 });
    const fewer = composeFrame(window, lines, [0, 0, 0], INK, { fight: fightSlots(LABELS) });
    expect(lit(rgba, 193, 200)).toBeGreaterThan(0);
    expect(lit(fewer, 193, 200)).toBe(0);
    expect(rgba[(fightSlotTop(1) * FRAME_WIDTH + COLUMN_X) * 4]).toBe(GREY[0]);
  });

  it('draws the type order rows only when it is given', () => {
    const without = composeFrame(window, [], [0, 0, 0], INK, { fight: fightSlots(LABELS) });
    const withOrder = composeFrame(window, [], [0, 0, 0], INK, { fight: fightSlots(LABELS), typeOrder: orderKeys() });
    expect(lit(without, 172, 200)).toBe(0);
    expect(lit(withOrder, 184, 200)).toBeGreaterThan(0);
  });
});

describe('drawTypeOrder', () => {
  const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
  const colourAt = (rgba: Uint8ClampedArray, x: number, y: number): string => {
    const n = (y * FRAME_WIDTH + x) * 4;
    return rgba[n + 3] === 255 ? [rgba[n], rgba[n + 1], rgba[n + 2]].join() : '';
  };
  const count = (rgba: Uint8ClampedArray, column: number, row: number, wanted: string): { hits: number; others: number } => {
    const { x, y } = textPosition(column, row);
    let hits = 0;
    let others = 0;
    for (let dy = 0; dy < 7; dy++)
      for (let dx = 0; dx < 12; dx++) {
        const found = colourAt(rgba, x + dx, y + dy);
        if (found === wanted) hits++;
        else if (found !== '') others++;
      }
    return { hits, others };
  };

  it('starts on row 22 with the label and its space', () => {
    expect(TYPE_ORDER_ROW).toBe(22);
    expect(orderLabel(WORDS)).toBe(ORDER_LABEL);
    expect(helpLabel(WORDS)).toBe(HELP_LABEL);
  });

  it('draws the comma after each key in the same tone, dithered with it', () => {
    const rows = glyphRows(',');
    for (const [row, tone] of [
      [TYPE_ORDER_ROW, BUTTON],
      [TYPE_ORDER_ROW + 1, GREY],
    ] as const)
      for (const enabled of [true, false]) {
        const { x, y } = textPosition(ORDER_LABEL.length, row);
        const rgba = blank();
        drawTypeOrder(rgba, orderKeys(enabled ? undefined : new Set()), INK, ORDER_LABEL);
        let expected = 0;
        for (let gy = 0; gy < 7; gy++)
          for (let gx = 0; gx < 6; gx++) {
            const drawn = glyphPixel(rows, gx, gy) && (enabled || (x + 6 + gx + y + gy) % 2 === 0);
            expect(colourAt(rgba, x + 6 + gx, y + gy)).toBe(drawn ? tone.join() : '');
            if (drawn) expected++;
          }
        if (enabled) expect(expected).toBeGreaterThan(0);
      }
  });

  it('puts the label on row 22 and the red keys after it, ten to a row', () => {
    const rgba = blank();
    drawTypeOrder(rgba, orderKeys(), INK, ORDER_LABEL);
    expect(count(rgba, 0, TYPE_ORDER_ROW, INK.join()).hits).toBeGreaterThan(10);
    expect(count(rgba, ORDER_LABEL.length, TYPE_ORDER_ROW, BUTTON.join())).toMatchObject({ others: 0 });
    expect(count(rgba, ORDER_LABEL.length, TYPE_ORDER_ROW, BUTTON.join()).hits).toBeGreaterThan(5);
    expect(count(rgba, ORDER_LABEL.length + 18, TYPE_ORDER_ROW, BUTTON.join()).hits).toBeGreaterThan(5);
    expect(count(rgba, ORDER_LABEL.length, TYPE_ORDER_ROW + 1, GREY.join())).toMatchObject({ others: 0 });
    expect(count(rgba, ORDER_LABEL.length, TYPE_ORDER_ROW + 1, GREY.join()).hits).toBeGreaterThan(5);
    expect(count(rgba, 0, TYPE_ORDER_ROW + 1, INK.join()).hits).toBe(0);
  });

  it('dithers a disabled key to half its pixels', () => {
    const full = blank();
    const half = blank();
    drawTypeOrder(full, orderKeys(), INK, ORDER_LABEL);
    drawTypeOrder(half, orderKeys(new Set()), INK, ORDER_LABEL);
    const on = count(full, ORDER_LABEL.length, TYPE_ORDER_ROW, BUTTON.join()).hits;
    const off = count(half, ORDER_LABEL.length, TYPE_ORDER_ROW, BUTTON.join()).hits;
    expect(off).toBeGreaterThan(0);
    expect(off).toBeLessThan(on);
    const { x, y } = textPosition(ORDER_LABEL.length, TYPE_ORDER_ROW);
    for (let dy = 0; dy < 7; dy++)
      for (let dx = 0; dx < 12; dx++) if (colourAt(half, x + dx, y + dy) !== '') expect((x + dx + y + dy) % 2).toBe(0);
  });

  it('draws nothing for a key that is not listed', () => {
    const rgba = blank();
    drawTypeOrder(rgba, orderKeys().slice(0, 1), INK, ORDER_LABEL);
    expect(count(rgba, ORDER_LABEL.length + 2, TYPE_ORDER_ROW, BUTTON.join()).hits).toBe(0);
  });
});

const images = findImages();
const dos = images.dos;

describe.skipIf(!dos || !images.data)('the figure byte of the party records', () => {
  it('holds the same eight pictures in the DOS and the Atari ST start party', () => {
    const data = loadGameData(images);
    const fromDos = data.startParty.dos!.characters.map((character) => character.record[TILE_BYTE]);
    const fromSt = data.startParty['atari-st']!.characters.map((character) => character.record[TILE_BYTE + 2]);
    expect(fromDos).toEqual([4, 8, 2, 5, 6, 10, 9, 20]);
    expect(fromSt).toEqual(fromDos);
  });
});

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
    const fighters = battle.fighters();
    const party = fighters.filter((fighter) => fighter.index < 8);
    const monsters = fighters.filter((fighter) => fighter.index >= 8);
    expect(party).toHaveLength(8);
    expect(party.map((fighter) => fighter.id)).toEqual([0x80, 0x81, 0x82, 0x83, 0x84, 0x85, 0x86, 0x87]);
    expect(party.map((fighter) => [fighter.x, fighter.y])).toEqual(records.map((record) => [record[79], record[80]]));
    expect(party[0].life).toBe(records[0][25]);
    expect(party.map((fighter) => fighter.picture)).toEqual([4, 8, 2, 5, 6, 10, 9, 20]);
    const records56 = files.read('monsrec.dat');
    const pictureOf = (record: number): number => records56[record * 56 + 39];
    expect(monsters.map((fighter) => fighter.picture)).toEqual(monsters.map((fighter) => pictureOf([12, 42][fighter.id])));
    expect(new Set(monsters.map((fighter) => fighter.picture)).size).toBe(2);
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
    cpu.flags = 0x0ad7;
    const before = { r: cpu.r.slice(), s: cpu.s.slice(), ip: cpu.ip, flags: cpu.flags, waiting: cpu.waiting };
    const steps = cpu.steps;
    const memoryBefore = cpu.memory.slice();
    const melee = battle.commands(0);
    const caster = battle.commands(7);
    expect(cpu.memory.every((value, address) => value === memoryBefore[address])).toBe(true);
    expect(melee).toEqual(expect.arrayContaining(['a', 'd', 'g', 'q', 'z']));
    expect(melee).not.toContain('c');
    expect(melee).not.toContain('e');
    expect(caster).toContain('c');
    expect(caster.every((letter) => letter === letter.toLowerCase() && /^[a-z]$/.test(letter))).toBe(true);
    expect(cpu.r).toEqual(before.r);
    expect(cpu.s).toEqual(before.s);
    expect([cpu.ip, cpu.flags, cpu.waiting]).toEqual([before.ip, before.flags, before.waiting]);
    expect(cpu.steps).toBeGreaterThan(steps);
    installDungeonTexts(dos!.read('wc.exe'));
    const text = fightText(battle.machine.events, dungeonTexts.fight.injury);
    const names = Array.from({ length: 8 }, (_, k) => recordName(battle.machine.record(k)));
    expect(text.name !== undefined ? actingSlot(text.name, names) : 0).not.toBeUndefined();
  });
});
