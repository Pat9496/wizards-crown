import { NeedKeys, Runner, libraryProvides, type Flow, type Frame } from './runner.ts';
import { ScriptError } from './screens.ts';
import type { CallFrame, Stmt } from './script.ts';

const MASK = 0xffff;
const STEP_LIMIT = 5_000_000;
const VIDEO_BASE = 0xb8000;
const MEMORY_BYTES = 0x100000;

export class ResumableRunner extends Runner {
  private journal: number[] | undefined;
  private readonly scratch: number[] = [];

  override get paint(): ((offset: number, value: number) => void) | undefined {
    const paint = this.host.paint;
    if (!paint) return undefined;
    return (offset, value) => {
      this.remember(VIDEO_BASE + (offset & MASK));
      paint(offset, value);
    };
  }

  override write(offset: number, width: 1 | 2, value: number): void {
    this.remember(this.host.base + (offset & MASK));
    if (width === 2) this.remember(this.host.base + ((offset + 1) & MASK));
    super.write(offset, width, value);
  }

  override poke(segment: number, offset: number, value: number): boolean {
    if (this.host.memory.length >= MEMORY_BYTES) this.remember(((segment << 4) + (offset & MASK)) & 0xfffff);
    return super.poke(segment, offset, value);
  }

  private remember(address: number): void {
    this.journal?.push(address, this.host.memory[address]);
  }

  *start(
    label: string,
    args: readonly number[],
    entry?: number,
    bp?: number,
    ret?: readonly [number, number],
  ): Generator<void, number, void> {
    const name = this.prepare(label, args, entry, bp, ret);
    return yield* this.running(name, args, entry);
  }

  private *running(name: string, args: readonly number[], entry?: number): Generator<void, number, void> {
    const { fn, frame } = this.openFrame(name, args, entry);
    const flow = yield* this.flow(fn.body, frame);
    return flow !== undefined && 'r' in flow ? flow.r : 0;
  }

  private *calling(name: string, args: readonly number[], frame: Frame, at: CallFrame | undefined): Generator<void, number, void> {
    const call = this.enterCallee(name, args, frame, at);
    return yield* this.running(name, call.args, call.entry);
  }

  private *awaiting(name: string, values: readonly number[]): Generator<void, number, void> {
    for (;;) {
      const events = this.host.events.length;
      const token = this.host.checkpoint?.();
      this.scratch.length = 0;
      this.journal = this.scratch;
      try {
        const result = this.library(name, values);
        this.journal = undefined;
        return result;
      } catch (error) {
        const log = this.journal;
        this.journal = undefined;
        if (!(error instanceof NeedKeys) || !log) throw error;
        for (let k = log.length - 2; k >= 0; k -= 2) this.host.memory[log[k]] = log[k + 1];
        this.host.events.length = events;
        this.host.restore?.(token);
        yield;
      }
    }
  }

  private *flow(body: readonly Stmt[], frame: Frame): Generator<void, Flow, void> {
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
            const flow = yield* this.flow(continuation.body, {
              args: values,
              temps: [],
              vars: frame.vars,
              entry: frame.entry,
              bp: frame.bp,
            });
            if (flow !== undefined) return flow;
            if (this.halted) return { h: true };
            break;
          }
          const provided = libraryProvides(s.fn);
          if (provided) {
            this.calls.set(s.fn, (this.calls.get(s.fn) ?? 0) + 1);
            this.pushToProvided(values, frame, s.frame, s.fn);
          }
          temps[s.t] = provided ? yield* this.awaiting(s.fn, values) : yield* this.calling(s.fn, values, frame, s.frame);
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
          temps[s.t] = libraryProvides(name) ? yield* this.awaiting(name, values) : yield* this.calling(name, values, frame, s.frame);
          if (this.halted) return { h: true };
          break;
        }
        case 'if': {
          const r = yield* this.flow(this.evaluate(s.c, frame) !== 0 ? s.yes : s.no, frame);
          if (r !== undefined) return r;
          break;
        }
        case 'switch': {
          const v = this.evaluate(s.v, frame);
          const r = yield* this.flow(v < s.cases.length ? s.cases[v] : s.otherwise, frame);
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
            const r = yield* this.flow(s.body, frame);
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
}
