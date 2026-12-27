import { installDungeonTexts } from './dungeon/texts.ts';
import { Cpu, CpuError } from './cpu86.ts';
import { callFar, loadMachine } from './dosMachine.ts';

export const HOOK_ADDRESSES = {
  random: 0xfca1,
  message: 0x18104,
  messageText: 0x18167,
  clear: 0xfbdc,
  yesNo: 0x10051,
  saveState: 0x18c5b,
  saveMap: 0x18c86,
  reload: 0x18cb9,
  battle: 0x12ae8,
  afterBattle: 0x15ce6,
  interrupt: 0x1393,
  readKey: 0x6724,
  ticks: 0xfe8e,
  loadFile: 0x18e4e,
  loadShape: 0x18f4d,
  waitKey: 0x1b874,
  messagePair: 0x1812c,
  printString: 0x61fe,
} as const;

export const DATA_SEGMENT = 0x2225;
const DS = DATA_SEGMENT;
const HANDLER_TABLE = 0x5bea;
const HANDLER_ROW = 0x44;
const DUNGEON_SELECTOR = 0x7311;
const MAP_POINTER = 0x7b82;
const MAP_COPY = 0x8bc4;
const EXTRAS_POINTER = 0x8bc6;
const MAP_BUFFER = 0x8bc8;
const SETTINGS_POINTER = 0x8bd0;
const MESSAGES_POINTER = 0x8bd2;
const GRID_LIMIT_X = 0x2222;
const GRID_LIMIT_Y = 0x2224;
const PARTY_BASE = 0x6df7;
const PARTY_LEADER = 0x6deb;
const RECORD_SIZE = 162;
const STORY_AT = 0x7307;
const STORY_BYTES = 18;
const STORY_GAP = 7;
const COUNTERS_AT = 0x7bed;
const COUNTER_BYTES = 105;
const HEADER_MAP: readonly (readonly [number, number, number])[] = [
  [0, 0x6de0, 14],
  [15, 0x6def, 2],
  [18, 0x6df2, 5],
  [60, 0x7bed, 105],
  [316, 0x7307, 7],
  [324, 0x730f, 10],
  [400, 0x7319, 144],
];
const IN_USE = 31;
const OBJECT_INDEX = 0x7b68;
const OBJECT_CATEGORY = 0x7b24;
const PLACE_OBJECT = 0x0743;
const PARTY_SLOTS = 8;
const RECORD_COLUMN = 79;
const RECORD_ROW = 80;
const EMPTY_OBJECT = 0xff;
const COLUMN = 0x78e4;
const ROW = 0x78e6;
const EXTRAS_AT = 0xa000;
const MAP_AT = 0xa900;
const SETTINGS_AT = 0xad00;
const MESSAGES_AT = 0xb000;
const STACK_POINTER = 0x8000;
const STACK_LIMIT = 0x12;
const MESSAGE_LIMIT = 60;
const KEYBOARD_INTERRUPT = 0x16;
const DEFAULT_KEYS = [13, 0x61, 0x31, 0x78];
const RETURN_FLAGS = 0x0242;
const GROUP_SLOTS = 4;
const POSITION_SLOTS = 24;
const POSITION_ROWS = 0x18;
const DOS_INTERRUPT = 0x21;
const DOS_GET_DRIVE = 0x19;
const DOS_DELETE = 0x41;
const DOS_RENAME = 0x56;
const DOS_GET_DATE = 0x2a;
const DOS_GET_TIME = 0x2c;
const DOS_YEAR = 1986;
const DOS_MONTH = 1;
const DOS_DAY = 1;
const DOS_WEEKDAY = 3;
const DOS_HOUR = 12;
const DOS_MINUTE = 0;
const DOS_TICK = 25;
const BATTLE_RESULT = 0x82ca;
const DUNGEON_SELECTOR_CLEARED = 0;

export type Event =
  | { kind: 'message'; index: number }
  | { kind: 'text'; text: string }
  | { kind: 'clear' }
  | { kind: 'save' }
  | { kind: 'leave' }
  | { kind: 'camp' }
  | { kind: 'battle'; monsters: number[]; sizes: number[] }
  | { kind: 'ending' }
  | { kind: 'file'; at: number }
  | { kind: 'interrupt'; number: number }
  | { kind: 'question'; answer: boolean };

export interface BattlePositions {
  x: number[];
  y: number[];
}

export interface DungeonSetup {
  exe: Uint8Array;
  letter: number;
  map: Uint8Array;
  extras: Uint8Array;
  settings: Uint8Array;
  records: readonly Uint8Array[];
  header?: Uint8Array;
  random: (most: number) => number;
  ask: () => boolean;
  key?: (() => number) | undefined;
  battle?: (monsters: number[], sizes: number[], machine: DungeonMachine, positions: BattlePositions) => void;
}

export class DungeonMachine {
  readonly cpu: Cpu;
  readonly events: Event[] = [];
  private clock = 0;
  private keyCount = 0;
  private readonly defaultKey = (): number => DEFAULT_KEYS[this.keyCount++ % DEFAULT_KEYS.length];

  constructor(private readonly setup: DungeonSetup) {
    this.cpu = loadMachine(setup.exe);
    installDungeonTexts(setup.exe);
    this.cpu.r[4] = STACK_POINTER;
    const cpu = this.cpu;
    const poke = (offset: number, bytes: Uint8Array) => cpu.memory.set(bytes, cpu.physical(DS, offset));
    const word = (offset: number, value: number) => cpu.write16(DS, offset, value);
    poke(EXTRAS_AT, setup.extras);
    poke(MAP_AT, setup.map);
    poke(SETTINGS_AT, setup.settings);
    word(EXTRAS_POINTER, EXTRAS_AT);
    word(MAP_BUFFER, MAP_AT);
    word(MAP_POINTER, MAP_AT);
    word(MAP_COPY, MAP_AT);
    word(SETTINGS_POINTER, SETTINGS_AT);
    word(MESSAGES_POINTER, MESSAGES_AT);
    for (let k = 1; k <= MESSAGE_LIMIT; k++) word(MESSAGES_POINTER + 2 * k, MESSAGES_AT + k);
    word(STACK_LIMIT, 0x100);
    word(GRID_LIMIT_X, 29);
    word(GRID_LIMIT_Y, 29);
    if (setup.header) {
      for (const [from, to, count] of HEADER_MAP) cpu.memory.set(setup.header.subarray(from, from + count), cpu.physical(DS, to));
    }
    cpu.write8(DS, DUNGEON_SELECTOR, setup.letter + 1);
    setup.records.forEach((record, k) => {
      const copy = record.slice();
      if (copy[IN_USE] !== 0) copy[IN_USE] = 1;
      poke(PARTY_BASE + k * RECORD_SIZE, copy);
    });
    cpu.interrupt = (c, number) => {
      const function_ = c.r[0] >> 8;
      if (number !== DOS_INTERRUPT) throw new CpuError(`Interrupt 0x${number.toString(16)} is not supported`);
      if (function_ === DOS_GET_DATE) {
        c.r[1] = DOS_YEAR;
        c.r[2] = (DOS_MONTH << 8) | DOS_DAY;
        c.r[0] = (c.r[0] & 0xff00) | DOS_WEEKDAY;
      } else if (function_ === DOS_GET_TIME) {
        this.clock += DOS_TICK;
        const seconds = Math.floor(this.clock / 100);
        c.r[1] = (DOS_HOUR << 8) | (DOS_MINUTE + (Math.floor(seconds / 60) % 60));
        c.r[2] = ((seconds % 60) << 8) | (this.clock % 100);
      } else if (function_ === DOS_GET_DRIVE || function_ === DOS_DELETE || function_ === DOS_RENAME) {
        c.r[0] &= 0xff00;
        c.flags &= ~1;
      } else throw new CpuError(`DOS function 0x${function_.toString(16)} is not supported`);
    };
    cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
      c.r[0] = setup.random(c.farArgument(0));
    });
    cpu.hooks.set(HOOK_ADDRESSES.message, (c) => {
      this.events.push({ kind: 'message', index: c.argument(0) });
    });
    const printString = (c: Cpu) => {
      const pointer = c.argument(0);
      if (pointer > MESSAGES_AT && pointer <= MESSAGES_AT + MESSAGE_LIMIT) {
        this.events.push({ kind: 'message', index: pointer - MESSAGES_AT });
        return;
      }
      let text = '';
      for (let at = pointer, n = 0; n < 500; at++, n++) {
        const byte = c.read8(DS, at) & 0x7f;
        if (byte === 0) break;
        text += String.fromCharCode(byte);
      }
      this.events.push({ kind: 'text', text });
    };
    cpu.hooks.set(HOOK_ADDRESSES.messageText, printString);
    cpu.hooks.set(HOOK_ADDRESSES.printString, printString);
    cpu.hooks.set(HOOK_ADDRESSES.waitKey, () => undefined);
    cpu.hooks.set(HOOK_ADDRESSES.messagePair, (c) => {
      this.events.push({ kind: 'message', index: c.argument(0) }, { kind: 'message', index: c.argument(0) + 1 });
    });
    for (const address of [HOOK_ADDRESSES.saveState, HOOK_ADDRESSES.saveMap, HOOK_ADDRESSES.reload])
      cpu.hooks.set(address, () => {
        this.events.push({ kind: 'save' });
      });
    for (const address of [HOOK_ADDRESSES.loadFile, HOOK_ADDRESSES.loadShape])
      cpu.hooks.set(address, (c) => {
        this.events.push({ kind: 'file', at: c.argument(0) });
        c.r[0] = 0;
      });
    cpu.hooks.set(HOOK_ADDRESSES.ticks, (c) => {
      c.pop();
      this.clock += DOS_TICK;
      c.r[0] = (this.clock >>> 16) & 0xffff;
      c.r[3] = this.clock & 0xffff;
    });
    cpu.hooks.set(HOOK_ADDRESSES.readKey, (c) => {
      c.r[0] = (setup.key ?? this.defaultKey)() & 0xff;
    });
    cpu.hooks.set(HOOK_ADDRESSES.interrupt, (c) => {
      const number = c.argument(0) & 0xff;
      const at = c.argument(1);
      const regs = Array.from({ length: 6 }, (_, k) => c.read16(DS, at + 2 * k));
      if (number === KEYBOARD_INTERRUPT && regs[0] >> 8 === 0) {
        const key = (setup.key ?? this.defaultKey)() & 0xff;
        if (c.waiting) return;
        regs[0] = (key << 8) | key;
      }
      regs.forEach((value, k) => c.write16(DS, at + 2 * k, value));
      this.events.push({ kind: 'interrupt', number });
      c.r[0] = RETURN_FLAGS;
    });
    cpu.hooks.set(HOOK_ADDRESSES.afterBattle, () => {
      this.events.push({ kind: 'camp' });
    });
    cpu.hooks.set(HOOK_ADDRESSES.battle, (c) => {
      const at = c.argument(0);
      const monsters: number[] = [];
      const sizes: number[] = [];
      for (let k = 0; k < GROUP_SLOTS; k++) {
        const monster = c.read8(DS, at + GROUP_SLOTS - 1 - k);
        if ((monster & 0x80) === 0) {
          monsters.push(monster);
          sizes.push(c.read8(DS, at + 2 * GROUP_SLOTS - 1 - k));
        }
      }
      this.events.push({ kind: 'battle', monsters, sizes });
      const where = c.argument(1);
      const positions: BattlePositions = { x: [], y: [] };
      for (let k = 0; k < POSITION_SLOTS; k++) {
        positions.x.push(c.read8(DS, where + k));
        positions.y.push(c.read8(DS, where + POSITION_ROWS + k));
      }
      setup.battle?.(monsters, sizes, this, positions);
      c.write8(DS, BATTLE_RESULT, 0);
      c.r[0] = BATTLE_RESULT;
    });
    cpu.hooks.set(HOOK_ADDRESSES.clear, () => {
      this.events.push({ kind: 'clear' });
    });
    cpu.hooks.set(HOOK_ADDRESSES.yesNo, (c) => {
      const answer = setup.ask();
      this.events.push({ kind: 'question', answer });
      c.r[0] = answer ? 1 : 0;
    });
  }

  handler(routine: number, letter = this.setup.letter): { segment: number; offset: number } {
    const cpu = this.cpu;
    const entry = cpu.read16(DS, HANDLER_TABLE + letter * HANDLER_ROW + routine * 2);
    return { offset: cpu.read16(DS, entry), segment: cpu.read16(DS, entry + 2) };
  }

  place(column: number, row: number, leader: number): void {
    this.cpu.write16(DS, COLUMN, column);
    this.cpu.write16(DS, ROW, row);
    this.cpu.write16(DS, PARTY_LEADER, leader);
  }

  placeParty(): void {
    const cpu = this.cpu;
    for (let k = 0; k < PARTY_SLOTS; k++) {
      const record = this.record(k);
      if (record[IN_USE] === 0) continue;
      cpu.write8(DS, 4 * k, EMPTY_OBJECT);
      cpu.write8(DS, 4 * k + 1, EMPTY_OBJECT);
      cpu.write16(DS, OBJECT_INDEX, k);
      cpu.write16(DS, OBJECT_CATEGORY, 0);
      cpu.write16(DS, COLUMN, record[RECORD_COLUMN]);
      cpu.write16(DS, ROW, record[RECORD_ROW]);
      callFar(cpu, 0, PLACE_OBJECT, []);
    }
  }

  run(routine: number, tile: number, character: number): void {
    const { segment, offset } = this.handler(routine);
    callFar(this.cpu, segment, offset, [tile, PARTY_BASE + character * RECORD_SIZE]);
    if (this.cpu.read8(DS, DUNGEON_SELECTOR) === DUNGEON_SELECTOR_CLEARED) this.events.push({ kind: 'leave' });
    if (this.cpu.halted) {
      this.cpu.halted = false;
      this.events.push({ kind: 'ending' });
    }
  }

  loadState(map: Uint8Array, settings: Uint8Array): void {
    this.cpu.memory.set(map, this.cpu.physical(DS, MAP_AT));
    this.cpu.memory.set(settings, this.cpu.physical(DS, this.cpu.read16(DS, SETTINGS_POINTER)));
  }

  map(): Uint8Array {
    const from = this.cpu.physical(DS, MAP_AT);
    return this.cpu.memory.slice(from, from + this.setup.map.length);
  }

  settings(length = this.setup.settings.length): Uint8Array {
    const from = this.cpu.physical(DS, this.cpu.read16(DS, SETTINGS_POINTER));
    return this.cpu.memory.slice(from, from + length);
  }

  story(): Uint8Array {
    const from = this.cpu.physical(DS, STORY_AT);
    return this.cpu.memory.slice(from, from + STORY_BYTES);
  }

  loadStory(story: Uint8Array): void {
    story.forEach((value, k) => {
      if (k !== STORY_GAP && k < STORY_BYTES) this.cpu.memory[this.cpu.physical(DS, STORY_AT + k)] = value;
    });
  }

  counters(): Uint8Array {
    const from = this.cpu.physical(DS, COUNTERS_AT);
    return this.cpu.memory.slice(from, from + COUNTER_BYTES);
  }

  loadCounters(counters: Uint8Array): void {
    this.cpu.memory.set(counters.subarray(0, COUNTER_BYTES), this.cpu.physical(DS, COUNTERS_AT));
  }

  writeRecord(character: number, bytes: Uint8Array): void {
    this.cpu.memory.set(bytes, this.cpu.physical(DS, PARTY_BASE + character * RECORD_SIZE));
  }

  record(character: number): Uint8Array {
    const from = this.cpu.physical(DS, PARTY_BASE + character * RECORD_SIZE);
    return this.cpu.memory.slice(from, from + RECORD_SIZE);
  }
}
