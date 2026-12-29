import type { Cpu } from '../cpu86.ts';
import { DATA_SEGMENT, HOOK_ADDRESSES, type Event } from '../dungeonMachine.ts';
import { DISPATCH_ENTRY, dispatchFight, type QuickScripts } from './quickCombat.ts';
import { type Draw, type Draws, type LiveHost } from './routines/live.ts';
import { ScriptError } from './routines/screens.ts';
import type { Host } from './routines/runner.ts';

const CODE_SEGMENT = 1;
const STACK_SEGMENT = 2;
const SP = 4;
const MEMORY_BYTES = 0x100000;
const STACK_FLOOR = 0xe800;
const CASE_BIT = 0x20;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const RESULT_QUICK = 5;
const WORD = 0xffff;
const VIDEO_BASE = 0xb8000;
const STEP_LIMIT = 200_000_000;
const RETURN_BYTES = 4;

export const DISPATCHER = DISPATCH_ENTRY.segment * 16 + DISPATCH_ENTRY.offset;

export interface FightSetup {
  loop: LiveHost;
  scripts: QuickScripts;
  draws: Draws;
  record?: (most: number, value: number) => void;
}

interface Waiting {
  at: number;
  stack: number;
  draws: Draw[];
  emitted: number;
}

class NeedKeys extends Error {}

export class LiveFights {
  enabled = true;
  stepLimit = STEP_LIMIT;
  engaged = 0;
  ran = 0;
  declined: Record<string, number> = {};
  private waiting: Waiting | undefined;
  private readonly loop: LiveHost;
  private readonly scripts: QuickScripts;
  private readonly draws: Draws;
  private readonly record: ((most: number, value: number) => void) | undefined;

  constructor(setup: FightSetup) {
    this.loop = setup.loop;
    this.scripts = setup.scripts;
    this.draws = setup.draws;
    this.record = setup.record;
    const cpu = this.loop.machine.cpu;
    if (cpu.hooks.has(HOOK_ADDRESSES.battle) || Object.keys(this.scripts.failures).length > 0) return;
    cpu.hooks.set(DISPATCHER, (c) => this.take(c));
  }

  get pending(): boolean {
    return this.waiting !== undefined;
  }

  get installed(): boolean {
    return this.loop.machine.cpu.hooks.has(DISPATCHER);
  }

  private decline(c: Cpu, reason: string, produced: readonly Draw[]): void {
    this.waiting = undefined;
    this.declined[reason] = (this.declined[reason] ?? 0) + 1;
    if (produced.length > 0) this.draws.giveBack(produced);
    c.push(c.s[CODE_SEGMENT]);
    c.push(c.ip);
    c.s[CODE_SEGMENT] = DISPATCH_ENTRY.segment;
    c.ip = DISPATCH_ENTRY.offset;
  }

  private take(c: Cpu): void {
    if (!this.enabled) {
      this.decline(c, 'switched off', this.waiting?.draws ?? []);
      return;
    }
    const at = c.argument(0) & WORD;
    if (c.memory[c.physical(DATA_SEGMENT, at)] !== RESULT_QUICK) {
      this.decline(c, 'not a quick combat', this.waiting?.draws ?? []);
      return;
    }
    const stack = c.r[SP];
    const entry = (stack - RETURN_BYTES) & WORD;
    const stored = this.waiting;
    const waiting = stored && stored.at === at && stored.stack === stack ? stored : undefined;
    const cached = waiting ? waiting.draws : [];
    const produced: Draw[] = [];
    const fresh: Draw[] = [];
    const keys = this.loop.pendingKeys();
    const used: number[] = [];
    let taken = 0;
    const image = c.memory.slice();
    const events: Event[] = [];
    const host: Host = {
      memory: image,
      base: DATA_SEGMENT * 16,
      stackBase: c.s[STACK_SEGMENT] * 16,
      stepLimit: this.stepLimit,
      events,
      random: (most) => {
        const index = produced.length;
        const reused = index < cached.length && cached[index].most === most;
        const value = reused ? cached[index].value : this.draws.fresh(most);
        if (!reused) fresh.push({ most, value });
        produced.push({ most, value });
        return value;
      },
      ask: () => {
        for (;;) {
          if (taken >= keys.length) throw new NeedKeys();
          const key = keys[taken++];
          const folded = key | CASE_BIT;
          if (folded === KEY_YES || folded === KEY_NO) {
            used.push(key);
            return folded === KEY_YES;
          }
        }
      },
      key: () => {
        if (taken >= keys.length) throw new NeedKeys();
        const key = keys[taken++];
        used.push(key);
        return key;
      },
      paint: (offset, value) => {
        image[VIDEO_BASE + (offset & WORD)] = value & 0xff;
      },
      randomItem: () => {
        throw new ScriptError('A random item is left to the host');
      },
    };
    let value: number;
    let halted: boolean;
    try {
      ({ value, halted } = dispatchFight(this.scripts, host, at, entry));
    } catch (error) {
      if (error instanceof NeedKeys) {
        if (!waiting) this.engaged++;
        this.loop.machine.events.push(...events.slice(waiting?.emitted ?? 0));
        this.waiting = { at, stack, draws: produced, emitted: events.length };
        c.retryInstruction();
        return;
      }
      this.decline(c, error instanceof ScriptError ? 'script error' : 'engine error', [...cached, ...fresh]);
      return;
    }
    if (halted) {
      this.decline(c, 'ends the game', [...cached, ...fresh]);
      return;
    }
    if (!waiting) this.engaged++;
    this.waiting = undefined;
    this.ran++;
    const live = c.memory;
    const dead = [c.physical(c.s[STACK_SEGMENT], 0), c.physical(c.s[STACK_SEGMENT], stack)];
    const floor = Math.max(dead[0], DATA_SEGMENT * 16 + STACK_FLOOR);
    for (let k = 0; k < MEMORY_BYTES; k++) if (image[k] !== live[k] && (k < floor || k >= dead[1])) live[k] = image[k];
    this.loop.machine.events.push(...events.slice(waiting?.emitted ?? 0));
    this.loop.consumeKeys(taken, used);
    if (this.record) for (const draw of produced) this.record(draw.most, draw.value);
    c.r[0] = value & WORD;
  }
}
