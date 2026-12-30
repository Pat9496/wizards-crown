import { DATA_SEGMENT, DungeonMachine, HOOK_ADDRESSES } from '../../dungeonMachine.ts';
import type { Arithmetic, CallFrame, Compare, Expr, LibraryName, Script, ScriptFunction, Stmt } from './script.ts';
import { decode } from './disasm.ts';
import { Runner, ScriptError, libraryProvides } from './runner.ts';

export const ROUTINE_COUNTS = [30, 10, 30, 19, 24, 32, 15, 15, 9, 27, 5, 15];

const FRAME_HELPER = 0x1558;
const HEAP_FREE = 0x21bac;
const FATAL_ERROR = 0x18ef7;
const STMT_LIMIT = 60000;
const DEPTH_LIMIT = 12;
const WORD = 0xffff;
let lifters = 0;
const NEEDS_STACK =
  /too large|address of the frame|indexed frame access|takes \d+ arguments|read of an unset local|frame slot out of range/;

const LIBRARY = new Map<number, LibraryName>([
  [HOOK_ADDRESSES.message, 'message'],
  [HOOK_ADDRESSES.messageText, 'message_text'],
  [HOOK_ADDRESSES.printString, 'message_text'],
  [HOOK_ADDRESSES.messagePair, 'message_pair'],
  [HOOK_ADDRESSES.clear, 'clear'],
  [HOOK_ADDRESSES.yesNo, 'yes_no'],
  [HOOK_ADDRESSES.random, 'random'],
  [HOOK_ADDRESSES.saveState, 'save'],
  [HOOK_ADDRESSES.saveMap, 'save'],
  [HOOK_ADDRESSES.reload, 'save'],
  [HOOK_ADDRESSES.loadFile, 'load_file'],
  [HOOK_ADDRESSES.loadShape, 'load_file'],
  [HOOK_ADDRESSES.waitKey, 'wait_key'],
  [HOOK_ADDRESSES.readKey, 'read_key'],
  [HOOK_ADDRESSES.interrupt, 'interrupt'],
  [HOOK_ADDRESSES.battle, 'battle'],
  [HOOK_ADDRESSES.afterBattle, 'camp'],
  [HEAP_FREE, 'heap_free'],
  [FATAL_ERROR, 'fatal'],
]);

const HOOKED = new Set<number>(Object.values(HOOK_ADDRESSES));

const MOVS_UNROLL = 32;

const PROVIDED = new Set<number>([
  0x1c30, 0x10355, 0x189bd, 0x18cdc, 0x66ec, 0x6196, 0xf0d, 0xb2e, 0xc55, 0x11f0, 0x1540, 0x1575, 0x1091, 0x507, 0x524, 0x540, 0x570, 0x6ef,
  0x12d0, 0x12e3, 0x12f3, 0x1423, 0x1707, 0x1309, 0x1346, 0x15bf, 0x15d2, 0x15df, 0x16f3, 0x16c8, 0x21736,
]);
const PAIR_PROVIDED = new Set<number>([0x1423]);
const REGISTER_ARGUMENTS = new Map<number, Reg[]>([
  [0xb2e, ['bx', 'ax']],
  [0x6ef, ['bx']],
]);

export class Unsupported extends Error {}

const fail = (reason: string): never => {
  throw new Unsupported(reason);
};

type Reg = 'ax' | 'cx' | 'dx' | 'bx' | 'si' | 'di';
const REG16: Record<string, Reg> = { ax: 'ax', cx: 'cx', dx: 'dx', bx: 'bx', si: 'si', di: 'di' };
const REG8: Record<string, [Reg, boolean]> = {
  al: ['ax', false],
  cl: ['cx', false],
  dl: ['dx', false],
  bl: ['bx', false],
  ah: ['ax', true],
  ch: ['cx', true],
  dh: ['dx', true],
  bh: ['bx', true],
};

const num = (v: number): Expr => ({ k: 'n', v: v & WORD });

function usesFrame(e: Expr): boolean {
  if (e.k === 'bp' || e.k === 'entry') return true;
  if (e.k === 'a' || e.k === 'c') return usesFrame(e.a) || usesFrame(e.b);
  if (e.k === 'not' || e.k === 'neg') return usesFrame(e.a);
  return false;
}
const isNum = (e: Expr): e is { k: 'n'; v: number } => e.k === 'n';

function arith(o: Arithmetic, a: Expr, b: Expr): Expr {
  if (isNum(a) && isNum(b)) {
    const x = a.v;
    const y = b.v;
    const sx = (x << 16) >> 16;
    const sy = (y << 16) >> 16;
    const table: Record<Arithmetic, number> = {
      add: x + y,
      sub: x - y,
      and: x & y,
      or: x | y,
      xor: x ^ y,
      shl: x << (y & 31),
      shr: x >>> (y & 31),
      sar: sx >> (y & 31),
      mul: sx * sy,
    };
    return num(table[o]);
  }
  if ((o === 'add' || o === 'or' || o === 'xor' || o === 'sub') && isNum(b) && b.v === 0) return a;
  if ((o === 'add' || o === 'or' || o === 'xor') && isNum(a) && a.v === 0) return b;
  if (o === 'and' && isNum(b) && b.v === 0) return b;
  if (o === 'and' && isNum(b) && a.k === 'a' && a.o === 'and' && isNum(a.b)) return arith('and', a.a, num(a.b.v & b.v));
  if (o === 'and' && isNum(b) && a.k === 'a' && a.o === 'or') return arith('or', arith('and', a.a, b), arith('and', a.b, b));
  if (o === 'and' && isNum(b) && b.v === WORD) return a;
  if (o === 'and' && isNum(a) && a.v === WORD) return b;
  if (o === 'add' && isNum(b) && a.k === 'a' && a.o === 'add' && isNum(a.b)) return arith('add', a.a, num(a.b.v + b.v));
  if (o === 'sub' && isNum(b) && a.k === 'a' && a.o === 'add' && isNum(a.b)) return arith('add', a.a, num(a.b.v - b.v));
  if (o === 'sub' && isNum(b)) return arith('add', a, num(-b.v));
  return { k: 'a', o, a, b };
}

interface Flags {
  a: Expr;
  b: Expr;
  w: 1 | 2;
  compare: boolean;
  carry?: Expr;
}

interface Pending {
  e: Expr;
  saved: boolean;
  segment: boolean;
  undef?: boolean;
}

interface State {
  regs: Record<Reg, Expr | null>;
  locals: Map<number, Expr>;
  pushes: Pending[];
  flags: Flags | null;
  bound: number;
  lowOk: boolean;
  bytes: Set<number>;
  loops: Map<number, LoopVars>;
}

interface LoopVar {
  reg?: Reg;
  slot?: number;
  v: number;
}

interface LoopVars {
  id: number;
  vars: LoopVar[];
}

const EFFECT_DEPTH = 8;
const EFFECT_LIMIT = 4000;
const PARENT: Record<string, Reg> = {
  ax: 'ax',
  al: 'ax',
  ah: 'ax',
  cx: 'cx',
  cl: 'cx',
  ch: 'cx',
  dx: 'dx',
  dl: 'dx',
  dh: 'dx',
  bx: 'bx',
  bl: 'bx',
  bh: 'bx',
  si: 'si',
  di: 'di',
};
const WRITES_FIRST = new Set([
  'mov',
  'add',
  'adc',
  'sub',
  'sbb',
  'and',
  'or',
  'xor',
  'lea',
  'inc',
  'dec',
  'neg',
  'not',
  'shl',
  'shr',
  'sar',
  'rol',
  'ror',
  'rcl',
  'rcr',
]);
const WRITES_NOTHING = new Set([
  'cmp',
  'test',
  'push',
  'nop',
  'clc',
  'stc',
  'cld',
  'std',
  'cli',
  'sti',
  'out',
  'pushf',
  'popf',
  'sahf',
  'cmc',
  'wait',
]);

interface Effects {
  clobbers: Set<Reg>;
}

function scanEffects(memory: Uint8Array, entry: number, cache: Map<number, Effects | null>, depth: number): Effects | null {
  if (cache.has(entry)) return cache.get(entry) ?? null;
  if (depth > EFFECT_DEPTH) return null;
  cache.set(entry, null);
  const written = new Set<Reg>();
  const popped = new Set<Reg>();
  const pushed = new Set<Reg>();
  const pushCount = new Map<Reg, number>();
  const popCount = new Map<Reg, number>();
  let opaque = false;
  const prologue: Reg[] = [];
  const epilogues: Reg[][] = [];
  const seen = new Set<number>();
  const work = [entry];
  let steps = 0;
  const give = (): null => null;
  while (work.length) {
    let at = work.pop()!;
    let leading = at === entry;
    let trailing: Reg[] = [];
    for (;;) {
      if (seen.has(at)) break;
      if (++steps > EFFECT_LIMIT) return give();
      seen.add(at);
      const instruction = decode(memory, at);
      const text = instruction.text;
      const next = at + instruction.length;
      const mnemonic = text.split(' ')[0];
      const rest = text.slice(mnemonic.length + 1);
      const target = (value: number): number => {
        const delta = (value - (next & WORD)) & WORD;
        return next + (delta < 0x8000 ? delta : delta - 0x10000);
      };
      const first = rest.split(',')[0].trim();
      const mark = (name: string): void => {
        const reg = PARENT[name];
        if (reg) written.add(reg);
      };
      if (mnemonic === 'ret' || mnemonic === 'retf') {
        epilogues.push(trailing);
        break;
      }
      if (mnemonic !== 'push') leading = false;
      if (mnemonic !== 'pop') trailing = [];
      if (mnemonic === 'jmp') {
        const m = /^short 0x([0-9a-f]+)$/.exec(rest);
        if (m) {
          at = parseInt(m[1], 16);
          continue;
        }
        const n = /^near 0x([0-9a-f]{4})$/.exec(rest);
        if (!n) return give();
        at = target(parseInt(n[1], 16));
        continue;
      }
      if (/^j[a-z]+$/.test(mnemonic) && /^0x[0-9a-f]+$/.test(rest)) {
        work.push(parseInt(rest.slice(2), 16));
        at = next;
        continue;
      }
      if (mnemonic === 'loop' || mnemonic === 'loope' || mnemonic === 'loopne') {
        written.add('cx');
        work.push(parseInt(rest.slice(2), 16));
        at = next;
        continue;
      }
      if (mnemonic === 'jcxz') {
        work.push(parseInt(rest.slice(2), 16));
        at = next;
        continue;
      }
      if (mnemonic === 'call') {
        const near = /^near 0x([0-9a-f]{4})$/.exec(rest);
        const far = /^far 0x([0-9a-f]{4}):0x([0-9a-f]{4})$/.exec(rest);
        let callee: number;
        if (near) callee = target(parseInt(near[1], 16));
        else if (far) callee = (parseInt(far[1], 16) << 4) + parseInt(far[2], 16);
        else return give();
        const inner = scanEffects(memory, callee, cache, depth + 1);
        if (!inner) opaque = true;
        else for (const r of inner.clobbers) written.add(r);
        at = next;
        continue;
      }
      if (mnemonic === 'push') {
        const reg = PARENT[first];
        if (reg && first.length === 2) {
          pushed.add(reg);
          pushCount.set(reg, (pushCount.get(reg) ?? 0) + 1);
          if (leading) prologue.push(reg);
        }
        at = next;
        continue;
      }
      if (mnemonic === 'pop') {
        const reg = PARENT[first];
        if (reg && first.length === 2) {
          popped.add(reg);
          popCount.set(reg, (popCount.get(reg) ?? 0) + 1);
          trailing.push(reg);
        } else if (!first.includes('[') && first !== 'bp' && !['es', 'ds', 'ss'].includes(first)) return give();
        at = next;
        continue;
      }
      if (mnemonic === 'xchg') {
        for (const part of rest.split(',')) mark(part.trim());
        at = next;
        continue;
      }
      if (WRITES_FIRST.has(mnemonic)) {
        if (!first.includes('[') && !/\[/.test(first)) {
          if (first === 'sp' || first === 'bp') return give();
          if (first === 'es' || first === 'ds' || first === 'ss') {
            at = next;
            continue;
          }
          if (first.startsWith('word ') || first.startsWith('byte ')) {
            at = next;
            continue;
          }
          if (!PARENT[first]) return give();
          mark(first);
        }
        at = next;
        continue;
      }
      if (WRITES_NOTHING.has(mnemonic)) {
        at = next;
        continue;
      }
      const body = text.replace(/^(rep|repne|lock) /, '');
      const repeated = body !== text;
      if (/^(lodsb|lodsw)$/.test(body)) {
        written.add('ax');
        written.add('si');
      } else if (/^(stosb|stosw)$/.test(body)) written.add('di');
      else if (/^(movsb|movsw|cmpsb|cmpsw)$/.test(body)) {
        written.add('si');
        written.add('di');
      } else if (/^(scasb|scasw)$/.test(body)) written.add('di');
      else if (/^(mul|imul|div|idiv)$/.test(mnemonic)) {
        written.add('ax');
        written.add('dx');
      } else if (mnemonic === 'cbw' || mnemonic === 'lahf' || mnemonic === 'xlat') written.add('ax');
      else if (mnemonic === 'cwd') written.add('dx');
      else if (mnemonic === 'in') mark(first);
      else return give();
      if (repeated) written.add('cx');
      at = next;
    }
  }
  for (const r of popped) if (!pushed.has(r)) written.add(r);
  if (opaque) for (const r of ['ax', 'cx', 'dx', 'bx'] as Reg[]) written.add(r);
  const unwind = [...prologue].reverse();
  const balanced =
    epilogues.length > 0 &&
    epilogues.every((pops) => pops.length >= unwind.length && unwind.every((r, k) => pops[pops.length - unwind.length + k] === r));
  if (balanced) for (const r of prologue) if (pushCount.get(r) === 1 && popCount.get(r) === epilogues.length) written.delete(r);
  const result = { clobbers: written };
  cache.set(entry, result);
  return result;
}

export function functionClobbers(memory: Uint8Array, entry: number): string[] | undefined {
  const effects = scanEffects(memory, entry, new Map(), 0);
  return effects ? [...effects.clobbers].sort() : undefined;
}

const clone = (s: State): State => ({
  regs: { ...s.regs },
  locals: new Map(s.locals),
  pushes: [...s.pushes],
  flags: s.flags,
  bound: s.bound,
  lowOk: s.lowOk,
  bytes: s.bytes,
  loops: s.loops,
});

interface Frame {
  argBase: number;
  low: number;
  high: number;
  seen: boolean;
}

interface Context {
  memory: Uint8Array;
  memories: readonly Uint8Array[];
  opaque: Map<string, string>;
  effects: Map<number, Effects | null>;
  real: ReadonlySet<number>;
  liftFunction(physical: number, segmentBase: number, far: boolean, depth: number, stack: boolean): ScriptFunction;
  register(name: string, fn: ScriptFunction): void;
}

const hex = (value: number, digits = 5): string => value.toString(16).padStart(digits, '0');
const functionName = (physical: number): string => `f_${hex(physical)}`;
const stackName = (physical: number): string => `s_${hex(physical)}`;

interface Operand {
  kind: 'reg' | 'imm' | 'mem';
  reg?: Reg;
  high?: boolean;
  wide: boolean;
  value?: number;
  segment?: string;
  base?: string;
  disp?: number;
}

function parseOperand(text: string, wide: boolean): Operand {
  const t = text.trim();
  if (REG16[t]) return { kind: 'reg', reg: REG16[t], wide: true };
  if (REG8[t]) return { kind: 'reg', reg: REG8[t][0], high: REG8[t][1], wide: false };
  if (/^0x[0-9a-f]+$/.test(t)) return { kind: 'imm', value: parseInt(t, 16), wide };
  const m = /^(?:(es|cs|ss|ds):)?(?:(byte|word) )?\[(.+)\]$/.exec(t);
  if (!m) return fail(`operand ${t}`);
  const inner = m[3];
  const memoryWide = m[2] ? m[2] === 'word' : wide;
  const absolute = /^0x([0-9a-f]+)$/.exec(inner);
  if (absolute) return { kind: 'mem', wide: memoryWide, segment: m[1] ?? '', disp: parseInt(absolute[1], 16) };
  const based = /^(bx\+si|bx\+di|bp\+si|bp\+di|bx|si|di|bp)(?:([+-])0x([0-9a-f]+))?$/.exec(inner);
  if (!based) return fail(`address ${inner}`);
  const disp = based[3] ? (based[2] === '-' ? -parseInt(based[3], 16) : parseInt(based[3], 16)) : 0;
  return { kind: 'mem', wide: memoryWide, segment: m[1] ?? '', base: based[1], disp };
}

class Lifter {
  readonly frame: Frame = { argBase: 6, low: 0, high: 0, seen: false };
  private temp = 0;
  private count = 0;
  readonly params = { value: 0 };
  private readonly slots = new Set<number>();
  private readonly loads = new Map<number, Stmt & { k: 'load' }>();
  private readonly headers = new Set<number>();
  private variables = 0;
  private loopCount = 0;
  private frameBytes = 0;
  private readonly id = lifters++;
  private readonly joins = new Set<number>();
  private readonly signatures = new Set<string>();
  private bpOffset: number | undefined;
  private returns = 0;
  private pairReturns = 0;
  private declaredParams = 0;
  ready = false;

  constructor(
    private readonly context: Context,
    private readonly segmentBase: number,
    private readonly far: boolean,
    private readonly depth: number,
    private readonly stack = false,
  ) {
    this.frame.argBase = far ? 6 : 4;
  }

  private emit(out: Stmt[], s: Stmt): void {
    if (++this.count > STMT_LIMIT) fail('too large');
    out.push(s);
  }

  private newTemp(): number {
    return this.temp++;
  }

  private reg(st: State, r: Reg): Expr {
    return st.regs[r] ?? fail(`register ${r} is undefined`);
  }

  private read(st: State, o: Operand): Expr {
    if (o.kind === 'imm') return num(o.value ?? 0);
    if (o.kind !== 'reg') return fail('read of memory');
    const v = this.reg(st, o.reg!);
    if (o.wide) return v;
    return o.high ? arith('shr', v, num(8)) : arith('and', v, num(0xff));
  }

  private write(st: State, o: Operand, value: Expr): void {
    if (o.kind !== 'reg') fail('write to a non-register');
    const r = o.reg!;
    if (!o.wide && st.regs[r] === null) st.regs[r] = num(0);
    if (o.wide) st.regs[r] = value;
    else if (o.high)
      st.regs[r] = arith('or', arith('and', this.reg(st, r), num(0xff)), arith('shl', arith('and', value, num(0xff)), num(8)));
    else st.regs[r] = arith('or', arith('and', this.reg(st, r), num(0xff00)), arith('and', value, num(0xff)));
  }

  private address(st: State, o: Operand): Expr {
    if (this.isStack(o)) return this.stackAddress(st, o);
    if (o.segment && o.segment !== 'ds') fail(`segment ${o.segment}`);
    if (!o.base) return num(o.disp ?? 0);
    if (o.base === 'bp') return fail('address of the frame');
    return arith('add', this.indexed(st, o.base), num(o.disp ?? 0));
  }

  private isStack(o: Operand): boolean {
    return o.segment === 'ss' || (o.base !== undefined && o.base.startsWith('bp') && o.segment !== 'ds');
  }

  private indexed(st: State, base: string): Expr {
    const parts = base.split('+') as Reg[];
    return parts.slice(1).reduce<Expr>((sum, part) => arith('add', sum, this.reg(st, part)), this.reg(st, parts[0]));
  }

  private stackAddress(st: State, o: Operand): Expr {
    if (!this.stack) return fail(o.base === 'bp' ? 'address of the frame' : 'indexed frame access');
    const disp = num(o.disp ?? 0);
    if (!o.base) return disp;
    if (o.base.startsWith('bp')) {
      if (this.bpOffset === undefined) return fail('bp without a frame');
      const rest = o.base.slice(3);
      const frame: Expr = { k: 'bp' };
      return arith('add', rest ? arith('add', frame, this.reg(st, rest as Reg)) : frame, disp);
    }
    return arith('add', this.indexed(st, o.base), disp);
  }

  private noteArgument(o: Operand): void {
    const f = this.frame;
    if (!f.seen || o.base !== 'bp') return;
    const k = o.disp ?? 0;
    if (k >= f.argBase && (k - f.argBase) % 2 === 0) this.params.value = Math.max(this.params.value, (k - f.argBase) / 2 + 1);
  }

  private frameSlot(o: Operand): { key: number; arg?: number } {
    const f = this.frame;
    if (!f.seen) fail('frame before its set-up');
    const k = o.disp ?? 0;
    if (k >= f.argBase) {
      if ((k - f.argBase) % 2 !== 0) fail('odd argument access');
      const i = (k - f.argBase) / 2;
      this.params.value = Math.max(this.params.value, i + 1);
      return { key: k, arg: i };
    }
    if (k < f.low || k >= f.high) fail('frame slot out of range');
    return { key: k };
  }

  private load(st: State, out: Stmt[], o: Operand): Expr {
    if (this.stack && this.isStack(o)) {
      this.noteArgument(o);
      const t = this.newTemp();
      this.emit(out, { k: 'sload', t, w: o.wide ? 2 : 1, at: this.stackAddress(st, o) });
      if (!o.wide) st.bytes.add(t);
      return { k: 't', i: t };
    }
    if (o.base === 'bp' || o.segment === 'ss') {
      if (o.base !== 'bp') fail('stack segment access');
      const slot = this.frameSlot(o);
      const v = st.locals.get(slot.key) ?? (slot.arg !== undefined ? { k: 'arg', i: slot.arg } : fail('read of an unset local'));
      return o.wide ? v : arith('and', v, num(0xff));
    }
    const at = this.address(st, o);
    const t = this.newTemp();
    const load: Stmt & { k: 'load' } = { k: 'load', t, w: o.wide ? 2 : 1, at };
    this.loads.set(t, load);
    this.emit(out, load);
    if (!o.wide) st.bytes.add(t);
    return { k: 't', i: t };
  }

  private storeMem(st: State, out: Stmt[], o: Operand, value: Expr): void {
    if (this.stack && this.isStack(o)) {
      this.noteArgument(o);
      this.emit(out, { k: 'sstore', w: o.wide ? 2 : 1, at: this.stackAddress(st, o), v: o.wide ? value : arith('and', value, num(0xff)) });
      return;
    }
    if (o.base === 'bp' || o.segment === 'ss') {
      if (o.base !== 'bp') fail('stack segment access');
      const slot = this.frameSlot(o);
      const old = st.locals.get(slot.key);
      st.locals.set(slot.key, o.wide ? value : arith('or', old ? arith('and', old, num(0xff00)) : num(0), arith('and', value, num(0xff))));
      if (this.bpOffset !== undefined)
        this.emit(out, {
          k: 'spill',
          w: o.wide ? 2 : 1,
          rel: slot.key - this.bpOffset,
          v: o.wide ? value : arith('and', value, num(0xff)),
        });
      return;
    }
    this.emit(out, { k: 'store', w: o.wide ? 2 : 1, at: this.address(st, o), v: o.wide ? value : arith('and', value, num(0xff)) });
  }

  private source(st: State, out: Stmt[], o: Operand): Expr {
    return o.kind === 'mem' ? this.load(st, out, o) : this.read(st, o);
  }

  private carryOf(st: State): Expr {
    const f = st.flags ?? fail('the carry flag without flags');
    if (f.carry) return f.carry;
    if (f.compare) return { k: 'c', o: 'ult', a: f.a, b: f.b, w: f.w };
    return fail('the carry flag is not known');
  }

  private condition(st: State, code: string): Expr {
    if (code === 'cxz') return { k: 'c', o: 'eq', a: this.reg(st, 'cx'), b: num(0), w: 2 };
    const f = st.flags ?? fail(`${code} without flags`);
    const mk = (o: Compare, a: Expr, b: Expr): Expr => ({ k: 'c', o, a, b, w: f.w });
    if (f.carry && (code === 'b' || code === 'nb')) return { k: 'c', o: code === 'b' ? 'ne' : 'eq', a: f.carry, b: num(0), w: 2 };
    if (f.compare && (code === 's' || code === 'ns')) return mk(code === 's' ? 'lt' : 'ge', arith('sub', f.a, f.b), num(0));
    if (f.compare) {
      const table: Record<string, Compare> = {
        z: 'eq',
        nz: 'ne',
        l: 'lt',
        ge: 'ge',
        le: 'le',
        g: 'gt',
        b: 'ult',
        nb: 'uge',
        be: 'ule',
        a: 'ugt',
      };
      const o = table[code];
      if (!o) fail(`condition ${code} after a comparison`);
      return mk(o, f.a, f.b);
    }
    const zero = num(0);
    const table: Record<string, Compare> = {
      z: 'eq',
      nz: 'ne',
      s: 'lt',
      ns: 'ge',
      l: 'lt',
      ge: 'ge',
      le: 'le',
      g: 'gt',
      be: 'eq',
      a: 'ne',
    };
    const o = table[code];
    if (!o) fail(`condition ${code} after an operation`);
    return mk(o, f.a, zero);
  }

  lift(at: number): ScriptFunction {
    const memory = this.context.memory;
    const st: State = {
      regs: { ax: null, cx: null, dx: null, bx: null, si: null, di: null },
      locals: new Map(),
      pushes: [],
      flags: null,
      bound: -1,
      lowOk: false,
      bytes: new Set(),
      loops: new Map(),
    };
    const first = decode(memory, at).text;
    const body: Stmt[] = [];
    let start = at;
    if (first === 'push bp') {
      const second = decode(memory, at + decode(memory, at).length);
      const lowered = /^sub sp, 0x([0-9a-f]+)$/.exec(second.text);
      if (lowered) {
        const third = decode(memory, at + decode(memory, at).length + second.length);
        if (third.text !== 'mov bp, sp') fail('prologue');
        const n = parseInt(lowered[1], 16);
        start = at + decode(memory, at).length + second.length + third.length;
        this.frame.low = 0;
        this.frame.high = n;
        this.frame.argBase = n + (this.far ? 6 : 4);
        this.frame.seen = true;
        this.frameBytes = 2 + n;
        this.bpOffset = 2 + n;
      } else {
        if (second.text !== 'mov bp, sp') fail('prologue');
        start = at + decode(memory, at).length + second.length;
        const third = decode(memory, start);
        let n = 0;
        const sub = /^sub sp, 0x([0-9a-f]+)$/.exec(third.text);
        if (sub) {
          n = parseInt(sub[1], 16);
          start += third.length;
        }
        this.frame.low = -n;
        this.frame.high = 0;
        this.frame.seen = true;
        this.frameBytes = 2 + n;
        this.bpOffset = 2;
      }
    }
    this.scan(start);
    this.declaredParams = this.declare();
    this.ready = true;
    if (this.stack) this.slots.clear();
    this.walk(body, start, st, new Set(), false);
    const result: ScriptFunction = { params: this.params.value, body, far: this.far, segment: this.segmentBase >> 4 };
    if (this.bpOffset !== undefined) result.bp = this.bpOffset;
    if (this.stack) result.stack = true;
    if (this.returns > 0 && this.pairReturns === this.returns) result.pair = true;
    return result;
  }

  private declare(): number {
    let params = 0;
    if (!this.frame.seen) return params;
    for (const k of this.slots)
      if (k >= this.frame.argBase && (k - this.frame.argBase) % 2 === 0) params = Math.max(params, (k - this.frame.argBase) / 2 + 1);
    return params;
  }

  stub(): ScriptFunction {
    const fn: ScriptFunction = { params: this.declaredParams, body: [], far: this.far, segment: this.segmentBase >> 4 };
    if (this.bpOffset !== undefined) fn.bp = this.bpOffset;
    if (this.stack) fn.stack = true;
    return fn;
  }

  private scan(start: number): void {
    const memory = this.context.memory;
    const seen = new Set<number>();
    const pending = [start];
    let compare = 0;
    let index = 0;
    let search = 0;
    const edges = new Map<number, number>();
    const edge = (to: number): void => void edges.set(to, (edges.get(to) ?? 0) + 1);
    while (pending.length) {
      let at = pending.pop()!;
      while (!seen.has(at) && seen.size < STMT_LIMIT) {
        seen.add(at);
        const ins = decode(memory, at);
        const next = at + ins.length;
        const text = ins.text;
        const slot = /\[bp([+-])0x([0-9a-f]+)\]/.exec(text);
        if (slot) this.slots.add(slot[1] === '-' ? -parseInt(slot[2], 16) : parseInt(slot[2], 16));
        const cmp = /^cmp (?:si|bx|ax), 0x([0-9a-f]+)$/.exec(text);
        if (cmp) compare = parseInt(cmp[1], 16);
        const load = /^mov si, 0x([0-9a-f]+)$/.exec(text);
        if (load) index = parseInt(load[1], 16);
        const keyed = /^cmp ax, cs:word \[si\+0x([0-9a-f]+)\]$/.exec(text);
        if (keyed) {
          search = parseInt(keyed[1], 16) + 2;
          compare = 0;
        }
        if (/^ret/.test(text)) break;
        const jump = /^(j[a-z]+)(?: short| near)? 0x([0-9a-f]+)$/.exec(text);
        if (jump) {
          let to = parseInt(jump[2], 16);
          if (text.includes('near')) to = this.nearTarget(next, to);
          if (to < at || (to === at && jump[1] !== 'jmp')) this.headers.add(to);
          pending.push(to);
          edge(to);
          if (jump[1] === 'jmp') break;
          edge(next);
        } else if (search && text === `jmp cs:word [si+0x${search.toString(16).padStart(4, '0')}]`) {
          for (let k = 0; k < index; k += 4) {
            const entry = this.segmentBase + search + k;
            pending.push(this.segmentBase + (memory[entry] | (memory[entry + 1] << 8)));
          }
          break;
        } else if (/^jmp cs:word \[si\+0x[0-9a-f]{4}\]$/.test(text)) {
          const table = this.segmentBase + parseInt(/0x([0-9a-f]{4})\]$/.exec(text)![1], 16);
          for (let k = 0; k < Math.min(compare, 64); k++)
            pending.push(this.segmentBase + (memory[table + 2 * k] | (memory[table + 2 * k + 1] << 8)));
          break;
        } else if (/^jmp /.test(text) || text === 'hlt') break;
        else edge(next);
        at = next;
      }
    }
    if (this.stack) for (const [to, count] of edges) if (count >= 2 && !this.headers.has(to)) this.joins.add(to);
  }

  private outline(out: Stmt[], at: number, st: State): boolean {
    const first = decode(this.context.memory, at).text;
    if (/^(j[a-z]+|adc|sbb|cmc)\b/.test(first) && !first.startsWith('jmp')) return false;
    const regs = (Object.keys(REG16) as Reg[]).filter((r) => st.regs[r] !== null);
    const mask = regs.join('');
    const within = [...st.loops.values()].map((l) => l.id).join('_');
    const flags = st.flags && this.flagsLive(at) ? st.flags : null;
    const shape = flags ? `_f${flags.compare ? 'c' : 'o'}${flags.w}${flags.carry ? 'k' : ''}` : '';
    const name = `j_${hex(at)}_${this.id}_${mask}${shape}${within ? `_l${within}` : ''}`;
    const flagArgs: Expr[] = flags ? [flags.a, flags.b, ...(flags.carry ? [flags.carry] : [])] : [];
    if (!this.signatures.has(name)) {
      this.signatures.add(name);
      const inside: State = {
        regs: { ax: null, cx: null, dx: null, bx: null, si: null, di: null },
        locals: new Map(),
        pushes: [],
        flags: null,
        bound: -1,
        lowOk: false,
        bytes: st.bytes,
        loops: new Map(st.loops),
      };
      regs.forEach((r, i) => {
        inside.regs[r] = { k: 'arg', i };
      });
      if (flags) {
        const first = regs.length;
        inside.flags = { a: { k: 'arg', i: first }, b: { k: 'arg', i: first + 1 }, w: flags.w, compare: flags.compare };
        if (flags.carry) inside.flags.carry = { k: 'arg', i: first + 2 };
      }
      const body: Stmt[] = [];
      this.walk(body, at, inside, new Set(), true);
      const fn: ScriptFunction = { params: regs.length + flagArgs.length, body, far: this.far, stack: true };
      if (this.bpOffset !== undefined) fn.bp = this.bpOffset;
      this.context.register(name, fn);
    }
    const t = this.newTemp();
    this.emit(out, { k: 'call', t, fn: name, args: [...regs.map((r) => st.regs[r]!), ...flagArgs], cont: true });
    return true;
  }

  private flagsLive(at: number): boolean {
    const memory = this.context.memory;
    let cursor = at;
    for (let k = 0; k < 16; k++) {
      const text = decode(memory, cursor).text;
      if (/^(j(?!mp)[a-z]+|adc|sbb|cmc)\b/.test(text)) return true;
      if (!/^(mov|push|pop|lea|xchg|nop|cld|std|clc|stc)\b/.test(text)) return false;
      cursor += decode(memory, cursor).length;
    }
    return false;
  }

  private nearTarget(next: number, target16: number): number {
    const delta = (target16 - (next & WORD)) & WORD;
    return next + (delta < 0x8000 ? delta : delta - 0x10000);
  }

  private takePushes(st: State, count: number | undefined): Expr[] {
    const items = st.pushes;
    let taken: Pending[];
    if (count === undefined) {
      taken = items.filter((p) => !p.saved);
      st.pushes = items.filter((p) => p.saved);
    } else {
      if (count > items.length) fail('fewer pushes than arguments');
      taken = items.slice(items.length - count);
      st.pushes = items.slice(0, items.length - count);
    }
    if (taken.some((p) => p.undef)) fail('an undefined register is passed as an argument');
    return taken.reverse().map((p) => p.e);
  }

  private arity(at: number): number | undefined {
    const memory = this.context.memory;
    const call = decode(memory, at);
    const after = at + call.length;
    const next = decode(memory, after);
    const m = /^add sp, 0x([0-9a-f]+)$/.exec(next.text);
    if (m && decode(memory, after + next.length).text !== 'pop bp') {
      const n = parseInt(m[1], 16);
      if (n % 2 === 0) return n / 2;
    }
    return undefined;
  }

  private restores(at: number): number {
    const memory = this.context.memory;
    const call = decode(memory, at);
    let cursor = at + call.length;
    if (/^add sp, /.test(decode(memory, cursor).text)) return 0;
    let count = 0;
    let restoring = false;
    for (;;) {
      const next = decode(memory, cursor);
      const m = /^pop (ax|bx|cx|dx|si|di)$/.exec(next.text);
      if (!m) break;
      if (count === 0 && m[1] === 'cx') return 0;
      if (m[1] !== 'cx') restoring = true;
      count++;
      cursor += next.length;
    }
    return restoring ? count : 0;
  }

  private call(out: Stmt[], st: State, physical: number, far: boolean, at: number, segmentBase: number): void {
    const restored = this.restores(at);
    for (let k = 0; k < Math.min(restored, st.pushes.length); k++) {
      const index = st.pushes.length - 1 - k;
      if (!st.pushes[index].segment) st.pushes[index] = { ...st.pushes[index], saved: true };
    }
    if (physical === FRAME_HELPER) {
      const ax = st.regs.ax;
      if (!ax || !isNum(ax)) return fail('frame size is not constant');
      const n = (0x10000 - ax.v) & WORD;
      this.frame.low = 0;
      this.frame.high = n;
      this.frame.argBase = n + (this.far ? 6 : 4);
      this.frame.seen = true;
      this.frameBytes = 2 + n;
      this.bpOffset = 2 + n;
      if (this.stack) {
        const ip = num(at + decode(this.context.memory, at).length - this.segmentBase);
        const cs = num(this.segmentBase >> 4);
        const frame: Expr = { k: 'bp' };
        const below = (distance: number): Expr => arith('add', frame, num(distance));
        this.emit(out, { k: 'sstore', w: 2, at: below(this.bpOffset - 4), v: ip });
        this.emit(out, { k: 'sstore', w: 2, at: below(-2), v: cs });
        this.emit(out, { k: 'sstore', w: 2, at: below(-4), v: ip });
      } else {
        const ip = num(at + decode(this.context.memory, at).length - this.segmentBase);
        const cs = num(this.segmentBase >> 4);
        this.emit(out, { k: 'spill', w: 2, rel: -4, v: ip });
        this.emit(out, { k: 'spill', w: 2, rel: -this.bpOffset - 2, v: cs });
        this.emit(out, { k: 'spill', w: 2, rel: -this.bpOffset - 4, v: ip });
      }
      return;
    }
    const pending = st.pushes.length;
    let consumedSegment = false;
    if (!far && st.pushes.length && st.pushes[st.pushes.length - 1].segment) {
      st.pushes.pop();
      consumedSegment = true;
    }
    const isFar = far || consumedSegment;
    const library = this.context.real.has(physical) ? undefined : LIBRARY.get(physical);
    let fn: string;
    let args: Expr[];
    let pair = false;
    if (library) {
      fn = library;
      const count = this.arity(at);
      const adjusted = count !== undefined && consumedSegment ? count - 1 : count;
      args = this.takePushes(st, adjusted);
    } else {
      let callee: ScriptFunction | undefined;
      fn = functionName(physical);
      if (HOOKED.has(physical) && !this.context.real.has(physical)) {
        fn = `lib_${hex(physical)}`;
        this.context.opaque.set(fn, 'hooked in the interpreter');
      } else if (PROVIDED.has(physical) && !this.context.real.has(physical)) {
        fn = `lib_${hex(physical)}`;
        this.context.opaque.set(fn, 'provided by the engine');
      } else {
        try {
          if (this.stack) {
            try {
              callee = this.context.liftFunction(physical, segmentBase, isFar, this.depth + 1, true);
              fn = stackName(physical);
            } catch (error) {
              if (!(error instanceof Unsupported)) throw error;
              callee = this.context.liftFunction(physical, segmentBase, isFar, this.depth + 1, false);
            }
          } else callee = this.context.liftFunction(physical, segmentBase, isFar, this.depth + 1, false);
        } catch (error) {
          if (!(error instanceof Unsupported)) throw error;
          fn = `lib_${hex(physical)}`;
          this.context.opaque.set(fn, error.message.replace(/@[0-9a-f]+ [^:]*: /g, ''));
        }
      }
      pair = PAIR_PROVIDED.has(physical) || callee?.pair === true;
      const count = this.arity(at);
      const adjusted = count !== undefined && consumedSegment ? count - 1 : count;
      if (adjusted === undefined && callee && callee.params > 0 && st.pushes.length >= callee.params) {
        args = this.takePushes(st, callee.params);
        st.pushes = st.pushes.filter((p) => p.saved);
      } else args = this.takePushes(st, adjusted);
      const registers = REGISTER_ARGUMENTS.get(physical);
      if (registers) args = [...args, ...registers.map((r) => this.reg(st, r))];
      if (callee && args.length < callee.params && !this.stack)
        fail(`callee ${fn} takes ${callee.params} arguments, ${args.length} pushed`);
    }
    const t = this.newTemp();
    const statement: Stmt = { k: 'call', t, fn, args };
    if (pair) statement.t2 = this.newTemp();
    statement.frame = this.callFrame(at, pending, isFar, consumedSegment, HOOKED.has(physical) && !this.context.real.has(physical));
    this.emit(out, statement);
    const effects = library ? null : scanEffects(this.context.memory, physical, this.context.effects, 0);
    if (!effects) {
      st.regs.ax = { k: 't', i: t };
      st.regs.cx = null;
      st.regs.dx = null;
      st.regs.bx = null;
    } else {
      if (effects.clobbers.has('ax')) st.regs.ax = { k: 't', i: t };
      for (const r of ['cx', 'dx', 'bx', 'si', 'di'] as Reg[]) if (effects.clobbers.has(r)) st.regs[r] = null;
    }
    if (statement.t2 !== undefined) st.regs.bx = { k: 't', i: statement.t2 };
    st.flags = null;
  }

  private callFrame(at: number, pending: number, far: boolean, pushedSeg: boolean, hooked: boolean): CallFrame {
    const call = decode(this.context.memory, at);
    const frame: CallFrame = {
      depth: this.frameBytes + 2 * pending + (far && !pushedSeg ? 4 : 2),
      ret: (at + call.length - this.segmentBase) & WORD,
      seg: (this.segmentBase >> 4) & WORD,
    };
    if (far) frame.far = true;
    if (hooked) frame.hooked = true;
    if (pushedSeg) frame.pushedSeg = true;
    return frame;
  }

  private staticValues(e: Expr): number[] {
    const needed = new Map<number, Stmt & { k: 'load' }>();
    const visit = (x: Expr): void => {
      if (x.k === 't') {
        if (needed.has(x.i)) return;
        const load = this.loads.get(x.i) ?? fail('indirect target from a call');
        visit(load.at);
        needed.set(x.i, load);
      } else if (x.k === 'a' || x.k === 'c') {
        visit(x.a);
        visit(x.b);
      } else if (x.k === 'not' || x.k === 'neg') visit(x.a);
      else if (x.k !== 'n') fail('indirect target from an argument');
    };
    visit(e);
    const script: Script = {
      entries: { x: 'f' },
      functions: { f: { params: 0, body: [...needed.values(), { k: 'ret', v: e }] } },
    };
    return this.context.memories.map((memory) => {
      const host = { memory, base: DATA_SEGMENT * 16, events: [], random: () => 0, ask: () => true, key: () => 0 };
      try {
        return new Runner(script, host).run('x', []);
      } catch (error) {
        if (error instanceof ScriptError) return fail(`indirect target: ${error.message}`);
        throw error;
      }
    });
  }

  private callTable(out: Stmt[], st: State, register: Reg, at: number): void {
    const address = this.reg(st, register);
    const values = this.staticValues(address);
    const base = DATA_SEGMENT * 16;
    const targets: Record<string, string> = {};
    this.context.memories.forEach((memory, k) => {
      const place = base + values[k];
      const offset = memory[place] | (memory[place + 1] << 8);
      const segment = memory[place + 2] | (memory[place + 3] << 8);
      const physical = ((segment << 4) + offset) & 0xfffff;
      if (targets[physical] !== undefined) return;
      if (physical >= this.context.memory.length) fail('indirect target outside memory');
      this.context.liftFunction(physical, segment << 4, true, this.depth + 1, false);
      targets[physical] = functionName(physical);
    });
    const count = this.arity(at);
    const pending = st.pushes.length;
    const args = this.takePushes(st, count);
    const t = this.newTemp();
    this.emit(out, { k: 'calltable', t, at: address, targets, args, frame: this.callFrame(at, pending, true, false, false) });
    st.regs.ax = { k: 't', i: t };
    st.regs.cx = null;
    st.regs.dx = null;
    st.regs.bx = null;
    st.flags = null;
  }

  private slotValue(st: State, key: number): Expr | undefined {
    const local = st.locals.get(key);
    if (local) return local;
    const f = this.frame;
    if (key >= f.argBase && (key - f.argBase) % 2 === 0) {
      const i = (key - f.argBase) / 2;
      this.params.value = Math.max(this.params.value, i + 1);
      return { k: 'arg', i };
    }
    return undefined;
  }

  private enterLoop(out: Stmt[], at: number, st: State, seen: Set<number>): void {
    const id = this.loopCount++;
    const vars: LoopVar[] = [];
    const inside = clone(st);
    const from: Expr[] = [];
    for (const r of Object.keys(REG16) as Reg[]) {
      const value = st.regs[r];
      if (!value) continue;
      const v = this.variables++;
      vars.push({ reg: r, v });
      from.push(value);
      inside.regs[r] = { k: 'v', i: v };
    }
    for (const key of [...this.slots].sort((a, b) => a - b)) {
      const value = this.slotValue(st, key);
      if (!value) continue;
      const v = this.variables++;
      vars.push({ slot: key, v });
      from.push(value);
      inside.locals.set(key, { k: 'v', i: v });
    }
    inside.loops = new Map(st.loops).set(at, { id, vars });
    inside.flags = null;
    if (vars.length) this.emit(out, { k: 'assign', v: vars.map((x) => x.v), e: from });
    const body: Stmt[] = [];
    this.walk(body, at, inside, seen, true);
    this.emit(out, { k: 'loop', id, body });
  }

  private searchSwitch(out: Stmt[], at: number, st: State, seen: Set<number>): boolean {
    const memory = this.context.memory;
    const texts: string[] = [];
    const starts: number[] = [];
    let cursor = at;
    for (let k = 0; k < 5; k++) {
      const ins = decode(memory, cursor);
      starts.push(cursor);
      texts.push(ins.text);
      cursor += ins.length;
    }
    const sub = /^sub si, 0x([0-9a-f]+)$/.exec(texts[0]);
    if (!sub) return false;
    const skipped = /^jns 0x([0-9a-f]+)$/.exec(texts[1]);
    const out2 = /^jmp near 0x([0-9a-f]+)$/.exec(texts[2]);
    const direct = /^js 0x([0-9a-f]+)$/.exec(texts[1]);
    let keyIndex = 3;
    let fallback = 0;
    if (skipped && out2) fallback = this.nearTarget(starts[3], parseInt(out2[1], 16));
    else if (direct) {
      keyIndex = 2;
      fallback = parseInt(direct[1], 16);
    } else return false;
    const key = /^cmp ax, cs:word \[si\+0x([0-9a-f]+)\]$/.exec(texts[keyIndex]);
    const retry = /^jnz 0x([0-9a-f]+)$/.exec(texts[keyIndex + 1]);
    if (!key || !retry) return false;
    const jump = /^jmp cs:word \[si\+0x([0-9a-f]+)\]$/.exec(decode(memory, keyIndex === 3 ? cursor : starts[4]).text);
    const stride = parseInt(sub[1], 16);
    const keys = parseInt(key[1], 16);
    if (!jump || parseInt(jump[1], 16) !== keys + 2 || parseInt(retry[1], 16) !== at) return false;
    if (skipped && out2 && parseInt(skipped[1], 16) !== starts[3]) return false;
    const size = st.regs.si;
    if (!size || !isNum(size) || stride <= 0 || size.v % stride !== 0) return fail('search table size');
    const top = size.v;
    const ax = this.reg(st, 'ax');
    const build = (index: number): Stmt[] => {
      if (index < 0) {
        const none = clone(st);
        none.regs.si = num(index);
        none.flags = null;
        const body: Stmt[] = [];
        this.walk(body, fallback, none, new Set(seen), false);
        return body;
      }
      const entry = this.segmentBase + keys + index;
      const value = memory[entry] | (memory[entry + 1] << 8);
      const target = this.segmentBase + (memory[entry + 2] | (memory[entry + 3] << 8));
      const found = clone(st);
      found.regs.si = num(index);
      found.flags = null;
      const yes: Stmt[] = [];
      this.walk(yes, target, found, new Set(seen), false);
      return [{ k: 'if', c: { k: 'c', o: 'eq', a: ax, b: num(value), w: 2 }, yes, no: build(index - stride) }];
    };
    for (const s of build(top - stride)) this.emit(out, s);
    return true;
  }

  private walk(out: Stmt[], start: number, st: State, seen: Set<number>, entered: boolean): void {
    const memory = this.context.memory;
    let at = start;
    let skip = entered;
    for (;;) {
      if (!skip && this.headers.has(at) && this.searchSwitch(out, at, st, seen)) return;
      if (this.stack && !skip && this.joins.has(at) && st.pushes.length === 0 && this.outline(out, at, st)) return;
      if (this.headers.has(at) && !skip) {
        const active = st.loops.get(at);
        if (active) {
          const to: number[] = [];
          const values: Expr[] = [];
          for (const x of active.vars) {
            const value = x.reg ? st.regs[x.reg] : this.slotValue(st, x.slot!);
            if (!value) continue;
            to.push(x.v);
            values.push(value);
          }
          if (to.length) this.emit(out, { k: 'assign', v: to, e: values });
          this.emit(out, { k: 'continue', id: active.id });
          return;
        }
        this.enterLoop(out, at, st, seen);
        return;
      }
      skip = false;
      if (seen.has(at)) fail('loop');
      seen.add(at);
      const ins = decode(memory, at);
      const next = at + ins.length;
      const text = ins.text;
      try {
        const copy = /^rep (movsb|movsw)$/.exec(text);
        if (copy) {
          const count = this.reg(st, 'cx');
          if (!isNum(count)) return fail('prefix');
          if (count.v > MOVS_UNROLL) return fail('prefix');
          const wide = copy[1] === 'movsw';
          for (let k = 0; k < count.v; k++) {
            const value = this.source(st, out, parseOperand(wide ? 'word [si]' : 'byte [si]', wide));
            this.storeMem(st, out, parseOperand(wide ? 'word [di]' : 'byte [di]', wide), value);
            st.regs.si = arith('add', this.reg(st, 'si'), num(wide ? 2 : 1));
            st.regs.di = arith('add', this.reg(st, 'di'), num(wide ? 2 : 1));
          }
          st.regs.cx = num(0);
          at = next;
          continue;
        }
        if (/^(rep|repne|lock) /.test(text)) fail('prefix');
        const space = text.indexOf(' ');
        const op = space < 0 ? text : text.slice(0, space);
        const rest = space < 0 ? '' : text.slice(space + 1);
        const split = (): [string, string] => {
          const parts = /^(.*?), (.*)$/.exec(rest);
          if (!parts) return fail(`operands of ${op}`);
          return [parts[1], parts[2]];
        };
        switch (op) {
          case 'mov': {
            const [d, s] = split();
            if (/^(sp|bp|ds|es|ss|cs)$/.test(d) || /^(sp|bp|ds|es|ss|cs)$/.test(s)) {
              if (d === 'sp' && s === 'bp') break;
              if (d === 'bp' && s === 'sp') break;
              fail(`mov ${d}, ${s}`);
            }
            const wide = !/\bbyte\b/.test(d + s) && !REG8[d] && !REG8[s];
            const dest = parseOperand(d, wide);
            const src = parseOperand(s, wide);
            const value = this.source(st, out, src);
            if (dest.kind === 'mem') this.storeMem(st, out, dest, value);
            else this.write(st, dest, value);
            break;
          }
          case 'lodsb':
          case 'lodsw': {
            const wide = op === 'lodsw';
            const value = this.source(st, out, parseOperand(wide ? 'word [si]' : 'byte [si]', wide));
            this.write(st, parseOperand(wide ? 'ax' : 'al', wide), value);
            st.regs.si = arith('add', this.reg(st, 'si'), num(wide ? 2 : 1));
            break;
          }
          case 'stosb':
          case 'stosw': {
            const wide = op === 'stosw';
            const value = this.read(st, parseOperand(wide ? 'ax' : 'al', wide));
            this.storeMem(st, out, parseOperand(wide ? 'word [di]' : 'byte [di]', wide), value);
            st.regs.di = arith('add', this.reg(st, 'di'), num(wide ? 2 : 1));
            break;
          }
          case 'xchg': {
            const [d, s] = split();
            const wide = !REG8[d] && !REG8[s] && !/\bbyte\b/.test(d + s);
            let first = parseOperand(d, wide);
            let second = parseOperand(s, wide);
            if (first.kind === 'mem') [first, second] = [second, first];
            const a = this.read(st, first);
            const b = this.source(st, out, second);
            if (second.kind === 'mem') this.storeMem(st, out, second, a);
            else this.write(st, second, a);
            this.write(st, first, b);
            break;
          }
          case 'lea': {
            const [d, s] = split();
            const dest = parseOperand(d, true);
            const src = parseOperand(s.replace(/^/, 'word '), true);
            this.write(st, dest, this.address(st, src));
            break;
          }
          case 'xor':
          case 'add':
          case 'sub':
          case 'and':
          case 'or':
          case 'cmp':
          case 'test': {
            const [d, s] = split();
            if (d === 'sp') break;
            const wide = !/\bbyte\b/.test(d + s) && !REG8[d] && !REG8[s];
            const dest = parseOperand(d, wide);
            const src = parseOperand(s, wide);
            const w: 1 | 2 = wide ? 2 : 1;
            if (op === 'xor' && dest.kind === 'reg' && src.kind === 'reg' && dest.reg === src.reg && dest.high === src.high) {
              this.write(st, dest, num(0));
              st.flags = { a: num(0), b: num(0), w, compare: false };
              break;
            }
            const a = this.source(st, out, dest);
            const b = this.source(st, out, src);
            if (op === 'cmp') {
              st.flags = { a, b, w, compare: true };
              break;
            }
            if (op === 'test') {
              st.flags = { a: arith('and', a, b), b: num(0), w, compare: false };
              break;
            }
            const result = arith(op, a, b);
            if (dest.kind === 'mem') this.storeMem(st, out, dest, result);
            else this.write(st, dest, result);
            if (op === 'sub') st.flags = { a, b, w, compare: true };
            else if (op === 'add') st.flags = { a: result, b: num(0), w, compare: false, carry: { k: 'c', o: 'ult', a: result, b: a, w } };
            else st.flags = { a: result, b: num(0), w, compare: false };
            break;
          }
          case 'adc':
          case 'sbb': {
            const [d, s] = split();
            const wide = !/\bbyte\b/.test(d + s) && !REG8[d] && !REG8[s];
            const dest = parseOperand(d, wide);
            const src = parseOperand(s, wide);
            const w: 1 | 2 = wide ? 2 : 1;
            const a = this.source(st, out, dest);
            const b = this.source(st, out, src);
            const carry = this.carryOf(st);
            const add = op === 'adc';
            const result = arith(add ? 'add' : 'sub', arith(add ? 'add' : 'sub', a, b), carry);
            const first: Expr = add ? { k: 'c', o: 'ult', a: result, b: a, w } : { k: 'c', o: 'ult', a, b, w };
            const equal: Expr = add ? { k: 'c', o: 'eq', a: result, b: a, w } : { k: 'c', o: 'eq', a, b, w };
            const out_carry: Expr = arith('or', first, arith('and', equal, carry));
            if (dest.kind === 'mem') this.storeMem(st, out, dest, result);
            else this.write(st, dest, result);
            st.flags = { a: result, b: num(0), w, compare: false, carry: out_carry };
            break;
          }
          case 'inc':
          case 'dec': {
            const wide = !/\bbyte\b/.test(rest) && !REG8[rest];
            const dest = parseOperand(rest, wide);
            const a = this.source(st, out, dest);
            const result = arith(op === 'inc' ? 'add' : 'sub', a, num(1));
            if (dest.kind === 'mem') this.storeMem(st, out, dest, result);
            else this.write(st, dest, result);
            st.flags = { a: result, b: num(0), w: wide ? 2 : 1, compare: false };
            break;
          }
          case 'neg':
          case 'not': {
            const wide = !/\bbyte\b/.test(rest) && !REG8[rest];
            const dest = parseOperand(rest, wide);
            const a = this.source(st, out, dest);
            const result: Expr = op === 'neg' ? { k: 'neg', a } : { k: 'not', a };
            if (dest.kind === 'mem') this.storeMem(st, out, dest, result);
            else this.write(st, dest, result);
            st.flags = { a: result, b: num(0), w: wide ? 2 : 1, compare: false };
            break;
          }
          case 'shl':
          case 'shr':
          case 'sar': {
            const [d, s] = split();
            const wide = !REG8[d] && !/\bbyte\b/.test(d);
            const dest = parseOperand(d, wide);
            const count = s === 'cl' ? this.read(st, parseOperand('cl', false)) : num(/^1$/.test(s) ? 1 : parseInt(s, 16));
            const a = this.source(st, out, dest);
            const result = arith(op, a, count);
            if (dest.kind === 'mem') this.storeMem(st, out, dest, result);
            else this.write(st, dest, result);
            st.flags = { a: result, b: num(0), w: wide ? 2 : 1, compare: false };
            break;
          }
          case 'mul': {
            const byte = /\bbyte\b/.test(rest) || REG8[rest];
            const src = this.source(st, out, parseOperand(rest, !byte));
            const ax = this.reg(st, 'ax');
            if (byte) st.regs.ax = arith('mul', arith('and', ax, num(0xff)), arith('and', src, num(0xff)));
            else {
              st.regs.ax = arith('mul', ax, src);
              st.regs.dx = null;
            }
            st.flags = null;
            break;
          }
          case 'imul': {
            if (rest.includes(',')) fail('three-operand imul');
            const src = parseOperand(rest, true);
            st.regs.ax = arith('mul', this.reg(st, 'ax'), this.source(st, out, src));
            st.regs.dx = null;
            st.flags = null;
            break;
          }
          case 'idiv': {
            if (/\bbyte\b/.test(rest) || REG8[rest]) fail('byte idiv');
            const ax = this.reg(st, 'ax');
            if (JSON.stringify(st.regs.dx) !== JSON.stringify(arith('sar', ax, num(15)))) fail('idiv of a wide dividend');
            const divisor = this.source(st, out, parseOperand(rest, true));
            const quotient = this.newTemp();
            this.emit(out, { k: 'call', t: quotient, fn: 'divide', args: [ax, divisor] });
            const remainder = this.newTemp();
            this.emit(out, { k: 'call', t: remainder, fn: 'remainder', args: [ax, divisor] });
            st.regs.ax = { k: 't', i: quotient };
            st.regs.dx = { k: 't', i: remainder };
            st.flags = null;
            break;
          }
          case 'div': {
            if (/\bbyte\b/.test(rest) || REG8[rest]) {
              const dividend = this.reg(st, 'ax');
              const divisor = this.source(st, out, parseOperand(rest, false));
              const quotient = this.newTemp();
              this.emit(out, { k: 'call', t: quotient, fn: 'udivide', args: [dividend, divisor] });
              const remainder = this.newTemp();
              this.emit(out, { k: 'call', t: remainder, fn: 'uremainder', args: [dividend, divisor] });
              st.regs.ax = arith(
                'or',
                arith('and', { k: 't', i: quotient }, num(0xff)),
                arith('shl', arith('and', { k: 't', i: remainder }, num(0xff)), num(8)),
              );
              st.flags = null;
              break;
            }
            const ax = this.reg(st, 'ax');
            const high = this.reg(st, 'dx');
            if (!isNum(high) || high.v !== 0) fail('div of a wide dividend');
            const divisor = this.source(st, out, parseOperand(rest, true));
            const quotient = this.newTemp();
            this.emit(out, { k: 'call', t: quotient, fn: 'udivide', args: [ax, divisor] });
            const remainder = this.newTemp();
            this.emit(out, { k: 'call', t: remainder, fn: 'uremainder', args: [ax, divisor] });
            st.regs.ax = { k: 't', i: quotient };
            st.regs.dx = { k: 't', i: remainder };
            st.flags = null;
            break;
          }
          case 'cbw': {
            const al = arith('and', this.reg(st, 'ax'), num(0xff));
            st.regs.ax = arith('sub', arith('xor', al, num(0x80)), num(0x80));
            break;
          }
          case 'cwd':
            st.regs.dx = arith('sar', this.reg(st, 'ax'), num(15));
            break;
          case 'push': {
            const before = st.pushes.length;
            if (rest === 'cs') st.pushes.push({ e: num(this.segmentBase >> 4), saved: false, segment: true });
            else if (rest === 'bp') break;
            else if (REG16[rest] && !st.regs[REG16[rest]]) {
              if (this.stack) fail(`register ${REG16[rest]} is undefined`);
              st.pushes.push({ e: num(0), saved: true, segment: false, undef: true });
            } else if (REG16[rest]) st.pushes.push({ e: this.reg(st, REG16[rest]), saved: rest === 'si' || rest === 'di', segment: false });
            else if (/^0x[0-9a-f]+$/.test(rest)) st.pushes.push({ e: num(parseInt(rest, 16)), saved: false, segment: false });
            else {
              const o = parseOperand(rest, true);
              st.pushes.push({ e: this.source(st, out, o), saved: false, segment: false });
            }
            if (this.stack) {
              const at = arith('add', { k: 'entry' }, num(-(this.frameBytes + 2 * (before + 1))));
              this.emit(out, { k: 'sstore', w: 2, at, v: st.pushes[st.pushes.length - 1].e });
            }
            break;
          }
          case 'pop': {
            if (rest === 'bp') break;
            if (!REG16[rest]) return fail(`pop ${rest}`);
            const p = st.pushes.pop();
            if (!p) return fail('pop without push');
            st.regs[REG16[rest]] = p.undef ? null : p.e;
            break;
          }
          case 'call': {
            if (rest.startsWith('far ')) {
              const indirect = /^far word \[(bx|si|di)\]$/.exec(rest);
              if (indirect) {
                this.callTable(out, st, indirect[1] as Reg, at);
                break;
              }
              const m = /^far 0x([0-9a-f]{4}):0x([0-9a-f]{4})$/.exec(rest);
              if (!m) return fail('indirect far call');
              const segment = parseInt(m[1], 16);
              const physical = ((segment << 4) + parseInt(m[2], 16)) & 0xfffff;
              this.call(out, st, physical, true, at, segment << 4);
            } else {
              const m = /^near 0x([0-9a-f]{4})$/.exec(rest);
              if (!m) return fail('indirect call');
              this.call(out, st, this.nearTarget(next, parseInt(m[1], 16)), false, at, this.segmentBase);
            }
            break;
          }
          case 'ret':
          case 'retf': {
            const ax = st.regs.ax;
            const bx = st.regs.bx;
            const statement: Stmt = ax ? { k: 'ret', v: ax } : { k: 'ret' };
            this.returns++;
            if (bx && !usesFrame(bx)) {
              statement.v2 = bx;
              this.pairReturns++;
            }
            this.emit(out, statement);
            return;
          }
          case 'jmp': {
            if (rest.startsWith('cs:word [si+')) {
              const m = /^cs:word \[si\+0x([0-9a-f]{4})\]$/.exec(rest);
              if (!m || st.bound <= 0) return fail('jump table bound');
              const index = this.reg(st, 'si');
              if (index.k !== 'a' || index.o !== 'shl' || !isNum(index.b) || index.b.v !== 1) return fail('jump table index');
              const table = this.segmentBase + parseInt(m[1], 16);
              const cases: Stmt[][] = [];
              for (let k = 0; k < st.bound; k++) {
                const target = this.segmentBase + (memory[table + 2 * k] | (memory[table + 2 * k + 1] << 8));
                const branch: Stmt[] = [];
                this.walk(branch, target, clone(st), new Set(seen), false);
                cases.push(branch);
              }
              this.emit(out, { k: 'switch', v: index.a, cases, otherwise: [{ k: 'ret' }] });
              return;
            }
            const m = /^(?:short |near )?0x([0-9a-f]+)$/.exec(rest);
            if (!m) return fail(`jmp ${rest}`);
            if (!rest.startsWith('near') && parseInt(m[1], 16) === at) {
              this.emit(out, { k: 'halt' });
              return;
            }
            if (rest.startsWith('near')) {
              at = this.nearTarget(next, parseInt(m[1], 16));
              continue;
            }
            at = parseInt(m[1], 16);
            continue;
          }
          case 'hlt':
            return fail('hlt');
          default: {
            const code = /^j([a-z]+)$/.exec(op);
            if (code && /^0x[0-9a-f]+$/.test(rest.replace(/^short /, ''))) {
              const target = parseInt(rest.replace(/^short /, ''), 16);
              const cc = code[1];
              const c = this.condition(st, cc);
              const yes: Stmt[] = [];
              const taken = clone(st);
              const no: Stmt[] = [];
              const after = clone(st);
              if (c.k === 'c' && isNum(c.b)) {
                const limit = c.b.v;
                if (cc === 'nb' || cc === 'ae') after.bound = limit;
                else if (cc === 'a') after.bound = limit + 1;
                else if (cc === 'b') taken.bound = limit;
                else if (cc === 'l' && st.flags?.compare) {
                  after.lowOk = true;
                  if (st.lowOk) taken.bound = limit;
                } else if ((cc === 'ge' || cc === 'nl') && st.flags?.compare) {
                  taken.lowOk = true;
                  if (st.lowOk) after.bound = limit;
                }
              }
              this.walk(yes, target, taken, new Set(seen), false);
              this.walk(no, next, after, seen, false);
              this.emit(out, { k: 'if', c, yes, no });
              return;
            }
            const known = new Set(['cld', 'std', 'clc', 'stc', 'cli', 'sti', 'nop']);
            if (known.has(op)) break;
            return fail(`instruction ${op}`);
          }
        }
        at = next;
      } catch (error) {
        if (error instanceof Unsupported && !error.message.startsWith('@')) throw new Unsupported(`@${hex(at)} ${text}: ${error.message}`);
        throw error;
      }
    }
  }
}

export interface Extraction {
  script: Script;
  failures: Record<string, string>;
  opaque: Record<string, string>;
}

class Extractor {
  readonly functions = new Map<number, ScriptFunction | Unsupported>();
  readonly frames = new Map<number, ScriptFunction | Unsupported>();
  readonly extras = new Map<string, ScriptFunction>();
  readonly active = new Set<number>();
  private readonly owners = new Map<number, Lifter>();
  readonly opaque = new Map<string, string>();
  readonly context: Context;

  constructor(memories: readonly Uint8Array[], real: ReadonlySet<number> = new Set()) {
    this.context = {
      memory: memories[0],
      memories,
      opaque: this.opaque,
      effects: new Map(),
      real,
      liftFunction: (physical, segmentBase, far, depth, stack) => this.lift(physical, segmentBase, far, depth, stack),
      register: (name, fn) => {
        this.extras.set(name, fn);
      },
    };
  }

  lift(physical: number, segmentBase: number, far: boolean, depth: number, stack = false): ScriptFunction {
    const cache = stack ? this.frames : this.functions;
    const cached = cache.get(physical);
    if (cached instanceof Unsupported) throw new Unsupported(`callee ${functionName(physical)}: ${cached.message}`);
    if (cached) return cached;
    const key = stack ? -physical - 1 : physical;
    if (this.active.has(key)) {
      const owner = this.owners.get(key);
      if (!owner?.ready) fail('recursion');
      return owner!.stub();
    }
    if (depth > DEPTH_LIMIT) fail('callee depth');
    this.active.add(key);
    try {
      let fn: ScriptFunction;
      const provided = !this.context.real.has(physical) && libraryProvides(`lib_${hex(physical)}`);
      const attempt = (useStack: boolean): ScriptFunction => {
        const lifter = new Lifter(this.context, segmentBase, far, depth, useStack);
        this.owners.set(key, lifter);
        try {
          return lifter.lift(physical);
        } finally {
          this.owners.delete(key);
        }
      };
      if (stack) {
        if (provided) fail('provided by the engine');
        fn = attempt(true);
      } else {
        try {
          fn = attempt(false);
        } catch (error) {
          if (provided || !(error instanceof Unsupported) || !NEEDS_STACK.test(error.message)) throw error;
          fn = attempt(true);
        }
      }
      cache.set(physical, fn);
      return fn;
    } catch (error) {
      if (error instanceof Unsupported) cache.set(physical, error);
      throw error;
    } finally {
      this.active.delete(key);
    }
  }
}

function dosMachines(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): DungeonMachine[] {
  return ROUTINE_COUNTS.map((_, letter) => {
    const name = String.fromCharCode(97 + letter);
    return new DungeonMachine({
      exe,
      letter,
      map: dungeon(`dmap${name}.src`),
      extras: dungeon(`hardata${name}.src`),
      settings: dungeon(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
      records,
      ...(header ? { header } : {}),
      random: () => 0,
      ask: () => true,
    });
  });
}

export interface FunctionTarget {
  segment: number;
  offset: number;
}

export function extractFunctions(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
  targets: Readonly<Record<string, FunctionTarget>>,
  real: readonly number[] = [],
): Extraction {
  const machines = dosMachines(exe, records, header, dungeon);
  const extractor = new Extractor(
    machines.map((machine) => machine.cpu.memory),
    new Set(real),
  );
  const entries: Record<string, string> = {};
  const failures: Record<string, string> = {};
  for (const [label, target] of Object.entries(targets)) {
    const physical = ((target.segment << 4) + target.offset) & 0xfffff;
    try {
      extractor.lift(physical, target.segment << 4, true, 0);
      entries[label] = functionName(physical);
    } catch (error) {
      if (!(error instanceof Unsupported)) throw error;
      failures[label] = error.message;
    }
  }
  const functions: Record<string, ScriptFunction> = {};
  for (const [physical, fn] of extractor.functions) if (!(fn instanceof Unsupported)) functions[functionName(physical)] = fn;
  for (const [physical, fn] of extractor.frames) if (!(fn instanceof Unsupported)) functions[stackName(physical)] = fn;
  for (const [name, fn] of extractor.extras) functions[name] = fn;
  return { script: { entries, functions }, failures, opaque: Object.fromEntries(extractor.opaque) };
}

export function extractDos(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): Extraction {
  const functions: Record<string, ScriptFunction> = {};
  const entries: Record<string, string> = {};
  const failures: Record<string, string> = {};
  const machines = dosMachines(exe, records, header, dungeon);
  const extractor = new Extractor(machines.map((machine) => machine.cpu.memory));
  ROUTINE_COUNTS.forEach((count, letter) => {
    const name = String.fromCharCode(97 + letter);
    const machine = machines[letter];
    for (let routine = 0; routine < count; routine++) {
      const label = `${name.toUpperCase()}${routine}`;
      const handler = machine.handler(routine);
      const physical = ((handler.segment << 4) + handler.offset) & 0xfffff;
      try {
        extractor.lift(physical, handler.segment << 4, true, 0);
        entries[label] = functionName(physical);
      } catch (error) {
        if (!(error instanceof Unsupported)) throw error;
        failures[label] = error.message;
      }
    }
  });
  for (const [physical, fn] of extractor.functions) if (!(fn instanceof Unsupported)) functions[functionName(physical)] = fn;
  for (const [physical, fn] of extractor.frames) if (!(fn instanceof Unsupported)) functions[stackName(physical)] = fn;
  for (const [name, fn] of extractor.extras) functions[name] = fn;
  return { script: { entries, functions }, failures, opaque: Object.fromEntries(extractor.opaque) };
}
