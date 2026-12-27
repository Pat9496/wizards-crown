import { beginFar, continueFar, type Call } from './dosMachine.ts';
import { installDosEnvironment, type FileSource } from './dosEnvironment.ts';
import { DungeonMachine, HOOK_ADDRESSES, type DungeonSetup, type Event } from './dungeonMachine.ts';
import type { DungeonEntry } from './model.ts';
import { cgaPixels } from './cga.ts';
import { dungeonLetter } from './dungeonChanges.ts';

const DS = 0x2225;
const STACK_TOP = 0xf800;
const HEAP_START = 0xb200;
const HEAP_END = 0xe800;
const STEP_LIMIT = 50_000_000;
const INIT_SEGMENT = 0;
const INIT_OFFSET = 0x1a06;
const LOOP_SEGMENT = 0x181a;
const LOOP_OFFSET = 0x000f;
const COLUMN_BYTE = 79;
const ROW_BYTE = 80;
const FACING_BYTE = 81;
const LEADER = 0x6deb;
const SELECTOR = 0x7311;
const VIDEO = 0xb8000;
const VIDEO_LENGTH = 0x4000;
const SELECTOR_CHANGING = 0x80;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const DEFEAT_FLAG = 0x6df3;
const ROBBERY = 1;

export interface DungeonLoopSetup extends Omit<DungeonSetup, 'ask' | 'key'> {
  files: FileSource;
  entry: DungeonEntry;
  inline?: boolean;
  robbery?: boolean;
}

export interface LoopSnapshot {
  column: number;
  row: number;
  facing: number;
  leader: number;
  selector: number;
  dungeon: number | undefined;
  events: Event[];
  drawn: number;
}

type Stage = 'init' | 'loop' | 'done';

export class DungeonLoop {
  readonly machine: DungeonMachine;
  private readonly keys: number[] = [];
  keyLog: number[] | undefined;
  waitLog: number[] | undefined;
  private stage: Stage = 'init';
  private call: Call | undefined;
  private started = false;
  private seen = 0;
  private returned: number | undefined;

  private readonly files: FileSource;
  robbery: boolean;

  constructor(setup: DungeonLoopSetup) {
    this.files = setup.files;
    this.robbery = setup.robbery ?? true;
    const records = setup.records.map((record, k) => {
      const copy = record.slice();
      copy[COLUMN_BYTE] = setup.entry.columns[k] ?? setup.entry.columns[0];
      copy[ROW_BYTE] = setup.entry.rows[k] ?? setup.entry.rows[0];
      copy[FACING_BYTE] = setup.entry.facing[k] ?? setup.entry.facing[0];
      return copy;
    });
    this.machine = new DungeonMachine({
      ...setup,
      records,
      key: () => this.nextKey(),
      ask: () => this.nextAnswer(),
    });
    const cpu = this.machine.cpu;
    cpu.hooks.delete(HOOK_ADDRESSES.loadFile);
    cpu.hooks.delete(HOOK_ADDRESSES.loadShape);
    if (setup.inline) {
      cpu.hooks.delete(HOOK_ADDRESSES.battle);
      cpu.hooks.delete(HOOK_ADDRESSES.afterBattle);
    }
    this.machine.place(setup.entry.columns[0], setup.entry.rows[0], 0);
    cpu.s[2] = DS;
    cpu.r[4] = STACK_TOP;
    installDosEnvironment(cpu, setup.files, { start: HEAP_START, end: HEAP_END });
  }

  get finished(): boolean {
    return this.stage === 'done';
  }

  get outcome(): number | undefined {
    return this.returned;
  }

  get waiting(): boolean {
    return this.machine.cpu.waiting;
  }

  private nextKey(): number {
    const key = this.keys.shift();
    if (key === undefined) {
      this.machine.cpu.retryInstruction();
      return 0;
    }
    this.keyLog?.push(key);
    return key;
  }

  private nextAnswer(): boolean {
    const key = this.keys.shift();
    if (key === KEY_Y || key === (KEY_Y & ~0x20)) {
      this.keyLog?.push(key);
      return true;
    }
    if (key === KEY_N || key === (KEY_N & ~0x20)) {
      this.keyLog?.push(key);
      return false;
    }
    this.waitLog?.push(this.machine.events.length);
    this.machine.cpu.retryInstruction();
    return false;
  }

  pendingKeys(): readonly number[] {
    return this.keys;
  }

  consumeKeys(count: number, used: readonly number[]): void {
    this.keys.splice(0, count);
    this.keyLog?.push(...used);
  }

  start(): void {
    if (this.started) return;
    this.started = true;
    this.advance();
  }

  press(key: number): void {
    const cpu = this.machine.cpu;
    if (!this.robbery && cpu.read8(DS, DEFEAT_FLAG) === ROBBERY) cpu.write8(DS, DEFEAT_FLAG, 0);
    this.keys.push(key);
    this.advance();
  }

  private advance(): void {
    const cpu = this.machine.cpu;
    for (;;) {
      if (this.stage === 'done') return;
      if (!this.call)
        this.call = this.stage === 'init' ? beginFar(cpu, INIT_SEGMENT, INIT_OFFSET, []) : beginFar(cpu, LOOP_SEGMENT, LOOP_OFFSET, []);
      if (!continueFar(cpu, this.call, STEP_LIMIT)) return;
      this.call = undefined;
      if (this.stage === 'init') {
        this.machine.placeParty();
        this.stage = 'loop';
      } else {
        this.returned = cpu.r[0];
        this.stage = 'done';
      }
    }
  }

  settings(): Uint8Array {
    const number = this.machine.cpu.read8(DS, SELECTOR) & ~SELECTOR_CHANGING;
    const letter = number === 0 ? undefined : dungeonLetter(number - 1);
    if (!letter) return this.machine.settings();
    try {
      return this.machine.settings(this.files.read(`ddat${letter.toLowerCase()}.src`).length);
    } catch {
      return this.machine.settings();
    }
  }

  pixels(): Uint8Array {
    return cgaPixels(this.machine.cpu.memory);
  }

  snapshot(): LoopSnapshot {
    const cpu = this.machine.cpu;
    const leader = cpu.read8(DS, LEADER);
    const record = this.machine.record(leader);
    const selector = cpu.read8(DS, SELECTOR);
    const number = selector & ~SELECTOR_CHANGING;
    const events = this.machine.events.slice(this.seen);
    this.seen = this.machine.events.length;
    let drawn = 0;
    for (let k = 0; k < VIDEO_LENGTH; k++) if (cpu.memory[VIDEO + k] !== 0) drawn++;
    return {
      column: record[COLUMN_BYTE],
      row: record[ROW_BYTE],
      facing: record[FACING_BYTE],
      leader,
      selector,
      dungeon: number === 0 ? undefined : number - 1,
      events,
      drawn,
    };
  }
}
