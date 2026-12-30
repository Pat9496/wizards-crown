import type { DosFiles } from './dosFiles.ts';
import type { Event } from '../../dungeonMachine.ts';
import { ENGINE_LIBRARY, PAIR_LIBRARY, heapFree } from './library.ts';
import { SIGHT_LIBRARY } from './sight.ts';
import { emitText, ScriptError, type Environment } from './screens.ts';
import { LIBRARY_NAMES, type CallFrame, type Expr, type Script, type ScriptFunction, type Stmt } from './script.ts';

const MASK = 0xffff;
const GROUP_SLOTS = 4;
const BATTLE_RESULT = 0x82ca;
const ALLOCATOR = 'lib_21736';
const KEYBOARD = 0x16;
const RETURN_FLAGS = 0x0242;
const STEP_LIMIT = 5_000_000;

export interface Host {
  memory: Uint8Array;
  base: number;
  events: Event[];
  random(most: number): number;
  ask(): boolean;
  key(): number;
  paint?: ((offset: number, value: number) => void) | undefined;
  stackBase?: number | undefined;
  stepLimit?: number | undefined;
  dos?: DosFiles | undefined;
  allocate?: ((size: number) => number) | undefined;
  checkpoint?: (() => unknown) | undefined;
  restore?: ((token: unknown) => void) | undefined;
}

export class NeedKeys extends Error {}

export { ScriptError };

export type Flow = { r: number } | { c: number } | { h: true } | undefined;

export interface Frame {
  args: readonly number[];
  temps: number[];
  vars: number[];
  entry: number | undefined;
  bp: number | undefined;
}

const signed = (value: number, width: 1 | 2): number => (width === 1 ? (value << 24) >> 24 : (value << 16) >> 16);

export function libraryProvides(name: string): boolean {
  return name === ALLOCATOR || (LIBRARY_NAMES as readonly string[]).includes(name) || name in ENGINE_LIBRARY || name in SIGHT_LIBRARY;
}

const FRAME_HELPER_WORDS: Record<string, { bytes: number; ip: number; segment: number }> = {
  lib_01c30: { bytes: 2, ip: 0x04c8, segment: 0x0177 },
};

export class Runner implements Environment {
  get dos(): DosFiles | undefined {
    return this.host.dos;
  }

  protected steps = 0;
  halted = false;
  second = 0;
  readonly calls = new Map<string, number>();
  private providedEntry: number | undefined;

  constructor(
    protected readonly script: Script,
    protected readonly host: Host,
  ) {}

  emit(event: Event): void {
    this.host.events.push(event);
  }

  key(): number {
    return this.host.key() & 0xff;
  }

  get paint(): ((offset: number, value: number) => void) | undefined {
    return this.host.paint;
  }

  read(offset: number, width: 1 | 2): number {
    const at = this.host.base + (offset & MASK);
    return width === 1 ? this.host.memory[at] : this.host.memory[at] | (this.host.memory[this.host.base + ((offset + 1) & MASK)] << 8);
  }

  peek(segment: number, offset: number): number | undefined {
    const absolute = ((segment << 4) + (offset & MASK)) & 0xfffff;
    return this.host.memory.length >= 0x100000 ? this.host.memory[absolute] : undefined;
  }

  poke(segment: number, offset: number, value: number): boolean {
    if (this.host.memory.length < 0x100000) return false;
    this.host.memory[((segment << 4) + (offset & MASK)) & 0xfffff] = value & 0xff;
    return true;
  }

  write(offset: number, width: 1 | 2, value: number): void {
    this.host.memory[this.host.base + (offset & MASK)] = value & 0xff;
    if (width === 2) this.host.memory[this.host.base + ((offset + 1) & MASK)] = (value >> 8) & 0xff;
  }

  run(label: string, args: readonly number[], entry?: number, bp?: number, ret?: readonly [number, number]): number {
    return this.callFunction(this.prepare(label, args, entry, bp, ret), args, entry);
  }

  protected prepare(label: string, args: readonly number[], entry?: number, bp?: number, ret?: readonly [number, number]): string {
    const name = this.script.entries[label];
    if (name === undefined) throw new ScriptError(`Unknown routine ${label}`);
    const fn = this.script.functions[name];
    if (fn?.stack && entry !== undefined && this.host.stackBase !== undefined) {
      const returnSize = fn.far ? 4 : 2;
      args.forEach((value, k) => this.writeStack(entry + returnSize + 2 * k, 2, value));
      this.writeStack(entry, 2, ret?.[0] ?? 0);
      if (fn.far) this.writeStack(entry + 2, 2, ret?.[1] ?? 0);
      if (bp !== undefined && fn.bp !== undefined) this.writeStack(entry - 2, 2, bp);
    }
    return name;
  }

  private stackAt(offset: number): number {
    if (this.host.stackBase === undefined) throw new ScriptError('The stack segment is not known');
    return this.host.stackBase + (offset & MASK);
  }

  protected readStack(offset: number, width: 1 | 2): number {
    const memory = this.host.memory;
    const low = memory[this.stackAt(offset)];
    return width === 1 ? low : low | (memory[this.stackAt(offset + 1)] << 8);
  }

  protected writeStack(offset: number, width: 1 | 2, value: number): void {
    this.host.memory[this.stackAt(offset)] = value & 0xff;
    if (width === 2) this.host.memory[this.stackAt(offset + 1)] = (value >> 8) & 0xff;
  }

  protected enter(fn: ScriptFunction, args: readonly number[], entry: number | undefined, caller: number | undefined): number[] {
    const filled = [...args];
    if (entry === undefined || this.host.stackBase === undefined) return filled;
    const returnSize = fn.far ? 4 : 2;
    for (let k = filled.length; k < fn.params; k++) filled.push(this.readStack(entry + returnSize + 2 * k, 2));
    if (fn.stack) {
      args.forEach((value, k) => this.writeStack(entry + returnSize + 2 * k, 2, value));
      if (fn.bp !== undefined && caller !== undefined) this.writeStack(entry - 2, 2, caller);
    }
    return filled;
  }

  staleWord(below: number): number | undefined {
    if (this.providedEntry === undefined || this.host.stackBase === undefined) return undefined;
    return this.readStack(this.providedEntry - below, 2);
  }

  protected pushToProvided(args: readonly number[], frame: Frame, at: CallFrame | undefined, name?: string): void {
    this.providedEntry = undefined;
    if (!at || frame.entry === undefined || this.host.stackBase === undefined) return;
    const entry = (frame.entry - at.depth) & MASK;
    this.providedEntry = entry;
    const returnSize = at.far ? 4 : 2;
    args.forEach((value, k) => this.writeStack(entry + returnSize + 2 * k, 2, value));
    if (!at.hooked) {
      this.writeStack(entry, 2, at.ret);
      if (at.far) this.writeStack(entry + 2, 2, at.seg);
    } else if (at.pushedSeg) this.writeStack(entry + 2, 2, at.seg);
    const helper = name === undefined ? undefined : FRAME_HELPER_WORDS[name];
    if (helper) {
      this.writeStack(entry - 4, 2, helper.ip);
      this.writeStack(entry - helper.bytes - 4, 2, helper.segment);
      this.writeStack(entry - helper.bytes - 6, 2, helper.ip);
    }
  }

  private callee(name: string, args: readonly number[], frame: Frame, at: CallFrame | undefined): number {
    const call = this.enterCallee(name, args, frame, at);
    return this.callFunction(name, call.args, call.entry);
  }

  protected enterCallee(
    name: string,
    args: readonly number[],
    frame: Frame,
    at: CallFrame | undefined,
  ): { args: number[]; entry: number | undefined } {
    const fn = this.script.functions[name];
    if (!fn) throw new ScriptError(`Unknown function ${name}`);
    const entry = frame.entry !== undefined && at ? (frame.entry - at.depth) & MASK : undefined;
    if (fn.stack && (entry === undefined || this.host.stackBase === undefined))
      throw new ScriptError(`Function ${name} needs the stack of its caller`);
    if (fn.stack && at && entry !== undefined) {
      this.writeStack(entry, 2, at.ret);
      if (fn.far) this.writeStack(entry + 2, 2, at.seg);
    }
    if (!fn.stack) this.pushToProvided(args, frame, at);
    return { args: this.enter(fn, args, entry, frame.bp), entry };
  }

  private callFunction(name: string, args: readonly number[], entry?: number): number {
    const { fn, frame } = this.openFrame(name, args, entry);
    const flow = this.block(fn.body, frame);
    return flow !== undefined && 'r' in flow ? flow.r : 0;
  }

  protected openFrame(name: string, args: readonly number[], entry?: number): { fn: ScriptFunction; frame: Frame } {
    const fn = this.script.functions[name];
    if (!fn) throw new ScriptError(`Unknown function ${name}`);
    const bp = entry !== undefined && fn.bp !== undefined ? (entry - fn.bp) & MASK : undefined;
    return { fn, frame: { args, temps: [], vars: [], entry, bp } };
  }

  protected evaluate(e: Expr, frame: Frame): number {
    const { args, temps } = frame;
    switch (e.k) {
      case 'n':
        return e.v & MASK;
      case 'arg':
        return (args[e.i] ?? 0) & MASK;
      case 't':
        return temps[e.i] ?? 0;
      case 'v':
        return frame.vars[e.i] ?? 0;
      case 'bp':
        if (frame.bp === undefined) throw new ScriptError('The frame pointer is not known');
        return frame.bp;
      case 'entry':
        if (frame.entry === undefined) throw new ScriptError('The stack pointer is not known');
        return frame.entry;
      case 'not':
        return ~this.evaluate(e.a, frame) & MASK;
      case 'neg':
        return -this.evaluate(e.a, frame) & MASK;
      case 'a': {
        const a = this.evaluate(e.a, frame);
        const b = this.evaluate(e.b, frame);
        switch (e.o) {
          case 'add':
            return (a + b) & MASK;
          case 'sub':
            return (a - b) & MASK;
          case 'and':
            return a & b;
          case 'or':
            return a | b;
          case 'xor':
            return a ^ b;
          case 'shl':
            return (a << (b & 31)) & MASK;
          case 'shr':
            return a >>> (b & 31);
          case 'sar':
            return (signed(a, 2) >> (b & 31)) & MASK;
          default:
            return (signed(a, 2) * signed(b, 2)) & MASK;
        }
      }
      case 'c': {
        const mask = e.w === 1 ? 0xff : MASK;
        const a = this.evaluate(e.a, frame) & mask;
        const b = this.evaluate(e.b, frame) & mask;
        const sa = signed(a, e.w);
        const sb = signed(b, e.w);
        switch (e.o) {
          case 'eq':
            return a === b ? 1 : 0;
          case 'ne':
            return a !== b ? 1 : 0;
          case 'lt':
            return sa < sb ? 1 : 0;
          case 'le':
            return sa <= sb ? 1 : 0;
          case 'gt':
            return sa > sb ? 1 : 0;
          case 'ge':
            return sa >= sb ? 1 : 0;
          case 'ult':
            return a < b ? 1 : 0;
          case 'ule':
            return a <= b ? 1 : 0;
          case 'ugt':
            return a > b ? 1 : 0;
          case 'uge':
            return a >= b ? 1 : 0;
        }
      }
    }
  }

  private block(body: readonly Stmt[], frame: Frame): Flow {
    const { temps } = frame;
    for (const s of body) {
      if (++this.steps > (this.host.stepLimit ?? STEP_LIMIT)) throw new ScriptError('Script ran too long');
      switch (s.k) {
        case 'load':
          temps[s.t] = this.read(this.evaluate(s.at, frame), s.w);
          break;
        case 'store':
          this.write(this.evaluate(s.at, frame), s.w, this.evaluate(s.v, frame));
          break;
        case 'sload':
          temps[s.t] = this.readStack(this.evaluate(s.at, frame), s.w);
          break;
        case 'sstore':
          this.writeStack(this.evaluate(s.at, frame), s.w, this.evaluate(s.v, frame));
          break;
        case 'spill':
          if (frame.entry !== undefined && this.host.stackBase !== undefined)
            this.writeStack(frame.entry + s.rel, s.w, this.evaluate(s.v, frame));
          break;
        case 'call': {
          const values = s.args.map((a) => this.evaluate(a, frame));
          if (s.cont) {
            const continuation = this.script.functions[s.fn];
            if (!continuation) throw new ScriptError(`Unknown function ${s.fn}`);
            const flow = this.block(continuation.body, { args: values, temps: [], vars: frame.vars, entry: frame.entry, bp: frame.bp });
            if (flow !== undefined) return flow;
            if (this.halted) return { h: true };
            break;
          }
          const provided = libraryProvides(s.fn);
          if (provided) {
            this.calls.set(s.fn, (this.calls.get(s.fn) ?? 0) + 1);
            this.pushToProvided(values, frame, s.frame, s.fn);
          }
          temps[s.t] = provided ? this.library(s.fn, values) : this.callee(s.fn, values, frame, s.frame);
          if (s.t2 !== undefined) temps[s.t2] = this.second;
          if (this.halted) return { h: true };
          break;
        }
        case 'calltable': {
          const values = s.args.map((a) => this.evaluate(a, frame));
          const at = this.evaluate(s.at, frame);
          const physical = ((this.read(at + 2, 2) << 4) + this.read(at, 2)) & 0xfffff;
          const name = s.targets[physical];
          if (name === undefined) throw new ScriptError(`Indirect call to 0x${physical.toString(16)}`);
          if (libraryProvides(name)) this.pushToProvided(values, frame, s.frame, name);
          temps[s.t] = libraryProvides(name) ? this.library(name, values) : this.callee(name, values, frame, s.frame);
          if (this.halted) return { h: true };
          break;
        }
        case 'if': {
          const r = this.block(this.evaluate(s.c, frame) !== 0 ? s.yes : s.no, frame);
          if (r !== undefined) return r;
          break;
        }
        case 'switch': {
          const v = this.evaluate(s.v, frame);
          const r = this.block(v < s.cases.length ? s.cases[v] : s.otherwise, frame);
          if (r !== undefined) return r;
          break;
        }
        case 'assign': {
          const values = s.e.map((e) => this.evaluate(e, frame));
          s.v.forEach((v, k) => {
            frame.vars[v] = values[k];
          });
          break;
        }
        case 'loop':
          for (;;) {
            if (++this.steps > (this.host.stepLimit ?? STEP_LIMIT)) throw new ScriptError('Script ran too long');
            const r = this.block(s.body, frame);
            if (r !== undefined && 'c' in r && r.c === s.id) continue;
            if (r === undefined) return { r: 0 };
            return r;
          }
        case 'continue':
          return { c: s.id };
        case 'halt':
          this.halted = true;
          return { h: true };
        case 'ret':
          if (s.v2) this.second = this.evaluate(s.v2, frame);
          return { r: s.v ? this.evaluate(s.v, frame) : 0 };
      }
    }
    return undefined;
  }

  protected library(name: string, a: readonly number[]): number {
    const host = this.host;
    switch (name) {
      case 'message':
        host.events.push({ kind: 'message', index: a[0] });
        return 0;
      case 'message_text':
        emitText(this, a[0]);
        return 0;
      case 'message_pair':
        host.events.push({ kind: 'message', index: a[0] }, { kind: 'message', index: a[0] + 1 });
        return 0;
      case 'clear':
        host.events.push({ kind: 'clear' });
        return 0;
      case 'yes_no': {
        const answer = host.ask();
        host.events.push({ kind: 'question', answer });
        return answer ? 1 : 0;
      }
      case 'random':
        return host.random(a[0]);
      case 'save':
        host.events.push({ kind: 'save' });
        return 0;
      case 'load_file':
        host.events.push({ kind: 'file', at: a[0] });
        return 0;
      case 'wait_key':
        return 0;
      case 'read_key':
        return host.key() & 0xff;
      case 'interrupt': {
        const number = a[0] & 0xff;
        const at = a[1];
        const regs = Array.from({ length: 6 }, (_, k) => this.read(at + 2 * k, 2));
        if (number === KEYBOARD && regs[0] >> 8 === 0) {
          const key = host.key() & 0xff;
          regs[0] = (key << 8) | key;
        }
        regs.forEach((value, k) => this.write(at + 2 * k, 2, value));
        host.events.push({ kind: 'interrupt', number });
        return RETURN_FLAGS;
      }
      case 'camp':
        host.events.push({ kind: 'camp' });
        return 0;
      case 'heap_free':
        return heapFree(this, a[0], a[1]);
      case 'fatal':
        throw new ScriptError('Fatal error');
      case 'divide':
      case 'remainder': {
        const divisor = signed(a[1], 2);
        if (divisor === 0) throw new ScriptError('Division by zero');
        const dividend = signed(a[0], 2);
        const quotient = Math.trunc(dividend / divisor);
        return (name === 'divide' ? quotient : dividend - quotient * divisor) & MASK;
      }
      case 'udivide':
      case 'uremainder': {
        const divisor = a[1] & MASK;
        if (divisor === 0) throw new ScriptError('Division by zero');
        const dividend = a[0] & MASK;
        return (name === 'udivide' ? Math.floor(dividend / divisor) : dividend % divisor) & MASK;
      }
      case 'battle': {
        const at = a[0];
        const monsters: number[] = [];
        const sizes: number[] = [];
        for (let k = 0; k < GROUP_SLOTS; k++) {
          const monster = this.read(at + GROUP_SLOTS - 1 - k, 1);
          if ((monster & 0x80) === 0) {
            monsters.push(monster);
            sizes.push(this.read(at + 2 * GROUP_SLOTS - 1 - k, 1));
          }
        }
        host.events.push({ kind: 'battle', monsters, sizes });
        this.write(BATTLE_RESULT, 1, 0);
        return BATTLE_RESULT;
      }
    }
    if (name === ALLOCATOR) {
      if (!host.allocate) throw new ScriptError('The program allocates memory and the host does not');
      return host.allocate(a[0]) & MASK;
    }
    const provided = ENGINE_LIBRARY[name];
    if (provided) {
      const value = provided(this, a);
      if (PAIR_LIBRARY.has(name)) this.second = this.host.dos?.secondary ?? 0;
      return value;
    }
    const sight = SIGHT_LIBRARY[name];
    if (sight) return sight(this, a);
    throw new ScriptError(`Unknown library function ${name}`);
  }
}
