import { describe, expect, it } from 'vitest';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { findImages } from '../src/data/files.ts';
import { COLUMN_BYTE, FACING_BYTE, IN_USE_BYTE, ROW_BYTE, type MovementState } from '../src/game/dungeon/movement.ts';
import { GRID_CELLS, type DungeonExtras } from '../src/game/model.ts';
import { DUNGEON_KEYS, dungeonSlots, parseDungeonLabels } from '../src/ui/dungeonCommands.ts';
import { dungeonHitTest } from '../src/ui/frameInput.ts';
import {
  BUTTON,
  COLUMN_RIGHT,
  COLUMN_X,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  ICON_X,
  ICON_Y,
  INK,
  LABEL,
  drawDungeonCommand,
  dungeonSlotTop,
  slotTop,
} from '../src/ui/outdoorFrame.ts';

const SPELL_POINTS_BYTE = 0x20;
const SPECIAL_TILE = 0x3b;

function state(options: { spell?: number; ahead?: number; edge?: boolean }): MovementState {
  const record = new Uint8Array(0x60);
  record[IN_USE_BYTE] = 1;
  record[COLUMN_BYTE] = 5;
  record[ROW_BYTE] = options.edge ? 0 : 5;
  record[FACING_BYTE] = 0;
  record[SPELL_POINTS_BYTE] = options.spell ?? 0;
  const tiles = new Uint8Array(GRID_CELLS);
  tiles[(options.edge ? 0 : 4) * 30 + 5] = options.ahead ?? 0;
  const extras = { layers: [new Uint8Array(GRID_CELLS)], records: new Uint8Array(0x400) } as unknown as DungeonExtras;
  return {
    world: { dungeon: 0, tiles, extras, settings: new Uint8Array(0x400) },
    records: [record],
    active: 0,
    trail: new Uint8Array(GRID_CELLS),
  };
}

const enabled = (slots: ReturnType<typeof dungeonSlots>): string =>
  slots
    .filter((slot) => slot.enabled)
    .map((slot) => slot.key)
    .join('');

describe('parseDungeonLabels', () => {
  const line = (label: string, text: string) => `${label} - ${text}\r\n`;
  const block = (labels: string[]) =>
    Uint8Array.from(Buffer.from(`\0Other line\0${labels.map((label) => line(label, 'DO A THING')).join('')}\0Tail\0`));

  it('reads ten consecutive label lines', () => {
    const labels = ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'II', 'JJ'];
    expect(parseDungeonLabels(block(labels))).toEqual(labels);
  });

  it('ignores lines whose text is not upper case', () => {
    const labels = ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG', 'HH', 'II', 'JJ'];
    const bytes = Uint8Array.from(Buffer.from(`EXIT - exit\0${labels.map((label) => line(label, 'DO A THING')).join('')}`));
    expect(parseDungeonLabels(bytes)).toEqual(labels);
  });

  it('returns nothing when the run is not exactly ten', () => {
    expect(parseDungeonLabels(block(['AA', 'BB', 'CC']))).toEqual([]);
    expect(parseDungeonLabels(block(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K']))).toEqual([]);
    expect(parseDungeonLabels(new Uint8Array())).toEqual([]);
  });

  it('splits runs that are far apart', () => {
    const far = `\0${'x'.repeat(400)}\0`;
    const half = ['AA', 'BB', 'CC', 'DD', 'EE'].map((label) => line(label, 'DO A THING')).join('');
    expect(parseDungeonLabels(Uint8Array.from(Buffer.from(half + far + half)))).toEqual([]);
  });
});

describe('dungeonSlots', () => {
  const labels = ['ALTER', 'CHECK', 'EXAM', 'FIGHT', 'CAMP', 'NEXT', 'OPEN', 'CAST', 'TALK', 'WAIT'];

  it('lists the eleven fixed slots in the order of the command table', () => {
    expect(dungeonSlots(state({}), labels).map((slot) => slot.key)).toEqual(['a', 'c', 'e', 'f', 'm', 'n', 'o', 's', 't', 'w', '?']);
    expect(DUNGEON_KEYS).toHaveLength(11);
  });

  it('pairs labels by position and leaves the help slot unlabelled', () => {
    const slots = dungeonSlots(state({}), labels);
    expect(slots.map((slot) => slot.label)).toEqual([...labels, '']);
    expect(dungeonSlots(state({}), []).every((slot) => slot.label === '')).toBe(true);
  });

  it('disables cast without spell points and fight and talk before a plain square', () => {
    expect(enabled(dungeonSlots(state({}), labels))).toBe('acemnw?');
  });

  it('enables cast with spell points', () => {
    expect(enabled(dungeonSlots(state({ spell: 3 }), labels))).toContain('s');
  });

  it('enables fight and talk before a special tile', () => {
    const slots = dungeonSlots(state({ ahead: SPECIAL_TILE }), labels);
    expect(slots.find((slot) => slot.key === 'f')?.enabled).toBe(true);
    expect(slots.find((slot) => slot.key === 't')?.enabled).toBe(true);
  });

  it('disables examine and open at the edge of the map', () => {
    const slots = dungeonSlots(state({ edge: true }), labels);
    expect(slots.find((slot) => slot.key === 'e')?.enabled).toBe(false);
    expect(slots.find((slot) => slot.key === 'o')?.enabled).toBe(false);
  });
});

describe('drawDungeonCommand', () => {
  const blank = () => new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
  const at = (rgba: Uint8ClampedArray, x: number, y: number) => {
    const n = (y * FRAME_WIDTH + x) * 4;
    return [rgba[n], rgba[n + 1], rgba[n + 2], rgba[n + 3]];
  };
  const lit = (rgba: Uint8ClampedArray, x: number, y: number) => at(rgba, x, y)[3] === 255;

  it('places slots at 6 + 14 * index, apart from the outdoor tops', () => {
    expect(dungeonSlotTop(0)).toBe(6);
    expect(dungeonSlotTop(10)).toBe(146);
    expect(slotTop(0)).not.toBe(dungeonSlotTop(0));
  });

  it('draws an enabled slot as a solid button with a notch and the letter above it', () => {
    const rgba = blank();
    drawDungeonCommand(rgba, { key: 'a', label: '', enabled: true }, 0, INK);
    const top = dungeonSlotTop(0);
    expect(at(rgba, COLUMN_X, top + 5).slice(0, 3)).toEqual([0, 0, 0]);
    expect(lit(rgba, COLUMN_X, top + 5)).toBe(false);
    expect(at(rgba, COLUMN_X + 6, top + 5).slice(0, 3)).toEqual([...BUTTON]);
    for (let y = top + 6; y <= top + 11; y++)
      for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++) expect(at(rgba, x, y).slice(0, 3)).toEqual([...BUTTON]);
    expect(lit(rgba, COLUMN_X, top + 12)).toBe(false);
    let letter = 0;
    for (let y = top; y < top + 5; y++) for (let x = COLUMN_X; x < COLUMN_X + 6; x++) if (lit(rgba, x, y)) letter++;
    expect(letter).toBeGreaterThan(0);
  });

  it('draws a disabled slot through a checkerboard of the same button and letter', () => {
    const full = blank();
    const half = blank();
    drawDungeonCommand(full, { key: 'a', label: '', enabled: true }, 3, INK);
    drawDungeonCommand(half, { key: 'a', label: '', enabled: false }, 3, INK);
    const top = dungeonSlotTop(3);
    for (let y = top; y < top + 12; y++)
      for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++) {
        const wasLit = lit(full, x, y);
        const isButton = y >= top + 5;
        const kept = isButton ? (x + y) % 2 === 1 : (x + y) % 2 === 0;
        expect(lit(half, x, y)).toBe(wasLit && kept);
        if (wasLit && kept) expect(at(half, x, y)).toEqual(at(full, x, y));
      }
  });

  it('draws the label in black over the button', () => {
    const rgba = blank();
    drawDungeonCommand(rgba, { key: 'a', label: 'ALTER', enabled: true }, 0, INK);
    const top = dungeonSlotTop(0);
    let dark = 0;
    for (let y = top + 6; y < top + 12; y++)
      for (let x = 292; x <= COLUMN_RIGHT; x++) if (at(rgba, x, y).slice(0, 3).join() === LABEL.join()) dark++;
    expect(dark).toBeGreaterThan(0);
  });

  it('stays inside the command column', () => {
    const rgba = blank();
    drawDungeonCommand(rgba, { key: '?', label: 'HELPHELPHELP', enabled: true }, 10, INK);
    for (let y = 0; y < FRAME_HEIGHT; y++) for (let x = COLUMN_RIGHT + 1; x < FRAME_WIDTH; x++) expect(lit(rgba, x, y)).toBe(false);
  });
});

describe('dungeonHitTest', () => {
  const slots = dungeonSlots(state({}), []);

  it('finds a slot by its dungeon position', () => {
    expect(dungeonHitTest({ x: COLUMN_X + 2, y: dungeonSlotTop(3) + 5 }, slots)).toEqual({ kind: 'command', key: 'f' });
    expect(dungeonHitTest({ x: COLUMN_X + 2, y: dungeonSlotTop(10) + 11 }, slots)).toEqual({ kind: 'command', key: '?' });
  });

  it('misses between slots and outside the column', () => {
    expect(dungeonHitTest({ x: COLUMN_X + 2, y: dungeonSlotTop(0) + 13 }, slots)).toBeUndefined();
    expect(dungeonHitTest({ x: COLUMN_X - 1, y: dungeonSlotTop(0) + 2 }, slots)).toBeUndefined();
  });

  it('still reads the direction pad', () => {
    expect(dungeonHitTest({ x: ICON_X + 11, y: ICON_Y }, slots)).toEqual({ kind: 'direction', dx: 0, dy: -1 });
  });
});

describe('Atari ST label text', () => {
  const images = findImages();
  it.skipIf(!images.data)('yields the ten labels of the dungeon commands', () => {
    const labels = parseDungeonLabels(new AtariStDisk(images.data!).read('WIZARD.DAT/TEXTX.DAT'));
    expect(labels).toHaveLength(10);
    expect(labels.every((label) => /^[A-Z]+$/.test(label))).toBe(true);
  });
});
