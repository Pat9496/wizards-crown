import { clearWindow, emitText, placeText, pressAnyKey, type Environment } from './routines/screens.ts';

const BYTE = 0xff;
const WORD = 0xffff;

const RECORDS = 0x6df7;
const RECORD_SIZE = 0xa2;
const GEAR_BITS = 0x23;
const COINS = 0x25;
const COIN_BYTES = 4;
const SLOTS = 0x52;
const SLOT_SIZE = 8;
const SLOT_COUNT = 10;
const SLOT_EQUIPPED = 7;
const SLOT_AMOUNT = 6;
const EMPTY = 0xff;
const EQUIPPED = 0x80;
const PARTY_SIZE = 8;

const LOSS_FLAG = 0x6df3;
const COUNTER_INDEX = 0x6de9;
const COUNTER_SOURCE = 0x6df6;
const COUNTERS = 0x7bed;

const OUTCOME_OVER = 0xff;
const OUTCOME_ROBBED = 1;
const OUTCOME_WAKE = 0;

const WAKE_ROW = 10;
const WAKE_COLUMN = 0;
const WAKE_TEXT = 0x5269;
const ROBBED_ROW = 10;
const ROBBED_COLUMN = 7;
const ROBBED_TEXT = 0x5291;
const OVER_ROW = 10;
const OVER_COLUMN = 0;
const OVER_TEXT = 0x52ac;
const OVER_NEXT_ROW = 11;
const OVER_NEXT_COLUMN = 0;
const OVER_NEXT_TEXT = 0x52d1;

const MINUS = 0x2d;
const PLUS = 0x2b;
const STATUS_MASK = 0x03;
const ARMOUR_FIRST = 0x1a;
const ARMOUR_LAST = 0x30;
const ARMOUR_CLEAR = 0xfb;
const SHIELD_FIRST = 0x33;
const SHIELD_LAST = 0x39;
const SHIELD_CLEAR = 0xf7;
const STEAL_CHANCE = 200;
const STEAL_FINE_FROM = 0x33;
const STEAL_FINE_CHANCE = 50;
const ROLL_LIMIT = 0xff;

export interface LossEnvironment extends Environment {
  random(most: number): number;
}

export interface Loss {
  ax: number;
  over: boolean;
}

const signed = (value: number): number => (value << 16) >> 16;

export function adjustStatus(env: Environment, pointer: number, operator: number, amount: number): number {
  let value = amount & BYTE;
  if (value === 0) return 1;
  const at = pointer & WORD;
  const mode = operator & BYTE;
  if (mode === MINUS) value = ((env.read(at, 1) & STATUS_MASK) - value) & BYTE;
  else if (mode === PLUS) value = (value + (env.read(at, 1) & STATUS_MASK)) & BYTE;
  switch (value) {
    case 0:
      env.write(at, 1, env.read(at, 1) & ~STATUS_MASK);
      return 1;
    case 1:
      env.write(at, 1, env.read(at, 1) | 1);
      env.write(at, 1, env.read(at, 1) & 0xfd);
      return 1;
    case 2:
      env.write(at, 1, env.read(at, 1) | 2);
      env.write(at, 1, env.read(at, 1) & 0xfe);
      return 1;
    case 3:
    case 4:
      return WORD;
    default:
      return value;
  }
}

function recordOffset(who: number): number {
  return Math.imul(who & WORD, RECORD_SIZE) & WORD;
}

export function dropItem(env: Environment, who: number, slot: number): number {
  const at = slot & WORD;
  if (env.read(at, 1) === EMPTY) return 0;
  if ((env.read((at + SLOT_EQUIPPED) & WORD, 1) & EQUIPPED) !== 0) {
    const bits = (recordOffset(who) + RECORDS + GEAR_BITS) & WORD;
    adjustStatus(env, bits, MINUS, env.read((at + SLOT_AMOUNT) & WORD, 1));
    const item = env.read(at, 1);
    if (item >= ARMOUR_FIRST && item <= ARMOUR_LAST) env.write(bits, 1, env.read(bits, 1) & ARMOUR_CLEAR);
    else if (item >= SHIELD_FIRST && item <= SHIELD_LAST) env.write(bits, 1, env.read(bits, 1) & SHIELD_CLEAR);
  }
  for (let k = 0; k < SLOT_SIZE; k++) env.write((at + k) & WORD, 1, EMPTY);
  return at;
}

export function robCharacter(env: LossEnvironment, who: number): number {
  for (let slot = 0; slot < SLOT_COUNT; slot++) {
    if (signed(env.random(ROLL_LIMIT)) >= STEAL_CHANCE) continue;
    const pointer = (recordOffset(who) + SLOTS + (slot << 3) + RECORDS) & WORD;
    if (env.read(pointer, 1) >= STEAL_FINE_FROM && signed(env.random(ROLL_LIMIT)) >= STEAL_FINE_CHANCE) continue;
    dropItem(env, who, pointer);
  }
  for (let k = 0; k < COIN_BYTES; k++) env.write((recordOffset(who) + COINS + k + RECORDS) & WORD, 1, 0);
  return 0;
}

export function partyLost(env: LossEnvironment): Loss {
  clearWindow(env, 1);
  env.write((COUNTERS + env.read(COUNTER_INDEX, 1)) & WORD, 1, env.read(COUNTER_SOURCE, 1));
  const outcome = env.read(LOSS_FLAG, 1);
  if (outcome === OUTCOME_OVER) {
    placeText(env, OVER_ROW, OVER_COLUMN);
    emitText(env, OVER_TEXT);
    placeText(env, OVER_NEXT_ROW, OVER_NEXT_COLUMN);
    emitText(env, OVER_NEXT_TEXT);
    return { ax: 0, over: true };
  }
  if (outcome === OUTCOME_ROBBED) {
    placeText(env, ROBBED_ROW, ROBBED_COLUMN);
    emitText(env, ROBBED_TEXT);
    for (let who = 0; who < PARTY_SIZE; who++) robCharacter(env, who);
    return { ax: pressAnyKey(env), over: false };
  }
  if (outcome === OUTCOME_WAKE) {
    placeText(env, WAKE_ROW, WAKE_COLUMN);
    emitText(env, WAKE_TEXT);
    return { ax: pressAnyKey(env), over: false };
  }
  return { ax: outcome, over: false };
}
