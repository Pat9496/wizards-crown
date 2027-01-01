import type { MapData } from '../game/model.ts';
import type { MapTiles } from '../data/tilesets.ts';
import { TILE_SIZE } from '../data/shapes.ts';
import { glyphPixel, glyphRows } from './font6.ts';

export const FRAME_WIDTH = 320;
export const FRAME_HEIGHT = 200;
export const WINDOW_COLUMNS = 18;
export const WINDOW_ROWS = 10;
export const WINDOW_X = 0;
export const WINDOW_Y = 11;
export const WINDOW_WIDTH = WINDOW_COLUMNS * TILE_SIZE;
export const WINDOW_HEIGHT = WINDOW_ROWS * TILE_SIZE;
export const TEXT_COLUMNS = 53;
export const CELL_WIDTH = 6;
export const CELL_HEIGHT = 7;
export const TEXT_LEFT = 2;
export const TEXT_TOP = 32;
export const MESSAGE_FIRST_ROW = 20;
export const MESSAGE_ROWS = 3;
export const MESSAGE_COLUMNS = 47;
export const STATUS_ROW = 23;
export const STATUS_NUMBER_COLUMN = 24;
export const STATUS_TIME_COLUMN = 29;
export const COLUMN_X = 288;
export const COLUMN_RIGHT = 318;
export const SLOT_PITCH = 14;
export const SLOT_FIRST_TOP = 104;
export const SLOT_GLYPH_X = 292;
export const ICON_X = 288;
export const ICON_Y = 174;
export const ICON_WIDTH = 10;
export const ICON_HEIGHT = 8;
export const ICON_PITCH_X = 11;
export const ICON_PITCH_Y = 9;

export type Colour = readonly [number, number, number];

export const BUTTON: Colour = [204, 34, 34];
export const PAD: Colour = [0, 136, 238];
export const LABEL: Colour = [0, 0, 0];
export const INK: Colour = [238, 238, 238];

export interface CommandSlot {
  key: string;
  label: string;
}

export interface Status {
  place?: string;
  number?: string;
  time?: string;
}

export interface FrameOptions {
  commands?: readonly CommandSlot[];
  dungeon?: readonly DungeonSlot[];
  fight?: readonly FightSlot[];
  textRows?: number;
  typeOrder?: readonly OrderKey[];
  status?: Status;
}

const ARROW_NORTH = ['....##....', '...####...', '..######..', '....##....', '....##....', '....##....', '....##....', '....##....'];
const ARROW_WEST = ['....#.....', '...##.....', '..###.....', '.#########', '.#########', '..###.....', '...##.....', '....#.....'];
const ARROW_NORTH_WEST = ['####......', '###.......', '####......', '#.###.....', '..#.##....', '...#.##...', '....#.##..', '.....#.##.'];

const mirror = (rows: readonly string[]): string[] => rows.map((row) => Array.from(row).reverse().join(''));
const flip = (rows: readonly string[]): string[] => [...rows].reverse();

const ARROWS: readonly (readonly string[] | undefined)[] = [
  ARROW_NORTH_WEST,
  ARROW_NORTH,
  mirror(ARROW_NORTH_WEST),
  ARROW_WEST,
  undefined,
  mirror(ARROW_WEST),
  flip(ARROW_NORTH_WEST),
  flip(ARROW_NORTH),
  flip(mirror(ARROW_NORTH_WEST)),
];

export function windowOrigin(position: number, size: number, last: number): number {
  return Math.max(0, Math.min(last - size + 1, position - Math.floor(size / 2)));
}

export function renderWindow(
  map: MapData,
  tiles: MapTiles,
  origin: { x: number; y: number },
  party: { x: number; y: number } | undefined,
  gridSize: number,
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(WINDOW_WIDTH * WINDOW_HEIGHT * 4);
  for (let y = 0; y < WINDOW_HEIGHT; y++)
    for (let x = 0; x < WINDOW_WIDTH; x++) {
      const column = origin.x + Math.floor(x / TILE_SIZE);
      const row = origin.y + Math.floor(y / TILE_SIZE);
      const shape: Uint8Array | undefined = tiles.set.tiles[tiles.shapes[map.tiles[row * gridSize + column]]];
      const [r, g, b] = shape ? tiles.set.palette[shape[(y % TILE_SIZE) * TILE_SIZE + (x % TILE_SIZE)]] : [0, 0, 0];
      const at = (y * WINDOW_WIDTH + x) * 4;
      rgba[at] = r;
      rgba[at + 1] = g;
      rgba[at + 2] = b;
      rgba[at + 3] = 255;
    }
  if (party) {
    const left = (party.x - origin.x) * TILE_SIZE;
    const top = (party.y - origin.y) * TILE_SIZE;
    for (let y = 0; y < TILE_SIZE; y++)
      for (let x = 0; x < TILE_SIZE; x++) {
        if (x > 1 && y > 1 && x < TILE_SIZE - 2 && y < TILE_SIZE - 2) continue;
        const px = left + x;
        const py = top + y;
        if (px < 0 || py < 0 || px >= WINDOW_WIDTH || py >= WINDOW_HEIGHT) continue;
        const at = (py * WINDOW_WIDTH + px) * 4;
        rgba[at] = 255;
        rgba[at + 1] = 255;
        rgba[at + 2] = 0;
      }
  }
  return rgba;
}

export function wrapMessages(messages: readonly string[], columns: number, rows: number): string[] {
  const lines: string[] = [];
  for (const message of messages) {
    let rest = message.replace(/\s+/g, ' ').trim();
    while (rest.length > columns) {
      const cut = rest.lastIndexOf(' ', columns);
      const at = cut > 0 ? cut : columns;
      lines.push(rest.slice(0, at).trimEnd());
      rest = rest.slice(at).trimStart();
    }
    if (rest) lines.push(rest);
  }
  return lines.slice(-rows);
}

export function textPosition(column: number, row: number): { x: number; y: number } {
  return { x: CELL_WIDTH * column + TEXT_LEFT, y: CELL_HEIGHT * row + TEXT_TOP };
}

function put(rgba: Uint8ClampedArray, x: number, y: number, colour: Colour, right = FRAME_WIDTH - 1): void {
  if (x < 0 || y < 0 || x > right || y >= FRAME_HEIGHT) return;
  const at = (y * FRAME_WIDTH + x) * 4;
  rgba[at] = colour[0];
  rgba[at + 1] = colour[1];
  rgba[at + 2] = colour[2];
  rgba[at + 3] = 255;
}

function drawGlyph(
  rgba: Uint8ClampedArray,
  character: string,
  left: number,
  top: number,
  colour: Colour,
  right = FRAME_WIDTH - 1,
  keep: (x: number, y: number) => boolean = () => true,
): void {
  const rows = glyphRows(character);
  for (let gy = 0; gy < rows.length; gy++)
    for (let gx = 0; gx < CELL_WIDTH; gx++)
      if (glyphPixel(rows, gx, gy) && keep(left + gx, top + gy)) put(rgba, left + gx, top + gy, colour, right);
}

export function drawText(rgba: Uint8ClampedArray, text: string, column: number, row: number, colour: Colour, limit = TEXT_COLUMNS): void {
  const { x, y } = textPosition(column, row);
  for (let n = 0; n < text.length && column + n < limit; n++) drawGlyph(rgba, text[n], x + n * CELL_WIDTH, y, colour);
}

export function commandSlots(entries: readonly { label: string; key?: string }[]): CommandSlot[] {
  return entries.flatMap((entry) => (entry.key ? [{ key: entry.key, label: entry.label.replace(/ \(.*\)$/, '') }] : []));
}

export function slotTop(index: number): number {
  return SLOT_FIRST_TOP + SLOT_PITCH * index;
}

export function drawCommand(rgba: Uint8ClampedArray, slot: CommandSlot, index: number, ink: Colour): void {
  const top = slotTop(index);
  drawGlyph(rgba, slot.key, COLUMN_X, top, ink, COLUMN_RIGHT);
  for (let row = 0; row < 7; row++)
    for (let x = row === 0 ? COLUMN_X + 6 : COLUMN_X; x <= COLUMN_RIGHT; x++) put(rgba, x, top + 5 + row, BUTTON, COLUMN_RIGHT);
  const label = slot.label.toUpperCase();
  for (let n = 0; n < label.length; n++) drawGlyph(rgba, label[n], SLOT_GLYPH_X + n * CELL_WIDTH, top + 6, LABEL, COLUMN_RIGHT);
}

export const DUNGEON_SLOT_FIRST_TOP = 6;

export interface DungeonSlot extends CommandSlot {
  enabled: boolean;
}

export function dungeonSlotTop(index: number): number {
  return DUNGEON_SLOT_FIRST_TOP + SLOT_PITCH * index;
}

export function drawDungeonCommand(rgba: Uint8ClampedArray, slot: DungeonSlot, index: number, ink: Colour): void {
  const top = dungeonSlotTop(index);
  const lit = (x: number, y: number): boolean => slot.enabled || (x + y) % 2 === 0;
  const filled = (x: number, y: number): boolean => slot.enabled || (x + y) % 2 === 1;
  drawGlyph(rgba, slot.key, COLUMN_X, top, ink, COLUMN_RIGHT, lit);
  for (let row = 0; row < 7; row++)
    for (let x = row === 0 ? COLUMN_X + 6 : COLUMN_X; x <= COLUMN_RIGHT; x++)
      if (filled(x, top + 5 + row)) put(rgba, x, top + 5 + row, BUTTON, COLUMN_RIGHT);
  const label = slot.label.toUpperCase();
  for (let n = 0; n < label.length; n++) drawGlyph(rgba, label[n], SLOT_GLYPH_X + n * CELL_WIDTH, top + 6, LABEL, COLUMN_RIGHT);
}

export const FIGHT_SLOT_FIRST_TOP = 11;
export const FIGHT_SLOT_HEIGHT = 7;
export const FIGHT_SLOT_COUNT = 20;
export const FIGHT_HELP_TOP = 164;
export const FIGHT_HELP_KEY = '?';
export const FIGHT_HELP_LABEL = 'HELP';
export const GREY: Colour = [170, 170, 170];
const COLUMN_WIDTH = COLUMN_RIGHT - COLUMN_X + 1;

export interface FightSlot extends CommandSlot {
  enabled: boolean;
  grey: boolean;
}

export function fightSlotTop(index: number): number {
  return FIGHT_SLOT_FIRST_TOP + FIGHT_SLOT_HEIGHT * index;
}

function centredLabel(rgba: Uint8ClampedArray, label: string, top: number, keep: (x: number, y: number) => boolean): void {
  const text = label.toUpperCase();
  const left = COLUMN_X + Math.floor((COLUMN_WIDTH - (CELL_WIDTH * text.length - 1)) / 2);
  for (let n = 0; n < text.length; n++) drawGlyph(rgba, text[n], left + n * CELL_WIDTH, top, LABEL, COLUMN_RIGHT, keep);
}

export function drawFightCommand(rgba: Uint8ClampedArray, slot: FightSlot, index: number): void {
  const top = fightSlotTop(index);
  const colour = slot.grey ? GREY : BUTTON;
  const lit = (x: number, y: number): boolean => slot.enabled || (x + y) % 2 === 0;
  for (let row = 0; row < FIGHT_SLOT_HEIGHT; row++)
    for (let x = COLUMN_X; x <= COLUMN_RIGHT; x++)
      if (slot.enabled || (x + top + row) % 2 === 1) put(rgba, x, top + row, colour, COLUMN_RIGHT);
  centredLabel(rgba, slot.label, top + 1, lit);
}

export function drawFightHelp(rgba: Uint8ClampedArray, ink: Colour): void {
  drawGlyph(rgba, FIGHT_HELP_KEY, COLUMN_X, FIGHT_HELP_TOP - 5, ink, COLUMN_RIGHT);
  for (let row = 0; row < FIGHT_SLOT_HEIGHT; row++)
    for (let x = row === 0 ? COLUMN_X + 6 : COLUMN_X; x <= COLUMN_RIGHT; x++) put(rgba, x, FIGHT_HELP_TOP + row, BUTTON, COLUMN_RIGHT);
  centredLabel(rgba, FIGHT_HELP_LABEL, FIGHT_HELP_TOP + 1, () => true);
}

export const TYPE_ORDER_ROW = 22;
export const TYPE_ORDER_LABEL = 'TYPE ORDER: ';
const TYPE_ORDER_PER_ROW = 10;

export interface OrderKey {
  key: string;
  enabled: boolean;
  grey: boolean;
}

export function drawTypeOrder(rgba: Uint8ClampedArray, keys: readonly OrderKey[], ink: Colour): void {
  drawText(rgba, TYPE_ORDER_LABEL, 0, TYPE_ORDER_ROW, ink, MESSAGE_COLUMNS);
  keys.forEach((entry, n) => {
    const { x, y } = textPosition(
      TYPE_ORDER_LABEL.length + 2 * (n % TYPE_ORDER_PER_ROW),
      TYPE_ORDER_ROW + Math.floor(n / TYPE_ORDER_PER_ROW),
    );
    const colour = entry.grey ? GREY : BUTTON;
    const lit = (px: number, py: number): boolean => entry.enabled || (px + py) % 2 === 0;
    drawGlyph(rgba, entry.key.toUpperCase(), x, y, colour, FRAME_WIDTH - 1, lit);
    drawGlyph(rgba, ',', x + CELL_WIDTH, y, colour, FRAME_WIDTH - 1, lit);
  });
}

export function drawIcons(rgba: Uint8ClampedArray, ink: Colour): void {
  ARROWS.forEach((arrow, n) => {
    const left = ICON_X + (n % 3) * ICON_PITCH_X;
    const top = ICON_Y + Math.floor(n / 3) * ICON_PITCH_Y;
    for (let y = 0; y < ICON_HEIGHT; y++)
      for (let x = 0; x < ICON_WIDTH; x++) put(rgba, left + x, top + y, arrow === undefined ? BUTTON : arrow[y][x] === '#' ? ink : PAD);
  });
}

export function drawStatus(rgba: Uint8ClampedArray, status: Status, ink: Colour): void {
  if (status.place) drawText(rgba, status.place, 0, STATUS_ROW, ink, MESSAGE_COLUMNS);
  if (status.number) drawText(rgba, status.number, STATUS_NUMBER_COLUMN, STATUS_ROW, ink, MESSAGE_COLUMNS);
  if (status.time)
    drawText(
      rgba,
      status.time,
      status.number && status.number.length > 4 ? STATUS_TIME_COLUMN + 1 : STATUS_TIME_COLUMN,
      STATUS_ROW,
      ink,
      MESSAGE_COLUMNS,
    );
}

export function composeFrame(
  window: Uint8ClampedArray,
  messages: readonly string[],
  background: Colour,
  text: Colour,
  options: FrameOptions = {},
): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(FRAME_WIDTH * FRAME_HEIGHT * 4);
  for (let y = 0; y < FRAME_HEIGHT; y++) for (let x = 0; x < FRAME_WIDTH; x++) put(rgba, x, y, background);
  for (let y = 0; y < WINDOW_HEIGHT; y++) {
    const from = y * WINDOW_WIDTH * 4;
    rgba.set(window.subarray(from, from + WINDOW_WIDTH * 4), ((WINDOW_Y + y) * FRAME_WIDTH + WINDOW_X) * 4);
  }
  wrapMessages(messages, MESSAGE_COLUMNS, options.textRows ?? MESSAGE_ROWS).forEach((line, n) =>
    drawText(rgba, line, 0, MESSAGE_FIRST_ROW + n, text, MESSAGE_COLUMNS),
  );
  if (options.fight) {
    options.fight.forEach((slot, n) => drawFightCommand(rgba, slot, n));
    drawFightHelp(rgba, text);
  } else if (options.dungeon) options.dungeon.forEach((slot, n) => drawDungeonCommand(rgba, slot, n, text));
  else (options.commands ?? []).forEach((slot, n) => drawCommand(rgba, slot, n, text));
  drawIcons(rgba, text);
  if (options.status) drawStatus(rgba, options.status, text);
  if (options.typeOrder) drawTypeOrder(rgba, options.typeOrder, text);
  return rgba;
}
