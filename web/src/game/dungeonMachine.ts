import { Cpu } from './cpu86.ts';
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
  leave: 0x12ae8,
} as const;

const DS = 0x2225;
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
const COLUMN = 0x78e4;
const ROW = 0x78e6;
const EXTRAS_AT = 0xa000;
const MAP_AT = 0xa900;
const SETTINGS_AT = 0xad00;
const MESSAGES_AT = 0xb000;
const STACK_POINTER = 0x8000;
const STACK_LIMIT = 0x12;
const MESSAGE_LIMIT = 60;

export type Event =
  | { kind: 'message'; index: number }
  | { kind: 'text'; text: string }
  | { kind: 'clear' }
  | { kind: 'save' }
  | { kind: 'leave' }
  | { kind: 'question'; answer: boolean };

class Leave extends Error {}

export interface DungeonSetup {
  exe: Uint8Array;
  letter: number;
  map: Uint8Array;
  extras: Uint8Array;
  settings: Uint8Array;
  records: readonly Uint8Array[];
  random: (most: number) => number;
  ask: () => boolean;
}

export class DungeonMachine {
  readonly cpu: Cpu;
  readonly events: Event[] = [];

  constructor(private readonly setup: DungeonSetup) {
    this.cpu = loadMachine(setup.exe);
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
    cpu.write8(DS, DUNGEON_SELECTOR, setup.letter + 1);
    setup.records.forEach((record, k) => poke(PARTY_BASE + k * RECORD_SIZE, record));
    cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
      c.r[0] = setup.random(c.argument(0));
    });
    cpu.hooks.set(HOOK_ADDRESSES.message, (c) => {
      this.events.push({ kind: 'message', index: c.argument(0) });
    });
    cpu.hooks.set(HOOK_ADDRESSES.messageText, (c) => {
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
    });
    for (const address of [HOOK_ADDRESSES.saveState, HOOK_ADDRESSES.saveMap, HOOK_ADDRESSES.reload])
      cpu.hooks.set(address, () => {
        this.events.push({ kind: 'save' });
      });
    cpu.hooks.set(HOOK_ADDRESSES.leave, () => {
      this.events.push({ kind: 'leave' });
      throw new Leave();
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

  handler(routine: number): { segment: number; offset: number } {
    const cpu = this.cpu;
    const entry = cpu.read16(DS, HANDLER_TABLE + this.setup.letter * HANDLER_ROW + routine * 2);
    return { offset: cpu.read16(DS, entry), segment: cpu.read16(DS, entry + 2) };
  }

  place(column: number, row: number, leader: number): void {
    this.cpu.write16(DS, COLUMN, column);
    this.cpu.write16(DS, ROW, row);
    this.cpu.write16(DS, PARTY_LEADER, leader);
  }

  run(routine: number, tile: number, character: number): void {
    const { segment, offset } = this.handler(routine);
    try {
      callFar(this.cpu, segment, offset, [tile, PARTY_BASE + character * RECORD_SIZE]);
    } catch (error) {
      if (!(error instanceof Leave)) throw error;
    }
  }

  settings(): Uint8Array {
    const from = this.cpu.physical(DS, SETTINGS_AT);
    return this.cpu.memory.slice(from, from + this.setup.settings.length);
  }

  record(character: number): Uint8Array {
    const from = this.cpu.physical(DS, PARTY_BASE + character * RECORD_SIZE);
    return this.cpu.memory.slice(from, from + RECORD_SIZE);
  }
}
