import type { Cpu } from '../../cpu86.ts';
import { DATA_SEGMENT, HOOK_ADDRESSES, type DungeonMachine, type Event } from '../../dungeonMachine.ts';
import { ROUTINE_COUNTS } from './extract.ts';
import { Runner, libraryProvides } from './runner.ts';
import { usesStack, type Script, type Stmt } from './script.ts';

const SEGMENT_BYTES = 0x10000;
const CASE_BIT = 0x20;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const CODE_SEGMENT = 1;
const CHANGING = 0x80;
const VIDEO_SEGMENT = 0xb800;
export const REFUSED: readonly string[] = ['battle', 'camp', 'load_file'];
export const REFUSED_WITH_CAMP_HOOK: readonly string[] = ['battle', 'load_file'];

export interface Draw {
  most: number;
  value: number;
}

export class Draws {
  private queue: Draw[] = [];

  constructor(private readonly source: (most: number) => number) {}

  next(most: number): number {
    const head = this.queue[0];
    if (head && head.most === most) {
      this.queue.shift();
      return head.value;
    }
    this.queue.length = 0;
    return this.source(most);
  }

  fresh(most: number): number {
    return this.source(most);
  }

  giveBack(draws: readonly Draw[]): void {
    this.queue.unshift(...draws);
  }
}

export interface LiveHost {
  machine: DungeonMachine;
  pendingKeys(): readonly number[];
  consumeKeys(count: number, used: readonly number[]): void;
}

export interface LiveSetup {
  loop: LiveHost;
  script: Script;
  dungeon: number;
  draws: Draws;
  record?: (most: number, value: number) => void;
}

interface Waiting {
  tile: number;
  record: number;
  stack: number;
  draws: Draw[];
  emitted: number;
}

export function refusal(script: Script, label: string, refused: readonly string[] = REFUSED): string | undefined {
  const entry = script.entries[label];
  if (entry === undefined) return 'not lifted';
  if (usesStack(script, label)) return 'uses the program stack';
  const seen = new Set<string>();
  const visit = (name: string): string | undefined => {
    if (seen.has(name)) return undefined;
    seen.add(name);
    const fn = script.functions[name];
    if (!fn) return `needs ${name}`;
    return scan(fn.body);
  };
  const scan = (body: readonly Stmt[]): string | undefined => {
    for (const s of body) {
      let found: string | undefined;
      switch (s.k) {
        case 'call':
          if (!libraryProvides(s.fn)) found = visit(s.fn);
          else if (refused.includes(s.fn)) found = s.fn;
          break;
        case 'calltable':
          for (const target of Object.values(s.targets)) found ??= libraryProvides(target) ? undefined : visit(target);
          break;
        case 'if':
          found = scan(s.yes) ?? scan(s.no);
          break;
        case 'switch':
          for (const arm of s.cases) found ??= scan(arm);
          found ??= scan(s.otherwise);
          break;
        case 'loop':
          found = scan(s.body);
          break;
        case 'halt':
          found = 'ends the game';
          break;
        default:
          break;
      }
      if (found !== undefined) return found;
    }
    return undefined;
  };
  return visit(entry);
}

class NeedKeys extends Error {}

export class LiveRoutines {
  enabled = true;
  engaged = 0;
  ran = 0;
  stackBound = 0;
  declined: Record<string, number> = {};
  bypassed: Record<string, string> = {};
  byLabel: Record<string, number> = {};
  waits: Record<string, number> = {};
  private addresses: number[] = [];
  private waiting: Waiting | undefined;
  private current: number;
  private readonly loop: LiveHost;
  private readonly script: Script;
  private readonly draws: Draws;
  private readonly record: ((most: number, value: number) => void) | undefined;
  private readonly refused: readonly string[];

  constructor(setup: LiveSetup) {
    this.loop = setup.loop;
    this.script = setup.script;
    this.draws = setup.draws;
    this.record = setup.record;
    this.current = setup.dungeon;
    this.refused = this.loop.machine.cpu.hooks.has(HOOK_ADDRESSES.afterBattle) ? REFUSED_WITH_CAMP_HOOK : REFUSED;
    this.retarget(setup.dungeon);
  }

  get pending(): boolean {
    return this.waiting !== undefined;
  }

  follow(snapshot: { selector: number; dungeon: number | undefined }): void {
    if ((snapshot.selector & CHANGING) !== 0 || snapshot.dungeon === undefined || snapshot.dungeon === this.current) return;
    this.retarget(snapshot.dungeon);
  }

  retarget(dungeon: number): void {
    this.current = dungeon;
    const cpu = this.loop.machine.cpu;
    for (const address of this.addresses) cpu.hooks.delete(address);
    this.addresses = [];
    this.waiting = undefined;
    this.bypassed = {};
    const count = ROUTINE_COUNTS[dungeon];
    if (count === undefined) return;
    const letter = String.fromCharCode(65 + dungeon);
    const groups = new Map<number, { labels: string[]; segment: number; offset: number }>();
    for (let routine = 0; routine < count; routine++) {
      const { segment, offset } = this.loop.machine.handler(routine, dungeon);
      const address = cpu.physical(segment, offset);
      const group = groups.get(address) ?? { labels: [], segment, offset };
      group.labels.push(`${letter}${routine}`);
      groups.set(address, group);
    }
    for (const [address, group] of groups) {
      const label = group.labels.find((name) => this.script.entries[name] !== undefined);
      if (label === undefined) continue;
      const reason = refusal(this.script, label, this.refused);
      if (reason !== undefined) {
        for (const name of group.labels) this.bypassed[name] = reason;
        continue;
      }
      this.addresses.push(address);
      cpu.hooks.set(address, (c) => this.take(c, label, group.segment, group.offset));
    }
  }

  private engage(label: string): void {
    this.engaged++;
    this.byLabel[label] = (this.byLabel[label] ?? 0) + 1;
  }

  private decline(c: Cpu, segment: number, offset: number, reason: string, produced: readonly Draw[]): void {
    this.waiting = undefined;
    this.declined[reason] = (this.declined[reason] ?? 0) + 1;
    if (produced.length > 0) this.draws.giveBack(produced);
    c.push(c.s[CODE_SEGMENT]);
    c.push(c.ip);
    c.s[CODE_SEGMENT] = segment;
    c.ip = offset;
  }

  private take(c: Cpu, label: string, segment: number, offset: number): void {
    if (!this.enabled) {
      this.decline(c, segment, offset, 'switched off', this.waiting?.draws ?? []);
      return;
    }
    const tile = c.argument(0);
    const record = c.argument(1);
    this.stackBound = Math.max(this.stackBound, c.r[4]);
    const stored = this.waiting;
    const waiting = stored && stored.tile === tile && stored.record === record && stored.stack === c.r[4] ? stored : undefined;
    const cached = waiting ? waiting.draws : [];
    const produced: Draw[] = [];
    const fresh: Draw[] = [];
    const keys = this.loop.pendingKeys();
    const used: number[] = [];
    let taken = 0;
    const from = c.physical(DATA_SEGMENT, 0);
    const memory = c.memory.slice(from, from + SEGMENT_BYTES);
    const events: Event[] = [];
    const painted: number[] = [];
    const runner = new Runner(this.script, {
      memory,
      base: 0,
      events,
      paint: (offset, value) => {
        painted.push(offset, value);
      },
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
    });
    let result: number;
    try {
      result = runner.run(label, [tile, record]);
    } catch (error) {
      if (error instanceof NeedKeys) {
        if (!waiting) {
          this.engage(label);
          this.waits[label] = (this.waits[label] ?? 0) + 1;
        }
        this.loop.machine.events.push(...events.slice(waiting?.emitted ?? 0));
        this.waiting = { tile, record, stack: c.r[4], draws: produced, emitted: events.length };
        c.retryInstruction();
        return;
      }
      this.decline(c, segment, offset, 'script error', [...cached, ...fresh]);
      return;
    }
    if (runner.halted) {
      this.decline(c, segment, offset, 'ends the game', [...cached, ...fresh]);
      return;
    }
    const refused = this.refused.find((name) => runner.calls.has(name));
    if (refused) {
      this.decline(c, segment, offset, refused, [...cached, ...fresh]);
      return;
    }
    if (!waiting) this.engage(label);
    this.waiting = undefined;
    this.ran++;
    const live = c.memory;
    for (let k = 0; k < SEGMENT_BYTES; k++) if (memory[k] !== live[from + k]) live[from + k] = memory[k];
    const screen = c.physical(VIDEO_SEGMENT, 0);
    for (let k = 0; k < painted.length; k += 2) live[screen + painted[k]] = painted[k + 1];
    this.loop.machine.events.push(...events.slice(waiting?.emitted ?? 0));
    this.loop.consumeKeys(taken, used);
    if (this.record) for (const draw of produced) this.record(draw.most, draw.value);
    c.r[0] = result & 0xffff;
  }
}
