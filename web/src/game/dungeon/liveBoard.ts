import type { Cpu } from '../cpu86.ts';
import { DATA_SEGMENT, HOOK_ADDRESSES, type Event } from '../dungeonMachine.ts';
import { FIGHT_LOOP, startBoardLoop, type BoardLoopRun, type BoardLoopScripts } from './boardFight.ts';
import { type Draw, type Draws, type LiveHost } from './routines/live.ts';
import { NeedKeys, type Host } from './routines/runner.ts';
import { ScriptError } from './routines/screens.ts';

const CODE_SEGMENT = 1;
const STACK_SEGMENT = 2;
const SP = 4;
const BP = 5;
const MEMORY_BYTES = 0x100000;
const STACK_FLOOR = 0xe800;
const CASE_BIT = 0x20;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const WORD = 0xffff;
const VIDEO_BASE = 0xb8000;
const VIDEO_BYTES = 0x10000;
const STEP_LIMIT = 200_000_000;
const RETURN_BYTES = 4;

export const BOARD_LOOP = FIGHT_LOOP.segment * 16 + FIGHT_LOOP.offset;

export interface BoardSetup {
  loop: LiveHost;
  scripts: BoardLoopScripts;
  draws: Draws;
  record?: (most: number, value: number) => void;
}

interface Waiting {
  stack: number;
  entry: Uint8Array;
  image: Uint8Array;
  run: BoardLoopRun;
  events: Event[];
  emitted: number;
  produced: Draw[];
  used: number[];
  keys: readonly number[];
  taken: number;
}

export class LiveBoard {
  enabled = true;
  stepLimit = STEP_LIMIT;
  engaged = 0;
  ran = 0;
  declined: Record<string, number> = {};
  private waiting: Waiting | undefined;
  private readonly loop: LiveHost;
  private readonly scripts: BoardLoopScripts;
  private readonly draws: Draws;
  private readonly record: ((most: number, value: number) => void) | undefined;

  constructor(setup: BoardSetup) {
    this.loop = setup.loop;
    this.scripts = setup.scripts;
    this.draws = setup.draws;
    this.record = setup.record;
    const cpu = this.loop.machine.cpu;
    if (cpu.hooks.has(HOOK_ADDRESSES.battle) || Object.keys(this.scripts.failures).length > 0) return;
    cpu.hooks.set(BOARD_LOOP, (c) => this.take(c));
  }

  get pending(): boolean {
    return this.waiting !== undefined;
  }

  get installed(): boolean {
    return this.loop.machine.cpu.hooks.has(BOARD_LOOP);
  }

  private decline(c: Cpu, reason: string, produced: readonly Draw[]): void {
    const held = this.waiting;
    this.waiting = undefined;
    this.declined[reason] = (this.declined[reason] ?? 0) + 1;
    if (held) this.copyVideo(c.memory, held.entry);
    if (produced.length > 0) this.draws.giveBack(produced);
    c.push(c.s[CODE_SEGMENT]);
    c.push(c.ip);
    c.s[CODE_SEGMENT] = FIGHT_LOOP.segment;
    c.ip = FIGHT_LOOP.offset;
  }

  private copyVideo(live: Uint8Array, from: Uint8Array): void {
    for (let k = 0; k < VIDEO_BYTES; k++) if (live[VIDEO_BASE + k] !== from[VIDEO_BASE + k]) live[VIDEO_BASE + k] = from[VIDEO_BASE + k];
  }

  private begin(c: Cpu, stack: number, entry: number): Waiting {
    const start = c.memory.slice();
    const image = start.slice();
    const state: Waiting = {
      stack,
      entry: start,
      image,
      run: undefined as unknown as BoardLoopRun,
      events: [],
      emitted: 0,
      produced: [],
      used: [],
      keys: [],
      taken: 0,
    };
    const limit = () => this.stepLimit;
    const host: Host = {
      memory: image,
      base: DATA_SEGMENT * 16,
      stackBase: c.s[STACK_SEGMENT] * 16,
      get stepLimit() {
        return limit();
      },
      events: state.events,
      random: (most) => {
        const value = this.draws.fresh(most);
        state.produced.push({ most, value });
        return value;
      },
      ask: () => {
        for (;;) {
          if (state.taken >= state.keys.length) throw new NeedKeys();
          const key = state.keys[state.taken++];
          const folded = key | CASE_BIT;
          if (folded === KEY_YES || folded === KEY_NO) {
            state.used.push(key);
            return folded === KEY_YES;
          }
        }
      },
      key: () => {
        if (state.taken >= state.keys.length) throw new NeedKeys();
        const key = state.keys[state.taken++];
        state.used.push(key);
        return key;
      },
      paint: (offset, value) => {
        image[VIDEO_BASE + (offset & WORD)] = value & 0xff;
      },
      randomItem: () => {
        throw new ScriptError('A random item is left to the host');
      },
      checkpoint: () => [state.taken, state.used.length],
      restore: (token) => {
        const [taken, used] = token as [number, number];
        state.taken = taken;
        state.used.length = used;
      },
    };
    state.run = startBoardLoop(this.scripts, host, entry, c.r[BP], [c.ip, c.s[CODE_SEGMENT]]);
    return state;
  }

  private take(c: Cpu): void {
    if (!this.enabled) {
      this.decline(c, 'switched off', this.waiting?.produced ?? []);
      return;
    }
    const stack = c.r[SP];
    const entry = (stack - RETURN_BYTES) & WORD;
    const stored = this.waiting;
    const resumed = stored && stored.stack === stack;
    const state = resumed ? stored : this.begin(c, stack, entry);
    state.keys = this.loop.pendingKeys();
    let step: IteratorResult<void, number>;
    try {
      step = state.run.steps.next();
    } catch (error) {
      this.waiting = state;
      this.decline(c, error instanceof ScriptError ? 'script error' : 'engine error', state.produced);
      return;
    }
    if (!step.done) {
      if (!resumed) this.engaged++;
      this.loop.machine.events.push(...state.events.slice(state.emitted));
      this.copyVideo(c.memory, state.image);
      state.emitted = state.events.length;
      this.waiting = state;
      c.retryInstruction();
      return;
    }
    if (state.run.runner.halted) {
      this.waiting = state;
      this.decline(c, 'ends the game', state.produced);
      return;
    }
    if (!resumed) this.engaged++;
    this.waiting = undefined;
    this.ran++;
    const live = c.memory;
    const image = state.image;
    const dead = [c.physical(c.s[STACK_SEGMENT], 0), c.physical(c.s[STACK_SEGMENT], stack)];
    const floor = Math.max(dead[0], DATA_SEGMENT * 16 + STACK_FLOOR);
    for (let k = 0; k < MEMORY_BYTES; k++) if (image[k] !== live[k] && (k < floor || k >= dead[1])) live[k] = image[k];
    this.loop.machine.events.push(...state.events.slice(state.emitted));
    this.loop.consumeKeys(state.taken, state.used);
    if (this.record) for (const draw of state.produced) this.record(draw.most, draw.value);
    c.r[0] = step.value & WORD;
  }
}
