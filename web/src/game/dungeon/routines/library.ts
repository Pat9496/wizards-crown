import { notProvided, requireDos } from './dosFiles.ts';
import type { Environment } from './screens.ts';
import { callVideo, chooseLeader, fightResult, reloadLevel, renameLevelFiles, ScriptError, setVideoMode } from './screens.ts';
import { DATA_SEGMENT } from '../../dungeonMachine.ts';

export interface DataSegment {
  read(offset: number, width: 1 | 2): number;
  write(offset: number, width: 1 | 2, value: number): void;
  readonly paint?: ((offset: number, value: number) => void) | undefined;
  peek?(segment: number, offset: number): number | undefined;
  poke?(segment: number, offset: number, value: number): boolean;
}

const WORD = 0xffff;
const BYTE = 0xff;

const GRID_LIMIT_X = 0x2222;
const GRID_LIMIT_Y = 0x2224;
const GROUP_COUNT = 0x20e6;
const GROUP_DEFAULTS = 0x210a;
const DIRECTION_BITS = 0x20ee;
const GROUP_SIZES = 0x226e;
const HIDDEN_OBJECTS = 0x20de;
const CURSOR_X = 0x78e4;
const CURSOR_Y = 0x78e6;
const VIEW_X = 0x78ee;
const VIEW_Y = 0x78f0;
const SQUARE_OBJECTS = 0x78f6;
const SQUARE_OBJECT_SLOTS = 4;
const OCCUPANT_GROUPS = 0x78fa;
const OCCUPANT_GROUPS_END = 0x797a;
const OCCUPANT_MEMBERS = 0x80;
const OCCUPANT_TABLE_SIZE = 0x100;
const STEP_INDEX = 0x7afa;
const SAVED_X = 0x7b00;
const SAVED_Y = 0x7b02;
const MOVE_BLOCKED = 0x7b62;
const MOVE_BITS = 0x7b24;
const GROUP = 0x7b24;
const COLLISION = 0x7b04;
const PLAYER_GROUP = 0x7b3e;
const SQUARE_FLAGS = 0x7b64;
const MEMBER = 0x7b68;
const OBJECT_POINTER = 0x7b6e;
const OCCUPANT_COUNT = 0x7b96;
const OBJECT_TABLE = 0x7b7e;
const MAP_POINTER = 0x7b82;
const TILE_MAP = 0x7b7a;
const OBJECT_SIZE = 4;
const REMOVED = 0xffff;
const OCCUPIED = 0x80;

const ITEM_SIZE = 8;
const ITEM_CLASSES = 0x336;
const ITEM_CLASS_STRIDE = 0x1a;
const RECORD_SIZE = 0xa2;
const PARTY_RECORDS = 0x6df7;
const CARRIED_ITEMS = 0x52;
const CARRIED_LIMIT = 10;
const PARTY_ITEMS = 0x7319;
const PARTY_ITEMS_LIMIT = 0x12;
const PARTY_ITEM_COUNT = 0x6de1;
const PARTY_CHEST = 8;
const MAX_HEAVY = 5;
const MAX_PAIR = 2;
const ITEM_FLAG = 0x80;

const TILE_SHIFT = 6;
const VIDEO_SEGMENT = 0xb800;
const HIDDEN_DRAWING = 0x7b6c;
const SHADED_DRAWING = 0x7afe;
const TILE_IMAGES = 0x7b7c;
const TILE_LAST_WORD = 62;
const SHADE_MASK = 0x5555;
const SHADE_FIRST = 0x0040;
const SHADE_SECOND = 0x0100;
const CELL_ROW_BYTES = 0x50;
const CELL_LINES = 8;
const CELL_SOURCE_STRIDE = 8;
const BANK_BYTES = 0x2000;
const BANK_LAST = 0x1fff;
const GLYPH_IMAGES = 0x18d8;
const GLYPH_LINES = 4;
const GLYPH_SOURCE_STRIDE = 4;
const HEAP_HEAD = 0x6cf4;
const HEAP_FREE_TOTAL = 0x6cf6;
const MIN_BLOCK = 4;

const SQUARE_RAW = 0x7b66;
const SQUARE_KIND = 0x7b44;
const ROW_OFFSET = 0x78f4;
const VIEW_SCRATCH = 0x78f2;
const VIEW_WIDTH = 0x14;
const VIEW_HEIGHT = 10;
const VIEW_MARGINS = 0x20e2;
const VIEW_LIMITS = 0x221e;
const COIN_BYTES = 0x25;
const COIN_RATIO = 10;
const MAX_CHANGE = 25;

const signed = (value: number): number => (value << 16) >> 16;
const signedByte = (value: number): number => (value << 24) >> 24;

function readBytes(ds: DataSegment, at: number): number {
  return ds.read(at & WORD, 1);
}

export function locate(ds: DataSegment): number {
  let sum = 0;
  const group = ds.read(GROUP, 2);
  for (let k = 0; k !== group; k = (k + 1) & WORD) sum = (sum + readBytes(ds, GROUP_SIZES + k)) & BYTE;
  const offset = ((sum + ds.read(MEMBER, 2)) << 2) & WORD;
  ds.write(OBJECT_POINTER, 2, offset);
  const pointer = (offset + ds.read(OBJECT_TABLE, 2)) & WORD;
  ds.write(OBJECT_POINTER, 2, pointer);
  return pointer;
}

function squareAddress(ds: DataSegment): { at: number; ax: number } {
  const rows = ((ds.read(GRID_LIMIT_X, 2) + 1) & BYTE) * (ds.read(CURSOR_Y, 2) & BYTE);
  const x = ds.read(CURSOR_X, 2);
  return { at: (ds.read(MAP_POINTER, 2) + rows + x) & WORD, ax: x };
}

function savePosition(ds: DataSegment): number {
  ds.write(SAVED_X, 2, ds.read(CURSOR_X, 2));
  const y = ds.read(CURSOR_Y, 2);
  ds.write(SAVED_Y, 2, y);
  return y;
}

function restorePosition(ds: DataSegment): number {
  ds.write(CURSOR_X, 2, ds.read(SAVED_X, 2));
  const y = ds.read(SAVED_Y, 2);
  ds.write(CURSOR_Y, 2, y);
  return y;
}

function memberMissing(ds: DataSegment): number {
  const group = ds.read(GROUP, 2);
  if (signed(group) >= signed(ds.read(GROUP_COUNT, 2))) return 1;
  return signed(ds.read(MEMBER, 2)) >= readBytes(ds, GROUP_SIZES + group) ? 1 : 0;
}

function findObjects(ds: DataSegment): number {
  ds.write(GROUP, 2, BYTE);
  for (let k = 0; k < SQUARE_OBJECT_SLOTS; k++) ds.write(SQUARE_OBJECTS + k, 1, BYTE);
  const player = ds.read(PLAYER_GROUP, 2);
  let entry = ds.read(OBJECT_TABLE, 2);
  let group = 0;
  let ax: number;
  do {
    ds.write(MEMBER, 2, 0);
    do {
      const at = entry;
      entry = (entry + OBJECT_SIZE) & WORD;
      if (readBytes(ds, at) === ds.read(CURSOR_X, 2) && readBytes(ds, at + 1) === ds.read(CURSOR_Y, 2)) {
        if (group === player || (readBytes(ds, at + 3) & OCCUPIED) === 0) {
          const slot = SQUARE_OBJECTS + group;
          ds.write(slot, 1, readBytes(ds, slot) > 0x7f ? readBytes(ds, at + 2) : readBytes(ds, GROUP_DEFAULTS + group));
        }
      }
      ax = (ds.read(MEMBER, 2) + 1) & WORD;
      ds.write(MEMBER, 2, ax);
    } while (readBytes(ds, GROUP_SIZES + group) !== (ax & BYTE));
    group = (group + 1) & WORD;
  } while (ds.read(GROUP_COUNT, 2) !== group);
  const high = ax & 0xff00;
  for (let k = 0; ds.read(GROUP_COUNT, 2) !== k; k++) {
    const al = readBytes(ds, SQUARE_OBJECTS + k);
    if (al > 0x7f) continue;
    if ((ds.read(GROUP, 2) & BYTE) <= 0x7f) return ds.read(COLLISION, 2);
    ds.write(GROUP, 2, high | al);
  }
  return ds.read(GROUP, 2);
}

function cellAddress(ds: DataSegment): number {
  const rows = ((ds.read(CURSOR_Y, 2) - ds.read(VIEW_Y, 2)) & BYTE) * CELL_ROW_BYTES;
  const columns = (ds.read(CURSOR_X, 2) - ds.read(VIEW_X, 2)) << 2;
  return ((rows << 3) + columns) & WORD;
}

function blitCell(ds: DataSegment, image: number): void {
  const paint = ds.paint;
  if (!paint) return;
  const shaded = ds.read(SHADED_DRAWING, 2) !== 0;
  let start = cellAddress(ds);
  let source = (ds.read(TILE_IMAGES, 2) + image) & WORD;
  for (;;) {
    let at = start;
    let from = source;
    for (let line = CELL_LINES; line > 0; line--) {
      let first = ds.read(from, 2);
      let second = ds.read((from + 2) & WORD, 2);
      if (shaded) {
        const bright = signed(at) > BANK_LAST ? line === 1 : line === CELL_LINES;
        first |= bright ? SHADE_MASK : SHADE_FIRST;
        second |= bright ? SHADE_MASK : SHADE_SECOND;
      }
      paint(at, first & BYTE);
      paint((at + 1) & WORD, (first >> 8) & BYTE);
      paint((at + 2) & WORD, second & BYTE);
      paint((at + 3) & WORD, (second >> 8) & BYTE);
      at = (at + CELL_ROW_BYTES) & WORD;
      from = (from + CELL_SOURCE_STRIDE) & WORD;
    }
    if (signed(start) > BANK_LAST) return;
    start = (start + BANK_BYTES) & WORD;
    source = (source + 4) & WORD;
  }
}

export function drawGlyph(ds: DataSegment, row: number, column: number, glyph: number): number {
  const paint = ds.paint;
  if (!paint) return 0;
  let start = ((row << 6) + (row << 8) + (column << 1)) & WORD;
  let source = (GLYPH_IMAGES + ((glyph & BYTE) << 4)) & WORD;
  for (;;) {
    let at = start;
    let from = source;
    for (let line = 0; line < GLYPH_LINES; line++) {
      const word = ds.read(from, 2);
      paint(at, word & BYTE);
      paint((at + 1) & WORD, (word >> 8) & BYTE);
      at = (at + CELL_ROW_BYTES) & WORD;
      from = (from + GLYPH_SOURCE_STRIDE) & WORD;
    }
    if (signed(start) > BANK_LAST) return 0;
    start = (start + BANK_BYTES) & WORD;
    source = (source + 2) & WORD;
  }
}

export function drawSquare(ds: DataSegment): number {
  ds.write(GROUP, 2, 0);
  ds.write(SQUARE_FLAGS, 2, 0);
  const value = readBytes(ds, squareAddress(ds).at);
  let tile = -1;
  if ((value & OCCUPIED) !== 0 && ds.read(HIDDEN_OBJECTS, 2) === 0) {
    const found = findObjects(ds);
    if ((found & BYTE) !== BYTE) tile = found;
  }
  if (tile < 0) tile = readBytes(ds, ds.read(TILE_MAP, 2) + (value & 0x7f) * 4 + 3);
  const image = (tile << TILE_SHIFT) & WORD;
  if (ds.read(HIDDEN_DRAWING, 2) !== 0) return image;
  blitCell(ds, image);
  if (ds.read(SHADED_DRAWING, 2) === 0) return VIDEO_SEGMENT;
  return ds.read(ds.read(TILE_IMAGES, 2) + image + TILE_LAST_WORD, 2) | SHADE_MASK;
}

function refresh(ds: DataSegment): number {
  savePosition(ds);
  const x = ds.read(CURSOR_X, 2);
  if (signed(x) > signed(ds.read(GRID_LIMIT_X, 2))) return x;
  const left = ds.read(VIEW_X, 2);
  if (signed(x) < signed(left)) return left;
  const right = (left + 0x14) & WORD;
  if (!(signed(x) < signed(right))) return right;
  const y = ds.read(CURSOR_Y, 2);
  if (signed(y) > signed(ds.read(GRID_LIMIT_Y, 2))) return right;
  const top = ds.read(VIEW_Y, 2);
  if (signed(y) < signed(top)) return top;
  if (signed(y) >= signed(top + 0x0a)) return (top + 0x0a) & WORD;
  return drawSquare(ds);
}

export function rebuildOccupants(ds: DataSegment): number {
  for (let k = 0; k < OCCUPANT_TABLE_SIZE; k++) ds.write(OCCUPANT_GROUPS + k, 1, BYTE);
  let out = OCCUPANT_GROUPS;
  ds.write(SQUARE_FLAGS, 2, 0);
  ds.write(OCCUPANT_COUNT, 2, 0);
  let ax: number;
  const groups = ds.read(GROUP_COUNT, 2);
  let group = 0;
  do {
    ds.write(GROUP, 2, group);
    ds.write(MEMBER, 2, 0);
    let pointer = locate(ds);
    for (;;) {
      const x = readBytes(ds, pointer);
      pointer = (pointer + 1) & WORD;
      if (x !== ds.read(CURSOR_X, 2)) {
        pointer = (pointer + 1) & WORD;
      } else {
        const y = readBytes(ds, pointer);
        pointer = (pointer + 1) & WORD;
        if (y === ds.read(CURSOR_Y, 2)) {
          ds.write(out, 1, group & BYTE);
          ax = ds.read(MEMBER, 2);
          ds.write(out + OCCUPANT_MEMBERS, 1, ax & BYTE);
          out++;
          ds.write(OCCUPANT_COUNT, 2, (ds.read(OCCUPANT_COUNT, 2) + 1) & WORD);
          if (out === OCCUPANT_GROUPS_END) return ax;
        }
      }
      ds.write(MEMBER, 2, (ds.read(MEMBER, 2) + 1) & WORD);
      pointer = (pointer + 2) & WORD;
      ax = ds.read(MEMBER, 2);
      if ((ax & BYTE) === readBytes(ds, GROUP_SIZES + group)) break;
    }
    group = (group + 1) & WORD;
  } while (group !== groups);
  return ax;
}

export function removeObject(ds: DataSegment): number {
  const missing = memberMissing(ds);
  if (missing !== 0) return missing;
  locate(ds);
  const pointer = ds.read(OBJECT_POINTER, 2);
  const x = readBytes(ds, pointer);
  if (x > signed(ds.read(GRID_LIMIT_X, 2))) return x;
  ds.write(CURSOR_X, 2, x);
  const y = readBytes(ds, pointer + 1);
  if (y > signed(ds.read(GRID_LIMIT_Y, 2))) return y;
  ds.write(CURSOR_Y, 2, y);
  ds.write(pointer, 2, REMOVED);
  rebuildOccupants(ds);
  if (readBytes(ds, OCCUPANT_GROUPS) === BYTE) {
    const square = squareAddress(ds).at;
    ds.write(square, 1, readBytes(ds, square) & ~OCCUPIED & BYTE);
  }
  return refresh(ds);
}

export function stepCursor(ds: DataSegment): number {
  const index = ds.read(STEP_INDEX, 2);
  ds.write(MOVE_BLOCKED, 2, 0);
  const high = savePosition(ds) & 0xff00;
  const bits = readBytes(ds, DIRECTION_BITS + index);
  const word = high | bits;
  ds.write(MOVE_BITS, 2, word);
  const fail = (): number => {
    const y = restorePosition(ds);
    ds.write(MOVE_BLOCKED, 2, (ds.read(MOVE_BLOCKED, 2) + 1) & WORD);
    return y;
  };
  if (bits & 8) {
    const x = ds.read(CURSOR_X, 2);
    if (x === ds.read(GRID_LIMIT_X, 2)) return fail();
    ds.write(CURSOR_X, 2, (x + 1) & WORD);
  }
  if (ds.read(MOVE_BITS, 2) & 4) {
    const y = ds.read(CURSOR_Y, 2);
    if (y === ds.read(GRID_LIMIT_Y, 2)) return fail();
    ds.write(CURSOR_Y, 2, (y + 1) & WORD);
  }
  if (ds.read(MOVE_BITS, 2) & 2) {
    const x = ds.read(CURSOR_X, 2);
    if (x === 0) return fail();
    ds.write(CURSOR_X, 2, (x - 1) & WORD);
  }
  const last = ds.read(MOVE_BITS, 2);
  if ((last & 1) === 0) return last & 0xff00;
  const y = ds.read(CURSOR_Y, 2);
  if (y === 0) return fail();
  ds.write(CURSOR_Y, 2, (y - 1) & WORD);
  return (last & 0xff00) | 1;
}

export function placeObject(ds: DataSegment): number {
  const missing = memberMissing(ds);
  if (missing !== 0) return missing;
  locate(ds);
  const pointer = ds.read(OBJECT_POINTER, 2);
  if (readBytes(ds, pointer) !== BYTE) return pointer;
  const at = (pointer + 1) & WORD;
  if (readBytes(ds, at) !== BYTE) return pointer;
  const y = ds.read(CURSOR_Y, 2);
  if (y > signed(ds.read(GRID_LIMIT_Y, 2))) return y;
  ds.write(at, 1, y & BYTE);
  const x = ds.read(CURSOR_X, 2);
  if (x > signed(ds.read(GRID_LIMIT_X, 2))) return x;
  ds.write((at - 1) & WORD, 1, x & BYTE);
  const square = squareAddress(ds).at;
  ds.write(square, 1, readBytes(ds, square) | OCCUPIED);
  return refresh(ds);
}

export function giveItem(ds: DataSegment, source: number, who: number): number {
  let heavy = 0;
  let pairs = 0;
  let base: number;
  let limit: number;
  if ((who & BYTE) === PARTY_CHEST) {
    limit = PARTY_ITEMS_LIMIT;
    base = PARTY_ITEMS;
  } else {
    limit = CARRIED_LIMIT;
    const records = (signedByte(who & BYTE) * RECORD_SIZE) & WORD;
    base = (records + PARTY_RECORDS + CARRIED_ITEMS) & WORD;
    const offered = readBytes(ds, ITEM_CLASSES + readBytes(ds, source) * ITEM_CLASS_STRIDE) | 0;
    if (offered > 0) {
      for (let k = 0; limit > k; k++) {
        const slot = (base + k * ITEM_SIZE) & WORD;
        if (readBytes(ds, slot) === BYTE) continue;
        const held = readBytes(ds, ITEM_CLASSES + readBytes(ds, slot) * ITEM_CLASS_STRIDE);
        if (held < 1) continue;
        heavy++;
        if (heavy === MAX_HEAVY) return WORD;
        if (held === MAX_PAIR) pairs++;
      }
      if (offered === MAX_PAIR && pairs === MAX_PAIR) return WORD;
    }
  }
  let slot = base;
  for (let k = 0; ; ) {
    if (readBytes(ds, slot) === BYTE) break;
    slot = (slot + ITEM_SIZE) & WORD;
    k++;
    if (k === limit) return WORD;
  }
  for (let k = 0; k < ITEM_SIZE; k++) ds.write(slot + k, 1, readBytes(ds, source + k));
  ds.write(slot + 7, 1, readBytes(ds, slot + 7) & ~ITEM_FLAG & BYTE);
  if ((who & BYTE) === PARTY_CHEST) ds.write(PARTY_ITEM_COUNT, 1, (readBytes(ds, PARTY_ITEM_COUNT) + 1) & BYTE);
  return 1;
}

export function heapFree(ds: DataSegment, pointer: number, size: number): number {
  if (size === 0) return WORD;
  const length = Math.max(size, MIN_BLOCK);
  const end = (pointer + length) & WORD;
  ds.write(HEAP_FREE_TOTAL, 2, (ds.read(HEAP_FREE_TOTAL, 2) + length) & WORD);
  const refuse = (): number => {
    ds.write(HEAP_FREE_TOTAL, 2, (ds.read(HEAP_FREE_TOTAL, 2) - length) & WORD);
    return WORD;
  };
  let previous = HEAP_HEAD;
  let node = ds.read(previous, 2);
  for (;;) {
    if (node === 0) {
      ds.write(previous, 2, pointer);
      ds.write(pointer, 2, 0);
      ds.write(pointer + 2, 2, length);
      return 0;
    }
    const nodeEnd = (node + ds.read(node + 2, 2)) & WORD;
    if (end < node) {
      ds.write(pointer, 2, node);
      ds.write(pointer + 2, 2, length);
      ds.write(previous, 2, pointer);
      return 0;
    }
    if (node === end) {
      ds.write(pointer, 2, ds.read(node, 2));
      ds.write(pointer + 2, 2, (length + ds.read(node + 2, 2)) & WORD);
      ds.write(previous, 2, pointer);
      return 0;
    }
    if (pointer < nodeEnd) return refuse();
    if (pointer === nodeEnd) {
      const next = ds.read(node, 2);
      if (next !== 0 && end > next) return refuse();
      ds.write(node + 2, 2, (ds.read(node + 2, 2) + length) & WORD);
      if (next !== 0 && end === next) {
        ds.write(node + 2, 2, (ds.read(node + 2, 2) + ds.read(next + 2, 2)) & WORD);
        ds.write(node, 2, ds.read(next, 2));
      }
      return 0;
    }
    previous = node;
    node = ds.read(node, 2);
  }
}

export function describeSquare(ds: DataSegment): number {
  const value = readBytes(ds, squareAddress(ds).at);
  ds.write(SQUARE_RAW, 2, value);
  const kind = value & ~OCCUPIED & BYTE;
  ds.write(SQUARE_KIND, 2, kind);
  return kind;
}

export function paintSquare(ds: DataSegment): number {
  const square = squareAddress(ds).at;
  const value = (readBytes(ds, square) & OCCUPIED) | ds.read(GROUP, 2);
  ds.write(square, 1, value & BYTE);
  return refresh(ds);
}

export function fillBytes(ds: DataSegment, destination: number, value: number, count: number): number {
  for (let k = 0; k < count; k++) ds.write(destination + k, 1, value & BYTE);
  return destination;
}

function drawRow(ds: DataSegment): void {
  ds.write(CURSOR_Y, 2, (ds.read(VIEW_Y, 2) + ds.read(ROW_OFFSET, 2)) & WORD);
  const left = ds.read(VIEW_X, 2);
  ds.write(CURSOR_X, 2, left);
  const right = (left + VIEW_WIDTH) & WORD;
  while (signed(ds.read(CURSOR_X, 2)) < signed(right)) {
    drawSquare(ds);
    ds.write(CURSOR_X, 2, (ds.read(CURSOR_X, 2) + 1) & WORD);
  }
}

export function centerView(ds: DataSegment): number {
  for (const axis of [2, 0]) {
    let value = (ds.read(CURSOR_X + axis, 2) - ds.read(VIEW_MARGINS + axis, 2)) & WORD;
    if (signed(value) < 0) value = 0;
    else value = Math.min(value, ds.read(VIEW_LIMITS + axis, 2));
    if ((value & 1) !== 0) value = (value - 1) & WORD;
    ds.write(VIEW_X + axis, 2, value);
  }
  savePosition(ds);
  ds.write(VIEW_SCRATCH, 2, 0);
  ds.write(ROW_OFFSET, 2, 0);
  for (let row = 0; row < VIEW_HEIGHT; row++) {
    drawRow(ds);
    ds.write(ROW_OFFSET, 2, (ds.read(ROW_OFFSET, 2) + 1) & WORD);
  }
  return restorePosition(ds);
}

export function payAmount(ds: DataSegment, who: number, top: number, amount: number): number {
  const record = (signed(who) * RECORD_SIZE + PARTY_RECORDS) & WORD;
  const coins = [0, 1, 2, 3].map((k) => readBytes(ds, record + COIN_BYTES + k));
  let owed = amount;
  for (let level = top; signed(level) >= 0; level = (level - 1) & WORD) {
    const held = coins[level];
    if (held >= signed(owed)) {
      coins[level] = (held - owed) & WORD;
      coins.forEach((coin, k) => ds.write(record + COIN_BYTES + k, 1, coin & BYTE));
      return 1;
    }
    owed = (owed - held) & WORD;
    coins[level] = 0;
    if (signed(owed) > MAX_CHANGE) return 0;
    owed = (signed(owed) * COIN_RATIO) & WORD;
  }
  return 0;
}

const COIN_KIND_COUNT = 4;
const COIN_START_MULTIPLIER = 1000;
const COIN_LIMIT = 250;
const COIN_DIVISOR = 10;
const RETURN_MINUS_ONE = 0xffff;

interface LongDivision {
  quotient: number;
  remainder: number;
}

function longDivide(dividend: number, divisor: number): LongDivision {
  if (divisor === 0 || dividend === 0) return { quotient: 0, remainder: 0 };
  const top = BigInt.asIntN(32, BigInt(dividend));
  const bottom = BigInt.asIntN(32, BigInt(divisor));
  const quotient = BigInt.asIntN(32, top / bottom);
  const remainder = BigInt.asIntN(32, top - quotient * bottom);
  return { quotient: Number(BigInt.asUintN(32, quotient)), remainder: Number(BigInt.asUintN(32, remainder)) };
}

export function giveCoins(ds: DataSegment, who: number, low: number, high: number): number {
  let carry = 0;
  let amount = (((high & WORD) << 16) | (low & WORD)) >>> 0;
  let multiplier = COIN_START_MULTIPLIER;
  for (let level = COIN_KIND_COUNT - 1; level >= 0; level--) {
    const address = (Math.imul(who & BYTE, RECORD_SIZE) + COIN_BYTES + level + PARTY_RECORDS) & WORD;
    const wide = ((signed(multiplier) < 0 ? WORD : 0) << 16) | (multiplier & WORD);
    const { quotient, remainder } = longDivide(amount, wide >>> 0);
    const coin = ds.read(address, 1);
    const total = (carry + coin + (quotient & WORD)) & WORD;
    if (signed(total) > COIN_LIMIT) {
      ds.write(address, 1, (COIN_LIMIT - total + coin + (quotient & WORD)) & BYTE);
      carry = COIN_LIMIT;
    } else {
      ds.write(address, 1, (coin + (quotient & WORD)) & BYTE);
      carry = total;
    }
    amount = remainder;
    multiplier = signed(Math.trunc(signed(multiplier) / COIN_DIVISOR)) & WORD;
  }
  return RETURN_MINUS_ONE;
}

function copyBytes(ds: DataSegment, segment: number, from: number, to: number, count: number): number {
  for (let k = 0; k < (count & WORD); k++) {
    const at = (from + k) & WORD;
    const value = segment === DATA_SEGMENT ? ds.read(at, 1) : ds.peek?.(segment, at);
    if (value === undefined) throw new ScriptError('A copy from another segment is left to the program');
    ds.write((to + k) & WORD, 1, value);
  }
  return 0;
}

export const PAIR_LIBRARY: ReadonlySet<string> = new Set(['lib_01423']);

export const ENGINE_LIBRARY: Record<string, (env: Environment, args: readonly number[]) => number> = {
  lib_00790: (ds) => removeObject(ds),
  lib_009d5: (ds) => stepCursor(ds),
  lib_00743: (ds) => placeObject(ds),
  lib_05568: (ds, args) => giveItem(ds, args[0], args[1]),
  lib_00843: (ds) => rebuildOccupants(ds),
  lib_008dd: (ds) => describeSquare(ds),
  lib_008c9: (ds) => paintSquare(ds),
  lib_01410: (ds, args) => fillBytes(ds, args[0], args[1], args[2]),
  lib_01154: (ds) => centerView(ds),
  lib_01276: (env, args) => drawGlyph(env, args[0], args[1], args[2]),
  lib_0fef4: () => 0,
  lib_012d0: (env, args) => requireDos(env).open(env, args[0]),
  lib_012e3: (env, args) => requireDos(env).close(env, args[0]),
  lib_012f3: (env, args) => requireDos(env).read(env, args[0], args[1], args[2]),
  lib_01423: (env, args) => requireDos(env).seek(env, args[0], args[1], args[2], args[3]),
  lib_01707: (env, args) => requireDos(env).deviceInfo(env, args[1]),
  lib_01309: (env) => requireDos(env).discard(env),
  lib_01346: (env) => requireDos(env).discard(env),
  lib_015bf: notProvided,
  lib_015d2: notProvided,
  lib_015df: notProvided,
  lib_016f3: notProvided,
  lib_016c8: notProvided,
  lib_00378: (ds) => drawSquare(ds),
  lib_0158c: (ds, args) => copyBytes(ds, args[0], args[1], args[2], args[3]),
  lib_01580: (_, args) => (args[1] ?? 0) & 0xffff,
  lib_01c30: (env, args) => fightResult(env, args[0]),
  lib_10355: (env) => chooseLeader(env),
  lib_189bd: () => reloadLevel(),
  lib_18cdc: (env) => renameLevelFiles(env),
  lib_066ec: (env, args) => callVideo(env, args[0]),
  lib_06196: (env, args) => setVideoMode(env, args[0]),
  lib_193ec: (ds, args) => payAmount(ds, args[0], args[1], args[2]),
  lib_100de: (ds, args) => giveCoins(ds, args[0], args[1], args[2]),
};
