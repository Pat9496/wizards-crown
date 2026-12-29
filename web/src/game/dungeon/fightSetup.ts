import { clearWindow, emitText, placeText, pressAnyKey, ScriptError } from './routines/screens.ts';
import { fillBytes } from './routines/library.ts';
import type { LossEnvironment } from './fightEnd.ts';

const BYTE = 0xff;
const WORD = 0xffff;

const FIGHTERS = 0x7c58;
const FIGHTER_SIZE = 0x32;
const FIGHTER_COUNT = 0x20;
const FIGHTER_TABLE_BYTES = 0x640;
const FIRST_MONSTER_SLOT = 8;
const MONSTER_TABLE_POINTER = 0x7c56;
const MONSTER_TABLE_BYTES = 0xe0;
const MONSTER_RECORD_SIZE = 0x38;
const MONSTER_NAME_FLAG = 0x19;
const GROUP_SLOTS = 4;
const POSITION_ROWS = 0x18;
const PARTY_SIZE = 8;
const RECORDS = 0x6df7;
const RECORD_SIZE = 0xa2;
const RECORD_STATUS = 0x1f;
const RECORD_SQUARE_X = 0x4f;
const RECORD_SQUARE_Y = 0x50;
const RECORD_FACING = 0x51;
const STATUS_ACTIVE = 1;
const PARTY_FIGHTER_BASE = 0x80;
const FIGHTER_SQUARE_X = 1;
const FIGHTER_SQUARE_Y = 2;
const FIGHTER_STATE = 3;
const FIGHTER_STATE_READY = 3;
const FIGHTER_FACING = 0x2e;
const FIGHTER_SPREAD = 3;
const DUNGEON_SELECTOR = 0x7311;
const ENTRY_MARK = 0x226e;
const ENTRY_MARK_VALUE = 0x20;
const ERROR_FLAG = 0x8c67;
const DOS_ERROR = 0x59;
const DOS_FLAGS = 0x6d0b;
const DOS_FLAG_PENDING = 0x02;
const NAME_TABLE = 0x117;
const NAME_TABLE_STRIDE = 0x12;
const NAME_TABLE_COUNT = 0x1e;
const GROUP_KINDS = 0x82cf;
const GROUP_SIZES = 0x82cb;
const RESULT = 0x82ca;
const RESULT_BYTES = 9;
const RESULT_BOARD_PENDING = 0xff;
const RESULT_QUICK = 5;
const RESULT_BOARD = 2;
const FILE_NAME = 0x4cf4;
const FILE_NAME_LIMIT = 80;
const MISSING_ALLOCATION_TEXT = 0x4cc6;
const LIST_HEADING_TEXT = 0x4cd2;
const QUESTION_TEXT = 0x4d00;
const QUESTION_ROW = 10;
const QUESTION_COLUMN = 2;
const LIST_FIRST_ROW = 2;

export interface SetupFiles {
  open(name: string): Uint8Array | undefined;
}

export interface SetupEnvironment extends LossEnvironment {
  ask(): boolean;
  allocate(size: number): number;
  files: SetupFiles;
}

export interface Setup {
  ax: number;
  board: boolean;
}

function fileName(env: SetupEnvironment): string {
  let name = '';
  for (let k = 0; k < FILE_NAME_LIMIT; k++) {
    const byte = env.read((FILE_NAME + k) & WORD, 1);
    if (byte === 0) break;
    name += String.fromCharCode(byte);
  }
  return name
    .toLowerCase()
    .replace(/^.*[\\/]/, '')
    .replace(/\.$/, '');
}

function readRecord(env: SetupEnvironment, data: Uint8Array, number: number, destination: number): void {
  const position = Math.imul(number, MONSTER_RECORD_SIZE);
  env.write(ERROR_FLAG, 1, 0);
  env.write(DOS_ERROR, 2, 0);
  const count = Math.min(MONSTER_RECORD_SIZE, Math.max(0, data.length - position));
  for (let k = 0; k < count; k++) env.write((destination + k) & WORD, 1, data[position + k]);
  env.write(DOS_ERROR, 2, 0);
  if (count !== MONSTER_RECORD_SIZE) throw new ScriptError('The program would retry a short monster record read for ever');
}

export function fightSetup(env: SetupEnvironment, group: number, positions: number): Setup {
  env.write(ENTRY_MARK, 1, ENTRY_MARK_VALUE);
  clearWindow(env, 1);
  for (let k = 0; k < NAME_TABLE_COUNT; k++)
    if (env.read((Math.imul(k, NAME_TABLE_STRIDE) + NAME_TABLE) & WORD, 1) === 0)
      throw new ScriptError('Printing a number is left to the host');
  fillBytes(env, FIGHTERS, 0, FIGHTER_TABLE_BYTES);
  const table = env.allocate(MONSTER_TABLE_BYTES) & WORD;
  env.write(MONSTER_TABLE_POINTER, 2, table);
  if (table === 0) {
    emitText(env, MISSING_ALLOCATION_TEXT);
    pressAnyKey(env);
  }
  emitText(env, LIST_HEADING_TEXT);
  for (let k = 0; k < RESULT_BYTES; k++) env.write((RESULT + k) & WORD, 1, RESULT_BOARD_PENDING);
  const dungeon = env.read(DUNGEON_SELECTOR, 1) !== 0;
  for (let who = 0; who < PARTY_SIZE; who++) {
    const record = Math.imul(who, RECORD_SIZE) & WORD;
    if ((env.read((record + RECORDS + RECORD_STATUS) & WORD, 1) & BYTE) !== STATUS_ACTIVE) continue;
    const fighter = Math.imul(who, FIGHTER_SIZE) & WORD;
    env.write((fighter + FIGHTERS) & WORD, 1, (who + PARTY_FIGHTER_BASE) & BYTE);
    env.write((fighter + FIGHTERS + FIGHTER_STATE) & WORD, 1, FIGHTER_STATE_READY);
    if (!dungeon) continue;
    env.write((fighter + FIGHTERS + FIGHTER_SQUARE_X) & WORD, 1, env.read((record + RECORDS + RECORD_SQUARE_X) & WORD, 1));
    env.write((fighter + FIGHTERS + FIGHTER_SQUARE_Y) & WORD, 1, env.read((record + RECORDS + RECORD_SQUARE_Y) & WORD, 1));
    env.write((fighter + FIGHTERS + FIGHTER_FACING) & WORD, 1, env.read((record + RECORDS + RECORD_FACING) & WORD, 1));
  }
  if (!dungeon) throw new ScriptError('An outdoor fight reads its group into a stack buffer and is left to the program');
  const kinds = new Array<number>(GROUP_SLOTS).fill(BYTE);
  const counts = new Array<number>(GROUP_SLOTS).fill(BYTE);
  let listed = 0;
  for (let k = 0; k < GROUP_SLOTS; k++) {
    const kind = env.read((group + GROUP_SLOTS - 1 - k) & WORD, 1);
    if ((kind & 0x80) !== 0) continue;
    kinds[listed] = kind;
    counts[listed] = env.read((group + 2 * GROUP_SLOTS - 1 - k) & WORD, 1);
    listed++;
  }
  env.write(ERROR_FLAG, 1, 0);
  const name = fileName(env);
  const data = env.files.open(name);
  if (data === undefined) throw new ScriptError('The program would retry a missing monster file for ever');
  if ((env.read(DOS_FLAGS, 1) & DOS_FLAG_PENDING) !== 0) throw new ScriptError('A pending DOS error is not provided');
  env.write(DOS_ERROR, 2, 0);
  let slot = FIRST_MONSTER_SLOT;
  let row = LIST_FIRST_ROW;
  for (let k = 0; k < GROUP_SLOTS; k++) {
    const kind = kinds[k];
    if ((kind & 0x80) !== 0) break;
    const record = (table + Math.imul(k, MONSTER_RECORD_SIZE)) & WORD;
    readRecord(env, data, kind, record);
    if (env.read((record + MONSTER_NAME_FLAG) & WORD, 1) !== 0) {
      placeText(env, row, 0);
      row++;
      emitText(env, record);
    }
    env.write((GROUP_KINDS + k) & WORD, 1, k);
    const size = counts[k];
    env.write((GROUP_SIZES + k) & WORD, 1, size);
    for (let member = 0; member < size; member++) {
      if (slot < FIGHTER_COUNT) {
        const entry = (Math.imul(slot, FIGHTER_SIZE) + FIGHTERS) & WORD;
        env.write(entry, 1, k);
        env.write((entry + FIGHTER_STATE) & WORD, 1, FIGHTER_STATE_READY);
        const at = (positions + slot - FIRST_MONSTER_SLOT) & WORD;
        env.write((entry + FIGHTER_SQUARE_X) & WORD, 1, env.read(at, 1));
        env.write((entry + FIGHTER_SQUARE_Y) & WORD, 1, env.read((at + POSITION_ROWS) & WORD, 1));
        env.write((entry + FIGHTER_FACING) & WORD, 1, (env.random(FIGHTER_SPREAD) << 1) & BYTE);
      }
      slot++;
    }
  }
  env.write(DOS_ERROR, 2, 0);
  placeText(env, QUESTION_ROW, QUESTION_COLUMN);
  emitText(env, QUESTION_TEXT);
  const answer = env.ask();
  env.emit({ kind: 'question', answer });
  if (answer) {
    env.write(RESULT, 1, RESULT_QUICK);
    return { ax: RESULT, board: false };
  }
  return { ax: RESULT, board: true };
}

export const SETUP_ENTRY = { segment: 0x12ae, offset: 8 } as const;
export const SETUP_BOARD_CALL = 0x12f34;

export function finishBoardSetup(env: Pick<SetupEnvironment, 'write'>): number {
  env.write(RESULT, 1, RESULT_BOARD);
  return RESULT;
}
