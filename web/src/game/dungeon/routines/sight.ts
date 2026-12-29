import { describeSquare, drawSquare, locate, type DataSegment } from './library.ts';
import { DATA_SEGMENT } from '../../dungeonMachine.ts';
import { ScriptError } from './screens.ts';

const WORD = 0xffff;
const BYTE = 0xff;
const SIGN = 0x8000;

const CURSOR_X = 0x78e4;
const CURSOR_Y = 0x78e6;
const SAVED_X = 0x7b00;
const SAVED_Y = 0x7b02;
const OCCUPANT_GROUPS = 0x78fa;
const OCCUPANT_CLEAR_SIZE = 0x200;
const OCCUPANT_LIST = 0x79fa;
const LIST_OFFSET = 0x80;
const LIST_LIMIT = 0x80;
const GROUP_SIZES = 0x226e;
const SIDE_MASKS = 0x220e;
const SLOPE_TABLE = 0x210d;
const TILE_MAP = 0x7b7a;
const KIND = 0x7b44;
const WALL_FLAGS = 0x2272;
const WALL_KINDS = 0x19;
const KIND_MASK = 0x3f;
const MAX_STEPS = 0x7f;
const STEP_BIT = 0x80;

const TURNS = 0x78d8;
const VIEW_SPAN = 0x78e2;
const WALK_X = 0x7b08;
const WALK_Y = 0x7b09;
const ACCUMULATOR = 0x7b0a;
const STRIDE = 0x7b0c;
const BACKWARDS = 0x7b0e;
const SLOT_MEMBERS = 0x7b10;
const FIRST_MEMBER = 0x7b12;
const SLOT_GROUPS = 0x7b14;
const LAST_GROUP = 0x7b16;
const FROM_X = 0x7b18;
const TO_X = 0x7b1a;
const FROM_Y = 0x7b1c;
const TO_Y = 0x7b1e;
const FOUND_COUNT = 0x7b22;
const GROUP = 0x7b24;
const ACCEPTED = 0x7b26;
const CELLS = 0x7b28;
const SPAN = 0x7b2a;
const BLOCKED = 0x7b2e;
const DISTANCE_X = 0x7b30;
const DISTANCE_Y = 0x7b32;
const LOW = 0x7b34;
const HIGH = 0x7b36;
const BUDGET = 0x7b38;
const HEIGHTS = 0x7b40;
const FACING = 0x7b46;
const SHAPE = 0x7b48;
const SIDES = 0x7b4a;
const SIDE_TURNS = 0x7b4c;
const CELL_LIMIT = 0x7b4e;
const REMAINING = 0x7b50;
const SWAPPED = 0x7b52;
const SQUARE = 0x7b66;
const MEMBER = 0x7b68;
const REVERSED = 0x7b6a;
const SCALE_NUMERATOR = 0x7b72;
const OFFSET = 0x7b74;
const SCALE_DENOMINATOR = 0x7b76;
const SCAN_FLAG = 0x7b8e;
const SCAN_INDEX = 0x7b90;
const OBJECT_STATE = 0x7b92;
const REMAINDER = 0x7b9a;

const word = (ds: DataSegment, at: number): number => ds.read(at & WORD, 2);
const byte = (ds: DataSegment, at: number): number => ds.read(at & WORD, 1);
const put = (ds: DataSegment, at: number, value: number): void => ds.write(at & WORD, 2, value & WORD);
const putByte = (ds: DataSegment, at: number, value: number): void => ds.write(at & WORD, 1, value & BYTE);
const signed = (value: number): number => (value << 16) >> 16;

function divide(high: number, low: number, divisor: number): { quotient: number; remainder: number } {
  if (divisor === 0) throw new ScriptError('Division by zero');
  const dividend = high * 0x10000 + low;
  const quotient = Math.trunc(dividend / divisor);
  return { quotient: quotient & WORD, remainder: (dividend - quotient * divisor) & WORD };
}

function clearLists(ds: DataSegment): void {
  for (let k = 0; k < OCCUPANT_CLEAR_SIZE; k++) putByte(ds, OCCUPANT_GROUPS + k, BYTE);
}

function savePosition(ds: DataSegment): void {
  put(ds, SAVED_X, word(ds, CURSOR_X));
  put(ds, SAVED_Y, word(ds, CURSOR_Y));
}

function restorePosition(ds: DataSegment): void {
  put(ds, CURSOR_X, word(ds, SAVED_X));
  put(ds, CURSOR_Y, word(ds, SAVED_Y));
}

function tileRecord(ds: DataSegment): number {
  return (word(ds, TILE_MAP) + (word(ds, KIND) << 2)) & WORD;
}

function loadEnds(ds: DataSegment): void {
  for (const slot of [2, 0]) {
    const member = word(ds, SLOT_MEMBERS + slot);
    put(ds, MEMBER, member);
    if (member === BYTE) {
      restorePosition(ds);
      put(ds, FROM_X + slot, word(ds, CURSOR_X));
      put(ds, FROM_Y + slot, word(ds, CURSOR_Y));
      put(ds, HEIGHTS + slot, 0);
      continue;
    }
    put(ds, GROUP, word(ds, SLOT_GROUPS + slot));
    const pointer = locate(ds);
    put(ds, FROM_X + slot, byte(ds, pointer));
    put(ds, FROM_Y + slot, byte(ds, pointer + 1));
    put(ds, HEIGHTS + slot, byte(ds, pointer + 3) & 0x7f);
  }
}

function loadHeights(ds: DataSegment): void {
  for (const slot of [2, 0]) {
    put(ds, CURSOR_X, word(ds, FROM_X + slot));
    put(ds, CURSOR_Y, word(ds, FROM_Y + slot));
    const kind = describeSquare(ds);
    const height = (kind & 0xff00) | byte(ds, tileRecord(ds) + 1);
    put(ds, LOW + slot, (word(ds, HEIGHTS + slot) + height) & WORD);
  }
  const first = word(ds, LOW);
  put(ds, VIEW_SPAN, first);
  const second = word(ds, HIGH);
  if (first < second) put(ds, REVERSED, 0);
  else {
    put(ds, HIGH, first);
    put(ds, LOW, second);
    put(ds, REVERSED, 1);
  }
  put(ds, SPAN, word(ds, HIGH) - word(ds, LOW));
}

function measure(ds: DataSegment): void {
  let across = (word(ds, TO_X) - word(ds, FROM_X)) & WORD;
  if ((across & SIGN) !== 0) across = -across & WORD;
  put(ds, DISTANCE_X, across);
  let down = (word(ds, TO_Y) - word(ds, FROM_Y)) & WORD;
  if ((down & SIGN) !== 0) down = -down & WORD;
  put(ds, DISTANCE_Y, down);
}

function slope(ds: DataSegment): number {
  put(ds, SWAPPED, 0);
  let ax = word(ds, SCALE_NUMERATOR);
  if (ax >= word(ds, SCALE_DENOMINATOR)) {
    put(ds, SWAPPED, 1);
    const other = word(ds, SCALE_DENOMINATOR);
    put(ds, SCALE_DENOMINATOR, ax);
    ax = other;
    put(ds, SCALE_NUMERATOR, ax);
  }
  const cx = word(ds, SCALE_DENOMINATOR);
  const product = ax * STEP_BIT;
  const result = divide(Math.floor(product / 0x10000), product & WORD, cx);
  let index = result.quotient;
  if (result.remainder !== 0) {
    const half = word(ds, SCALE_NUMERATOR) >>> 1;
    put(ds, SCALE_NUMERATOR, half);
    if (!(result.remainder < half)) index = (index + 1) & WORD;
  }
  const near = byte(ds, SLOPE_TABLE + index);
  const far = byte(ds, SLOPE_TABLE + index + STEP_BIT);
  if (word(ds, SWAPPED) === 0) {
    putByte(ds, STRIDE, near);
    putByte(ds, STRIDE + 1, far);
  } else {
    putByte(ds, STRIDE, far);
    putByte(ds, STRIDE + 1, near);
  }
  return cx;
}

function aim(ds: DataSegment, cx: number): number {
  put(ds, BLOCKED, BYTE);
  if (word(ds, FROM_X) === word(ds, TO_X) && word(ds, FROM_Y) === word(ds, TO_Y)) {
    put(ds, CELLS, 0);
    put(ds, BLOCKED, 0);
    return cx;
  }
  putByte(ds, ACCUMULATOR, STEP_BIT);
  putByte(ds, ACCUMULATOR + 1, STEP_BIT);
  putByte(ds, BACKWARDS, 0);
  putByte(ds, BACKWARDS + 1, 0);
  if (!(word(ds, TO_X) > word(ds, FROM_X))) putByte(ds, BACKWARDS, 1);
  if (!(word(ds, TO_Y) > word(ds, FROM_Y))) putByte(ds, BACKWARDS + 1, 1);
  if (word(ds, DISTANCE_X) === 0) {
    put(ds, STRIDE, 0xff00);
    return cx;
  }
  if (word(ds, DISTANCE_Y) === 0) {
    put(ds, STRIDE, 0x00ff);
    return cx;
  }
  put(ds, SCALE_NUMERATOR, word(ds, DISTANCE_Y));
  put(ds, SCALE_DENOMINATOR, word(ds, DISTANCE_X));
  return slope(ds);
}

function sectors(ds: DataSegment): void {
  let mask = 0;
  const across = word(ds, DISTANCE_X);
  const down = word(ds, DISTANCE_Y);
  const difference = (across - down) & WORD;
  if ((difference & SIGN) !== 0) mask |= 2;
  else if (difference !== 0) mask |= 1;
  if (across !== 0) mask |= byte(ds, BACKWARDS) === 0 ? 4 : 8;
  if (down !== 0) mask |= byte(ds, BACKWARDS + 1) === 0 ? 0x10 : 0x20;
  if ((mask & byte(ds, word(ds, FACING) + SIDE_MASKS)) !== 0) put(ds, SIDES, word(ds, SIDES) + 1);
}

function checkSides(ds: DataSegment): void {
  put(ds, SIDES, 0);
  put(ds, SIDE_TURNS, 0);
  if (((word(ds, SHAPE) - MAX_STEPS) & SIGN) === 0) return;
  if (word(ds, SQUARE) !== 0) return;
  sectors(ds);
  if (word(ds, SHAPE) === 0) return;
  if (word(ds, SIDES) === 0) return;
  let ax = word(ds, FACING);
  ax = (ax & 0xff00) | ((ax - 1) & 7);
  put(ds, FACING, ax);
  sectors(ds);
  ax = (ax + 2) & WORD;
  ax = (ax & 0xff00) | (ax & 7);
  put(ds, FACING, ax);
  sectors(ds);
  ax = (ax & 0xff00) | ((ax - 1) & 7);
  put(ds, FACING, ax);
  if (word(ds, SIDES) === 3) return;
  put(ds, SIDES, 0);
  put(ds, SIDE_TURNS, word(ds, SIDE_TURNS) + 1);
  put(ds, SQUARE, word(ds, SQUARE) + 1);
}

function advance(ds: DataSegment, axis: number): void {
  const sum = byte(ds, ACCUMULATOR + axis) + byte(ds, STRIDE + axis);
  putByte(ds, ACCUMULATOR + axis, sum);
  if (sum <= BYTE) return;
  const walk = WALK_X + axis;
  putByte(ds, walk, byte(ds, BACKWARDS + axis) === 0 ? byte(ds, walk) + 1 : byte(ds, walk) - 1);
}

function trace(ds: DataSegment): void {
  put(ds, SCAN_FLAG, 0);
  put(ds, CELLS, 0);
  putByte(ds, WALK_X, word(ds, FROM_X));
  let ax = word(ds, FROM_Y);
  putByte(ds, WALK_Y, ax);
  for (;;) {
    ax = (ax & 0xff00) | byte(ds, WALK_X);
    if (ax === word(ds, TO_X)) {
      ax = (ax & 0xff00) | byte(ds, WALK_Y);
      if (ax === word(ds, TO_Y)) return;
    }
    advance(ds, 1);
    advance(ds, 0);
    if (word(ds, SCAN_FLAG) !== 0) {
      ax = (ax & 0xff00) | byte(ds, WALK_X);
      put(ds, CURSOR_X, ax);
      ax = (ax & 0xff00) | byte(ds, WALK_Y);
      put(ds, CURSOR_Y, ax);
      ax = describeSquare(ds) & KIND_MASK;
      if (!(ax < WALL_KINDS) && byte(ds, ax + WALL_FLAGS) !== 0) return;
    }
    const cells = word(ds, CELLS);
    ax = (ax & 0xff00) | byte(ds, WALK_X);
    putByte(ds, OCCUPANT_GROUPS + cells, ax);
    ax = (ax & 0xff00) | byte(ds, WALK_Y);
    putByte(ds, OCCUPANT_GROUPS + LIST_OFFSET + cells, ax);
    put(ds, CELLS, cells + 1);
    if (((cells + 1) & WORD) === word(ds, CELL_LIMIT)) return;
  }
}

function swapEnds(ds: DataSegment): void {
  for (const slot of [0, 4]) {
    const first = word(ds, FROM_X + slot);
    put(ds, FROM_X + slot, word(ds, TO_X + slot));
    put(ds, TO_X + slot, first);
  }
  const reversed = word(ds, REVERSED) ^ 1;
  put(ds, REVERSED, reversed);
  put(ds, VIEW_SPAN, word(ds, reversed === 0 ? LOW : HIGH));
  put(ds, FACING, (word(ds, FACING) + 4) & 7);
}

export function canSee(ds: DataSegment): void {
  loadEnds(ds);
  let cx = 0;
  put(ds, REMAINING, word(ds, TURNS));
  loadHeights(ds);
  put(ds, SQUARE, 0);
  for (;;) {
    measure(ds);
    cx = aim(ds, cx);
    if (word(ds, BLOCKED) === 0) return;
    put(ds, BLOCKED, 0);
    checkSides(ds);
    if (word(ds, SIDES) !== 0) {
      put(ds, BLOCKED, word(ds, BLOCKED) + 1);
      put(ds, CELLS, BYTE);
      return;
    }
    trace(ds);
    const count = word(ds, CELLS);
    if (signed(count) > MAX_STEPS) {
      put(ds, BLOCKED, word(ds, BLOCKED) + 1);
      return;
    }
    if (count === 0) return;
    if (!(count < word(ds, CELL_LIMIT))) {
      put(ds, BLOCKED, word(ds, BLOCKED) + 1);
      return;
    }
    put(ds, SCAN_INDEX, WORD);
    put(ds, BUDGET, word(ds, ACCEPTED));
    let again = false;
    while (!again) {
      const index = (word(ds, SCAN_INDEX) + 1) & WORD;
      put(ds, SCAN_INDEX, index);
      if ((index & STEP_BIT) !== 0) {
        put(ds, BLOCKED, word(ds, BLOCKED) + 1);
        return;
      }
      if (((index + 1) & WORD) === word(ds, CELLS)) {
        const left = (word(ds, REMAINING) - 1) & WORD;
        put(ds, REMAINING, left);
        if ((left & SIGN) !== 0) {
          if (word(ds, TURNS) !== 0) swapEnds(ds);
          return;
        }
        swapEnds(ds);
        again = true;
        continue;
      }
      put(ds, CURSOR_X, byte(ds, OCCUPANT_GROUPS + index));
      put(ds, CURSOR_Y, byte(ds, OCCUPANT_GROUPS + LIST_OFFSET + index));
      describeSquare(ds);
      const record = tileRecord(ds);
      let counter = (cx & 0xff00) | byte(ds, record);
      if (byte(ds, SQUARE) >= MAX_STEPS) counter = (counter + 6) & WORD;
      const low = word(ds, LOW) & BYTE;
      put(ds, SQUARE, counter);
      if (low >= (counter & BYTE)) continue;
      const next = (word(ds, SCAN_INDEX) + 1) & WORD;
      const span = word(ds, SPAN);
      const divisor = word(ds, CELLS);
      const product = next * span;
      const result = divide(Math.floor(product / 0x10000), product & WORD, divisor);
      cx = divisor;
      put(ds, REMAINDER, result.remainder);
      put(ds, OFFSET, result.quotient);
      const rolled = ((result.remainder << 1) | (result.remainder >>> 15)) & WORD;
      if (rolled === cx) {
        if (word(ds, REVERSED) !== 0) put(ds, OFFSET, word(ds, OFFSET) + 1);
      } else if (rolled > cx) put(ds, OFFSET, word(ds, OFFSET) + 1);
      if (word(ds, REVERSED) === 0) put(ds, OFFSET, word(ds, OFFSET) + word(ds, VIEW_SPAN));
      else put(ds, OFFSET, word(ds, VIEW_SPAN) - word(ds, OFFSET));
      if (!((word(ds, OFFSET) & BYTE) < byte(ds, SQUARE))) continue;
      const cost = byte(ds, record + 2) + 1;
      const budget = byte(ds, BUDGET);
      putByte(ds, BUDGET, budget - cost);
      if (!(budget < cost)) continue;
      if (word(ds, TURNS) !== 0 && word(ds, REMAINING) === 0) swapEnds(ds);
      put(ds, BLOCKED, word(ds, BLOCKED) + 1);
      return;
    }
  }
}

function sortSeen(ds: DataSegment): number {
  const count = word(ds, FOUND_COUNT);
  let ax = count;
  const first = OCCUPANT_LIST + 1;
  for (let remaining = count; remaining > 1; remaining--) {
    for (let step = 1; step < remaining; step++) {
      const earlier = first + step - 1;
      const later = earlier + 1;
      ax = (ax & 0xff00) | byte(ds, later + LIST_OFFSET);
      if (byte(ds, later + LIST_OFFSET) < byte(ds, earlier + LIST_OFFSET)) {
        const key = byte(ds, later + LIST_OFFSET);
        putByte(ds, later + LIST_OFFSET, byte(ds, earlier + LIST_OFFSET));
        putByte(ds, earlier + LIST_OFFSET, key);
        const member = byte(ds, earlier);
        putByte(ds, earlier, byte(ds, later));
        putByte(ds, later, member);
        ax = (ax & 0xff00) | member;
      }
    }
  }
  return ax;
}

export function listSeen(ds: DataSegment): number {
  clearLists(ds);
  savePosition(ds);
  put(ds, FOUND_COUNT, 0);
  put(ds, FIRST_MEMBER, (byte(ds, GROUP_SIZES + word(ds, LAST_GROUP)) - 1) & WORD);
  for (;;) {
    put(ds, MEMBER, word(ds, FIRST_MEMBER));
    put(ds, GROUP, word(ds, LAST_GROUP));
    const pointer = locate(ds);
    if (byte(ds, pointer) !== BYTE) {
      canSee(ds);
      if (word(ds, BLOCKED) === 0) {
        const count = (word(ds, FOUND_COUNT) + 1) & WORD;
        put(ds, FOUND_COUNT, count);
        if (count === LIST_LIMIT) {
          put(ds, FOUND_COUNT, count - 1);
          break;
        }
        putByte(ds, OCCUPANT_LIST + count, word(ds, FIRST_MEMBER));
        putByte(ds, OCCUPANT_LIST + count + LIST_OFFSET, word(ds, CELLS));
        if (signed(word(ds, OBJECT_STATE)) > MAX_STEPS) break;
      }
    }
    put(ds, FIRST_MEMBER, word(ds, FIRST_MEMBER) - 1);
    if ((word(ds, FIRST_MEMBER) & BYTE) === BYTE) break;
  }
  putByte(ds, OCCUPANT_LIST, word(ds, FOUND_COUNT));
  return sortSeen(ds);
}

const VIEW_X = 0x78ee;
const VIEW_Y = 0x78f0;
const VIEW_COLUMN_CELLS = 10;
const OCCUPANT_FILL_BYTES = 0x100;
const VIDEO_SEGMENT = 0xb800;

function drawColumn(ds: DataSegment, shift: number): number {
  put(ds, CURSOR_X, word(ds, VIEW_X) + shift);
  put(ds, CURSOR_Y, word(ds, VIEW_Y));
  let ax = 0;
  for (let k = 0; k < VIEW_COLUMN_CELLS; k++) {
    ax = drawSquare(ds);
    put(ds, CURSOR_Y, word(ds, CURSOR_Y) + 1);
  }
  return ax;
}

function advanceBy(ds: DataSegment, axis: number, ax: number): number {
  const sum = byte(ds, ACCUMULATOR + axis) + byte(ds, STRIDE + axis);
  putByte(ds, ACCUMULATOR + axis, sum);
  if (sum > BYTE) {
    const walk = WALK_X + axis;
    putByte(ds, walk, byte(ds, BACKWARDS + axis) === 0 ? byte(ds, walk) + 1 : byte(ds, walk) - 1);
  }
  return (ax & 0xff00) | (sum & BYTE);
}

function slopeValue(ds: DataSegment): number {
  slope(ds);
  return byte(ds, STRIDE + 1);
}

function clearOccupants(ds: DataSegment): number {
  for (let k = 0; k < OCCUPANT_FILL_BYTES; k++) putByte(ds, OCCUPANT_GROUPS + k, BYTE);
  return WORD;
}

function copyOut(ds: DataSegment, segment: number, to: number, from: number, count: number): number {
  for (let k = 0; k < (count & WORD); k++) {
    const value = byte(ds, from + k);
    if (segment === DATA_SEGMENT) putByte(ds, to + k, value);
    else if (segment === VIDEO_SEGMENT) ds.paint?.((to + k) & WORD, value);
    else if (!ds.poke?.(segment, to + k, value)) throw new ScriptError('A copy to another segment is left to the program');
  }
  return 0;
}

const BANK = 0x2000;
const SCROLL_SIZE = 0x7b62;
const SCROLL_LAST = 0x18fe;
const SCROLL_ROWS = 0x50;
const ROW_BYTES = 0x50;
const ROW_WORDS = 0x28;
const SCREEN_WORDS = 0x0c80;
const SCROLL_UNIT = 0x140;
const SHIFT_BITS = 16;

function screenWord(ds: DataSegment, at: number): number {
  const low = ds.peek?.(VIDEO_SEGMENT, at & WORD);
  const high = ds.peek?.(VIDEO_SEGMENT, (at + 1) & WORD);
  if (low === undefined || high === undefined) throw new ScriptError('The screen memory is left to the program');
  return low | (high << 8);
}

function copyScreenWords(ds: DataSegment, from: number, to: number, count: number, backwards: boolean): void {
  const paint = ds.paint;
  if (!paint) throw new ScriptError('The screen memory is left to the program');
  const step = backwards ? -2 : 2;
  let source = from & WORD;
  let target = to & WORD;
  for (let left = count & WORD; left > 0; left--) {
    const value = screenWord(ds, source);
    paint(target, value & BYTE);
    paint((target + 1) & WORD, (value >> 8) & BYTE);
    source = (source + step) & WORD;
    target = (target + step) & WORD;
  }
}

function copyScreenBanks(ds: DataSegment, from: number, to: number, count: number, backwards: boolean): number {
  copyScreenWords(ds, from, to, count, backwards);
  copyScreenWords(ds, from + BANK, to + BANK, count, backwards);
  return VIDEO_SEGMENT;
}

function scrollUnits(ds: DataSegment): number {
  const count = word(ds, SCROLL_SIZE) & BYTE;
  return count >= SHIFT_BITS ? 0 : (SCROLL_UNIT << count) & WORD;
}

function scrollScreenDown(ds: DataSegment): number {
  const shifted = (word(ds, SCROLL_SIZE) << 2) & WORD;
  const words = (ROW_WORDS - (shifted >> 1)) & WORD;
  let target = SCROLL_LAST;
  let source = (target - shifted) & WORD;
  for (let row = 0; row < SCROLL_ROWS; row++) {
    copyScreenBanks(ds, source, target, words, true);
    target = (target - ROW_BYTES) & WORD;
    source = (source - ROW_BYTES) & WORD;
  }
  return VIDEO_SEGMENT;
}

function scrollScreenUp(ds: DataSegment): number {
  const shifted = (word(ds, SCROLL_SIZE) << 2) & WORD;
  const words = (ROW_WORDS - (shifted >> 1)) & WORD;
  let target = 0;
  let source = shifted;
  for (let row = 0; row < SCROLL_ROWS; row++) {
    copyScreenBanks(ds, source, target, words, false);
    target = (target + ROW_BYTES) & WORD;
    source = (source + ROW_BYTES) & WORD;
  }
  return VIDEO_SEGMENT;
}

function shiftScreenDown(ds: DataSegment): number {
  const units = scrollUnits(ds);
  return copyScreenBanks(ds, (SCROLL_LAST - units) & WORD, SCROLL_LAST, (SCREEN_WORDS - (units >> 1)) & WORD, true);
}

function shiftScreenUp(ds: DataSegment): number {
  const units = scrollUnits(ds);
  return copyScreenBanks(ds, units, 0, (SCREEN_WORDS - (units >> 1)) & WORD, false);
}

export const SIGHT_LIBRARY: Record<string, (ds: DataSegment, args: readonly number[]) => number> = {
  lib_00f0d: listSeen,
  lib_00c55: (ds) => {
    canSee(ds);
    return 0;
  },
  lib_00b2e: (ds, args) => advanceBy(ds, args[0] ?? 0, args[1] ?? 0),
  lib_01091: (ds) => slopeValue(ds),
  lib_011f0: (ds) => clearOccupants(ds),
  lib_01540: (ds, args) => copyOut(ds, args[0], args[1], args[2], args[3]),
  lib_01575: () => 0,
  lib_00507: shiftScreenDown,
  lib_00524: shiftScreenUp,
  lib_00540: scrollScreenDown,
  lib_00570: scrollScreenUp,
  lib_006ef: (ds, args) => drawColumn(ds, args[0] ?? 0),
};
