import { CGA_PALETTE, type Rgb } from '../data/shapes.ts';
import { beginFar, callFar, continueFar, type Call } from './dosMachine.ts';
import { installDosEnvironment, type FileSource } from './dosEnvironment.ts';
import { DungeonMachine, HOOK_ADDRESSES, type DungeonSetup } from './dungeonMachine.ts';

const DS = 0x2225;
const STACK_TOP = 0xf800;
const HEAP_START = 0xb200;
const HEAP_END = 0xe800;
const GROUP_AT = 0xb100;
const POSITIONS_AT = 0xb120;
const GROUP_SLOTS = 4;
const POSITION_SLOTS = 24;
const POSITION_ROWS = 0x18;
const TERRAIN_POINTER = 0x7b8a;
const SELECTOR = 0x7311;
const MAP_NUMBER = 0x6de8;
const COLUMN_BYTE = 0x6de6;
const ROW_BYTE = 0x6de7;
const GROUP_BYTE = 0x6df1;
const DEFEAT_FLAG = 0x6df3;
const MAP_LOADER_SEGMENT = 0x0ef1;
const MAP_LOADER_OFFSET = 0x01d9;
const ENTRY_BASE = 0x7c58;
const ENTRY_SIZE = 0x32;
const ENTRY_COUNT = 32;
const COMMAND_CHECK_SEGMENT = 0x090e;
const COMMAND_CHECK_OFFSET = 0x01dc;
const COMMAND_LETTERS = 0x2311;
const COMMAND_COUNT = 21;
const COMMAND_REFUSED = 0xffff;
const STATE_NONE = 0;
const STATE_DEAD = 0xff;
const PARTY_ENTRIES = 8;
const RECORD_BASE = 0x6df7;
const RECORD_SIZE = 162;
const VIDEO = 0xb8000;
const VIDEO_ODD = 0x2000;
const VIDEO_ROW = 80;
const STEP_LIMIT = 50_000_000;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const ROBBED_TEXT = 'The characters are robbed.';

export const SCREEN_WIDTH = 320;
export const SCREEN_HEIGHT = 200;

export interface BattleGroup {
  monsters: number[];
  sizes: number[];
}

export interface TacticalSetup extends Omit<DungeonSetup, 'ask' | 'key' | 'battle'> {
  files: FileSource;
  group: BattleGroup;
  positions: { x: number[]; y: number[] };
  terrain: Uint8Array;
  column: number;
  row: number;
  outdoor?: { map: number; group: number };
  defeat?: number;
}

export interface Fighter {
  monster: number;
  state: number;
}

export interface FighterView {
  index: number;
  id: number;
  x: number;
  y: number;
  state: number;
  injury: number;
  bleeding: number;
  life: number;
}

export interface TacticalResult {
  records: Uint8Array[];
  monsters: Fighter[];
}

type Stage = 'init' | 'map' | 'setup' | 'fight' | 'after' | 'done';

export class TacticalBattle {
  readonly machine: DungeonMachine;
  private readonly keys: number[] = [];
  private stage: Stage = 'init';
  private call: Call | undefined;
  private resultPointer = 0;
  private started = false;

  constructor(private readonly setup: TacticalSetup) {
    this.machine = new DungeonMachine({
      ...setup,
      key: () => this.nextKey(),
      ask: () => this.nextAnswer(),
    });
    const cpu = this.machine.cpu;
    cpu.hooks.delete(HOOK_ADDRESSES.battle);
    cpu.hooks.delete(HOOK_ADDRESSES.loadFile);
    cpu.hooks.delete(HOOK_ADDRESSES.loadShape);
    cpu.hooks.delete(HOOK_ADDRESSES.afterBattle);
    this.machine.place(setup.column, setup.row, 0);
    cpu.s[2] = DS;
    cpu.r[4] = STACK_TOP;
    installDosEnvironment(cpu, setup.files, { start: HEAP_START, end: HEAP_END });
    if (setup.outdoor) {
      cpu.write8(DS, SELECTOR, 0);
      cpu.write8(DS, MAP_NUMBER, setup.outdoor.map);
      cpu.write8(DS, COLUMN_BYTE, setup.column);
      cpu.write8(DS, ROW_BYTE, setup.row);
      cpu.write8(DS, GROUP_BYTE, setup.outdoor.group);
    }
  }

  get phase(): 'setup' | 'fight' | 'camp' | 'done' {
    return this.stage === 'done' ? 'done' : this.stage === 'after' ? 'camp' : this.stage === 'fight' ? 'fight' : 'setup';
  }

  get group(): BattleGroup {
    return this.setup.group;
  }

  fighters(): FighterView[] {
    const cpu = this.machine.cpu;
    const found: FighterView[] = [];
    for (let k = 0; k < ENTRY_COUNT; k++) {
      const at = ENTRY_BASE + k * ENTRY_SIZE;
      const state = cpu.read8(DS, at + 3);
      if (state === STATE_NONE || state === STATE_DEAD) continue;
      found.push({
        index: k,
        id: cpu.read8(DS, at),
        x: cpu.read8(DS, at + 1),
        y: cpu.read8(DS, at + 2),
        state,
        injury: cpu.read8(DS, at + 5) + cpu.read8(DS, at + 6),
        bleeding: cpu.read8(DS, at + 7) + cpu.read8(DS, at + 8),
        life: cpu.read8(DS, at + 9),
      });
    }
    return found;
  }

  commands(fighter: number): string[] {
    const cpu = this.machine.cpu;
    const saved = { r: cpu.r.slice(), s: cpu.s.slice(), ip: cpu.ip, flags: cpu.flags, waiting: cpu.waiting };
    const letters: string[] = [];
    try {
      cpu.waiting = false;
      for (let command = 0; command < COMMAND_COUNT; command++)
        if (callFar(cpu, COMMAND_CHECK_SEGMENT, COMMAND_CHECK_OFFSET, [command, fighter]) !== COMMAND_REFUSED)
          letters.push(String.fromCharCode(cpu.read8(DS, COMMAND_LETTERS + command)).toLowerCase());
    } finally {
      cpu.r.set(saved.r);
      cpu.s.set(saved.s);
      cpu.ip = saved.ip;
      cpu.flags = saved.flags;
      cpu.waiting = saved.waiting;
    }
    return letters;
  }

  get finished(): boolean {
    return this.stage === 'done';
  }

  get robbed(): boolean {
    const shown = this.machine.events.flatMap((event) => (event.kind === 'text' ? [event.text] : [])).join('');
    return [...shown]
      .filter((c) => c.charCodeAt(0) > 2)
      .join('')
      .includes(ROBBED_TEXT);
  }

  private nextKey(): number {
    const key = this.keys.shift();
    if (key === undefined) {
      this.machine.cpu.retryInstruction();
      return 0;
    }
    return key;
  }

  private nextAnswer(): boolean {
    const key = this.keys.shift();
    if (key === KEY_Y || key === (KEY_Y & ~0x20)) return true;
    if (key === KEY_N || key === (KEY_N & ~0x20)) return false;
    this.machine.cpu.retryInstruction();
    return false;
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.advance();
  }

  press(key: number): void {
    this.keys.push(key);
    this.advance();
  }

  private advance(): void {
    const cpu = this.machine.cpu;
    for (;;) {
      if (this.stage === 'done') return;
      if (!this.call) this.call = this.begin();
      if (!continueFar(cpu, this.call, STEP_LIMIT)) return;
      this.call = undefined;
      this.finish();
    }
  }

  private begin(): Call {
    const cpu = this.machine.cpu;
    if (this.stage === 'init') return beginFar(cpu, 0, 0x1a06, []);
    if (this.stage === 'map') return beginFar(cpu, MAP_LOADER_SEGMENT, MAP_LOADER_OFFSET, []);
    if (this.stage === 'setup') {
      this.prepare();
      return beginFar(cpu, 0x12ae, 8, [GROUP_AT, POSITIONS_AT]);
    }
    if (this.stage === 'fight') return beginFar(cpu, 0x0177, 0x04c0, [this.resultPointer]);
    return beginFar(cpu, 0x15ce, 6, []);
  }

  private finish(): void {
    const cpu = this.machine.cpu;
    if (this.stage === 'init') {
      if (this.setup.outdoor) this.stage = 'map';
      else {
        const table = cpu.read16(DS, TERRAIN_POINTER);
        this.setup.terrain.forEach((byte, k) => cpu.write8(DS, table + k, byte));
        this.stage = 'setup';
      }
    } else if (this.stage === 'map') {
      this.stage = 'setup';
    } else if (this.stage === 'setup') {
      this.resultPointer = cpu.r[0];
      this.stage = 'fight';
    } else if (this.stage === 'fight') this.stage = 'after';
    else this.stage = 'done';
  }

  private prepare(): void {
    const cpu = this.machine.cpu;
    if (this.setup.defeat !== undefined && !this.setup.outdoor) cpu.write8(DS, DEFEAT_FLAG, this.setup.defeat);
    for (let k = 0; k < GROUP_SLOTS; k++) {
      const monster = this.setup.group.monsters[k];
      cpu.write8(DS, GROUP_AT + GROUP_SLOTS - 1 - k, monster ?? 0x80);
      cpu.write8(DS, GROUP_AT + 2 * GROUP_SLOTS - 1 - k, this.setup.group.sizes[k] ?? 0);
    }
    for (let k = 0; k < POSITION_SLOTS; k++) {
      cpu.write8(DS, POSITIONS_AT + k, this.setup.positions.x[k] ?? 0);
      cpu.write8(DS, POSITIONS_AT + POSITION_ROWS + k, this.setup.positions.y[k] ?? 0);
    }
  }

  pixels(): Uint8Array {
    const memory = this.machine.cpu.memory;
    const out = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
    for (let y = 0; y < SCREEN_HEIGHT; y++)
      for (let x = 0; x < SCREEN_WIDTH; x++) {
        const byte = memory[VIDEO + (y & 1) * VIDEO_ODD + (y >> 1) * VIDEO_ROW + (x >> 2)];
        out[y * SCREEN_WIDTH + x] = (byte >> (6 - 2 * (x & 3))) & 3;
      }
    return out;
  }

  screen(palette: readonly Rgb[] = CGA_PALETTE): Uint8ClampedArray {
    const pixels = this.pixels();
    const rgba = new Uint8ClampedArray(SCREEN_WIDTH * SCREEN_HEIGHT * 4);
    pixels.forEach((value, k) => {
      const [r, g, b] = palette[value];
      rgba[k * 4] = r;
      rgba[k * 4 + 1] = g;
      rgba[k * 4 + 2] = b;
      rgba[k * 4 + 3] = 255;
    });
    return rgba;
  }

  result(): TacticalResult {
    const cpu = this.machine.cpu;
    const records = Array.from({ length: PARTY_ENTRIES }, (_, k) => {
      const from = cpu.physical(DS, RECORD_BASE + k * RECORD_SIZE);
      return cpu.memory.slice(from, from + RECORD_SIZE);
    });
    const monsters: Fighter[] = [];
    for (let k = PARTY_ENTRIES; k < ENTRY_COUNT; k++) {
      const at = ENTRY_BASE + k * ENTRY_SIZE;
      const state = cpu.read8(DS, at + 3);
      if (state !== 0) monsters.push({ monster: cpu.read8(DS, at), state });
    }
    return { records, monsters };
  }
}
