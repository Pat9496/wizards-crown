import type { DosFiles } from './dosFiles.ts';
import type { Event } from '../../dungeonMachine.ts';
import type { DataSegment } from './library.ts';

export interface Environment extends DataSegment {
  emit(event: Event): void;
  key(): number;
  readonly dos?: DosFiles | undefined;
  staleWord?(below: number): number | undefined;
}

export class ScriptError extends Error {}

const BYTE = 0xff;
const WORD = 0xffff;

const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const WINDOW_WIDTH = 0x28;
const VIDEO_MODE = 0x20d8;
const MODE_MASK = 0x7f;
const MODE_FLAG = 0x80;
const DOS_ERROR = 0x59;
const DOS_FLAGS = 0x6d0b;
const DOS_FLAG_PENDING = 0x02;
const VIDEO_INTERRUPT = 0x10;
const SET_VIDEO_MODE = 4;
const PALETTE_CALL = 0x0b00;

const MESSAGE_BASE = 0xb000;
const MESSAGE_LIMIT = 60;
const TEXT_LIMIT = 500;

const RECORDS = 0x6df7;
const RECORD_SIZE = 0xa2;
const RECORD_STATUS = 0x1f;
const RECORD_KIND = 0x2c;
const PARTY_SIZE = 8;
const PARTY_MODE = 0x6df2;
const PARTY_MODE_ALL = 3;
const STATUS_ALL = 3;
const SELECTED = 0x6dea;
const LEADER = 0x6deb;
const DUNGEON_SELECTOR = 0x7311;
const SQUARE_SIZE = 0x32;
const SQUARE_FLAG = 0x7c83;
const FILE_NAME_B = 0x5768;
const FILE_NAME_C = 0x575e;
const FILE_LETTER = 0x63;
const STALE_WINDOW_ARGUMENT = 0x04c8;
const LEADER_LOCALS = 6;

const LIST_HEADING = 0x1429;
const LIST_SUBHEADING = 0x1441;
const LIST_SEPARATOR = 0x1460;
const LIST_NOTHING = 0x1463;
const LIST_BLANK = 0x146e;
const CHOOSE_PROMPT = 0x1401;
const CHOOSE_DEFAULT = 0x36b6;
const LEADER_PROMPT = 0x36d9;
const STATE_DEAD = 0x3790;
const STATE_FLAGGED = 0x3795;
const STATE_CLEAR = 0x379e;
const KIND_TEXT = [0x37a3, 0x37af, 0x37bb];

const RETURN_ERROR = 0x00f1;
const PRESS_ROW = 0x18;
const PRESS_COLUMN = 6;
const PRESS_TEXT = 0x18bd;
const RESULT_BOARD = 2;
const RESULT_QUICK = 5;

const KEY_LOWER_X = 0x78;
const KEY_UPPER_X = 0x58;
const KEY_LOWER_P = 0x70;
const KEY_UPPER_P = 0x50;
const KEY_LOWER_A = 0x61;
const KEY_LOWER_H = 0x68;
const KEY_UPPER_A = 0x41;
const KEY_UPPER_H = 0x48;
const KEY_ONE = 0x31;
const KEY_NINE = 0x39;
const KEY_ZERO = 0x30;
const PICKER_FLAG = 0x0f;
const PICKER_PAUSE = 14;

const signedByte = (value: number): number => (value << 24) >> 24;
const signed = (value: number): number => (value << 16) >> 16;

export function emitText(env: Environment, pointer: number): void {
  if (pointer > MESSAGE_BASE && pointer <= MESSAGE_BASE + MESSAGE_LIMIT) {
    env.emit({ kind: 'message', index: pointer - MESSAGE_BASE });
    return;
  }
  let text = '';
  for (let at = pointer, n = 0; n < TEXT_LIMIT; at++, n++) {
    const byte = env.read(at & WORD, 1) & 0x7f;
    if (byte === 0) break;
    text += String.fromCharCode(byte);
  }
  env.emit({ kind: 'text', text });
}

export function placeText(env: Environment, row: number, column: number): void {
  env.write(WINDOW_ROW, 2, row);
  env.write(WINDOW_COLUMN, 2, column);
}

function putGlyph(env: Environment): void {
  const column = (env.read(WINDOW_COLUMN, 2) + 1) & WORD;
  env.write(WINDOW_COLUMN, 2, column);
  if (column === WINDOW_WIDTH) {
    env.write(WINDOW_COLUMN, 2, 0);
    env.write(WINDOW_ROW, 2, (env.read(WINDOW_ROW, 2) + 1) & WORD);
  }
}

export function callVideo(env: Environment, ax: number): number {
  env.emit({ kind: 'interrupt', number: VIDEO_INTERRUPT });
  return ax & WORD;
}

export function setVideoMode(env: Environment, mode: number): number {
  const current = env.read(VIDEO_MODE, 2);
  if (current === (mode & WORD)) return current;
  const value = mode & MODE_MASK;
  env.write(VIDEO_MODE, 2, value);
  const index = value - 1;
  if (index < 0 || index >= 4) return value;
  return callVideo(env, PALETTE_CALL);
}

export function clearWindow(env: Environment, mode: number): number {
  callVideo(env, SET_VIDEO_MODE);
  env.write(WINDOW_COLUMN, 2, 0);
  env.write(WINDOW_ROW, 2, 0);
  return setVideoMode(env, (mode | MODE_FLAG) & WORD);
}

function recordStatus(env: Environment, who: number): number {
  return env.read((RECORDS + RECORD_STATUS + who * RECORD_SIZE) & WORD, 1);
}

function describeStatus(env: Environment, who: number): void {
  if (recordStatus(env, who) === STATUS_ALL) emitText(env, STATE_DEAD);
  else if (env.read((SQUARE_FLAG + who * SQUARE_SIZE) & WORD, 1) > 0) emitText(env, STATE_FLAGGED);
  else emitText(env, STATE_CLEAR);
}

function describeKind(env: Environment, who: number): void {
  const kind = env.read((RECORDS + RECORD_KIND + who * RECORD_SIZE) & WORD, 1);
  if (kind < KIND_TEXT.length) emitText(env, KIND_TEXT[kind]);
}

function matchesStatus(env: Environment, who: number, wanted: number): boolean {
  const status = recordStatus(env, who);
  if (status === (wanted & BYTE)) return true;
  return status === STATUS_ALL && env.read(PARTY_MODE, 1) === PARTY_MODE_ALL;
}

export function listParty(env: Environment, skip: number, flag: number): number {
  let letter = KEY_LOWER_A;
  let count = 0;
  placeText(env, 1, 0);
  emitText(env, LIST_HEADING);
  placeText(env, 2, 0);
  emitText(env, LIST_SUBHEADING);
  for (let who = 0; who < PARTY_SIZE; who++, letter = (letter + 1) & BYTE) {
    if ((skip & WORD) === who || !matchesStatus(env, who, flag)) continue;
    placeText(env, who + 4, 0);
    putGlyph(env);
    emitText(env, LIST_SEPARATOR);
    emitText(env, RECORDS + who * RECORD_SIZE);
    placeText(env, who + 4, 0x18);
    if ((flag & BYTE) === 1) {
      if (env.read(PARTY_MODE, 1) === PARTY_MODE_ALL) describeStatus(env, who);
      else if (env.read(DUNGEON_SELECTOR, 1) !== 0) describeKind(env, who);
      else emitText(env, LIST_NOTHING);
    } else emitText(env, LIST_BLANK);
    count++;
  }
  return count & WORD;
}

export function chooseMember(env: Environment, who: number, text: number, wanted: number): number {
  let result = WORD;
  if ((text & WORD) === 0) {
    placeText(env, 0x18, 2);
    emitText(env, CHOOSE_PROMPT);
  } else {
    placeText(env, 0x17, 0);
    emitText(env, text);
  }
  for (;;) {
    const key = env.key() & BYTE;
    if (key === KEY_LOWER_X || key === KEY_UPPER_X) return WORD;
    if ((who & BYTE) === PICKER_FLAG && (key === KEY_LOWER_P || key === KEY_UPPER_P)) return PICKER_PAUSE;
    if (key >= KEY_LOWER_A && key <= KEY_LOWER_H) result = key - KEY_LOWER_A;
    else if (key >= KEY_UPPER_A && key <= KEY_UPPER_H) result = key - KEY_UPPER_A;
    if (signed(result) < 0) continue;
    if (result === (signedByte(who) & WORD)) continue;
    if (matchesStatus(env, result, wanted)) return result;
  }
}

export function chooseLeader(env: Environment): number {
  const stale = env.staleWord?.(LEADER_LOCALS) ?? STALE_WINDOW_ARGUMENT;
  clearWindow(env, stale);
  listParty(env, PARTY_SIZE, 1);
  let chosen: number;
  do chosen = chooseMember(env, PARTY_SIZE, CHOOSE_DEFAULT, 1);
  while (chosen === WORD);
  env.write(SELECTED, 1, chosen & BYTE);
  clearWindow(env, stale);
  emitText(env, LEADER_PROMPT);
  let key: number;
  do key = env.key() & BYTE;
  while (key < KEY_ONE || key > KEY_NINE);
  env.write(LEADER, 1, (key - KEY_ZERO) & BYTE);
  return key - KEY_ZERO;
}

export function pressAnyKey(env: Environment): number {
  placeText(env, PRESS_ROW, PRESS_COLUMN);
  emitText(env, PRESS_TEXT);
  return env.key() & BYTE;
}

export function fightResult(env: Environment, at: number, quick?: (argument: number) => number): number {
  const kind = env.read(at & WORD, 1);
  if (kind === 0) return 0;
  if (kind === RESULT_QUICK && quick) return quick((at + 1) & WORD);
  if (kind === RESULT_BOARD || kind === RESULT_QUICK) throw new ScriptError('A fight result that runs a fight is left to the host');
  env.emit({ kind: 'clear' });
  emitText(env, RETURN_ERROR);
  return pressAnyKey(env);
}

export function renameLevelFiles(env: Environment): number {
  env.write(FILE_NAME_B, 1, FILE_LETTER);
  env.write(FILE_NAME_C, 1, FILE_LETTER);
  if ((env.read(DOS_FLAGS, 1) & DOS_FLAG_PENDING) !== 0) throw new ScriptError('A pending DOS error is not provided');
  env.write(DOS_ERROR, 2, 0);
  return 0;
}

export function reloadLevel(): number {
  throw new ScriptError('Loading the level after a won fight is left to the host');
}
