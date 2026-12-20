import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';

const R16 = ['ax', 'cx', 'dx', 'bx', 'sp', 'bp', 'si', 'di'];
const R8 = ['al', 'cl', 'dl', 'bl', 'ah', 'ch', 'dh', 'bh'];
const SEG = ['es', 'cs', 'ss', 'ds'];
const ALU = ['add', 'or', 'adc', 'sbb', 'and', 'sub', 'xor', 'cmp'];
const SHIFT = ['rol', 'ror', 'rcl', 'rcr', 'shl', 'shr', 'shl', 'sar'];
const CC = ['o', 'no', 'b', 'nb', 'z', 'nz', 'be', 'a', 's', 'ns', 'p', 'np', 'l', 'ge', 'le', 'g'];
const BASES = ['bx+si', 'bx+di', 'bp+si', 'bp+di', 'si', 'di', 'bp', 'bx'];

const hex = (value: number, digits: number): string => (value >>> 0).toString(16).padStart(digits, '0');
const signed8 = (value: number): number => (value < 128 ? value : value - 256);

export interface Instruction {
  at: number;
  length: number;
  text: string;
}

class Reader {
  at: number;
  readonly bytes: Uint8Array;

  constructor(bytes: Uint8Array, at: number) {
    this.bytes = bytes;
    this.at = at;
  }

  u8(): number {
    return this.bytes[this.at++] ?? 0;
  }

  u16(): number {
    const lo = this.u8();
    return lo | (this.u8() << 8);
  }
}

interface ModRM {
  mod: number;
  reg: number;
  rm: number;
  memory: string;
}

function modrm(r: Reader, prefix: string): ModRM {
  const byte = r.u8();
  const mod = byte >> 6;
  const reg = (byte >> 3) & 7;
  const rm = byte & 7;
  if (mod === 3) return { mod, reg, rm, memory: '' };
  let text: string;
  if (mod === 0 && rm === 6) text = `0x${hex(r.u16(), 4)}`;
  else {
    text = BASES[rm];
    if (mod === 1) {
      const d = signed8(r.u8());
      text += d < 0 ? `-0x${hex(-d, 2)}` : `+0x${hex(d, 2)}`;
    } else if (mod === 2) text += `+0x${hex(r.u16(), 4)}`;
  }
  return { mod, reg, rm, memory: `${prefix}[${text}]` };
}

const reg = (index: number, wide: boolean): string => (wide ? R16[index] : R8[index]);
const operand = (m: ModRM, wide: boolean): string => (m.mod === 3 ? reg(m.rm, wide) : m.memory);

export function decode(bytes: Uint8Array, start: number): Instruction {
  const r = new Reader(bytes, start);
  let segment = '';
  let repeat = '';
  let op = r.u8();
  for (;;) {
    if (op === 0x26 || op === 0x2e || op === 0x36 || op === 0x3e) segment = `${SEG[(op >> 3) & 3]}:`;
    else if (op === 0xf2) repeat = 'repne ';
    else if (op === 0xf3) repeat = 'rep ';
    else if (op === 0xf0) repeat = 'lock ';
    else break;
    op = r.u8();
  }
  const done = (text: string): Instruction => ({ at: start, length: r.at - start, text: repeat + text });
  const rel = (offset: number): string => `0x${hex((r.at + offset - 0) & 0xfffff, 5)}`;
  const mem = (wide: boolean) => modrm(r, segment + (wide ? 'word ' : 'byte '));

  if (op < 0x40 && (op & 7) < 6) {
    const name = ALU[op >> 3];
    const kind = op & 7;
    if (kind === 4) return done(`${name} al, 0x${hex(r.u8(), 2)}`);
    if (kind === 5) return done(`${name} ax, 0x${hex(r.u16(), 4)}`);
    const wide = (kind & 1) === 1;
    const m = mem(wide);
    return done(kind < 2 ? `${name} ${operand(m, wide)}, ${reg(m.reg, wide)}` : `${name} ${reg(m.reg, wide)}, ${operand(m, wide)}`);
  }
  if ((op & 0xe7) === 0x06) return done(`push ${SEG[(op >> 3) & 3]}`);
  if ((op & 0xe7) === 0x07) return done(`pop ${SEG[(op >> 3) & 3]}`);
  if (op === 0x27) return done('daa');
  if (op === 0x2f) return done('das');
  if (op === 0x37) return done('aaa');
  if (op === 0x3f) return done('aas');
  if (op >= 0x40 && op < 0x48) return done(`inc ${R16[op - 0x40]}`);
  if (op >= 0x48 && op < 0x50) return done(`dec ${R16[op - 0x48]}`);
  if (op >= 0x50 && op < 0x58) return done(`push ${R16[op - 0x50]}`);
  if (op >= 0x58 && op < 0x60) return done(`pop ${R16[op - 0x58]}`);
  if (op === 0x60) return done('pusha');
  if (op === 0x61) return done('popa');
  if (op === 0x68) return done(`push 0x${hex(r.u16(), 4)}`);
  if (op === 0x6a) return done(`push 0x${hex(signed8(r.u8()) & 0xffff, 4)}`);
  if (op === 0x69 || op === 0x6b) {
    const m = mem(true);
    const imm = op === 0x69 ? r.u16() : signed8(r.u8()) & 0xffff;
    return done(`imul ${reg(m.reg, true)}, ${operand(m, true)}, 0x${hex(imm, 4)}`);
  }
  if (op >= 0x70 && op < 0x80) {
    const d = signed8(r.u8());
    return done(`j${CC[op - 0x70]} ${rel(d)}`);
  }
  if (op >= 0x80 && op <= 0x83) {
    const wide = op !== 0x80 && op !== 0x82;
    const m = mem(wide);
    const imm = op === 0x81 ? r.u16() : op === 0x83 ? signed8(r.u8()) & 0xffff : r.u8();
    return done(`${ALU[m.reg]} ${operand(m, wide)}, 0x${hex(imm, wide ? 4 : 2)}`);
  }
  if (op === 0x84 || op === 0x85 || op === 0x86 || op === 0x87) {
    const wide = (op & 1) === 1;
    const m = mem(wide);
    return done(`${op < 0x86 ? 'test' : 'xchg'} ${operand(m, wide)}, ${reg(m.reg, wide)}`);
  }
  if (op >= 0x88 && op <= 0x8b) {
    const wide = (op & 1) === 1;
    const m = mem(wide);
    return done(op < 0x8a ? `mov ${operand(m, wide)}, ${reg(m.reg, wide)}` : `mov ${reg(m.reg, wide)}, ${operand(m, wide)}`);
  }
  if (op === 0x8c) {
    const m = mem(true);
    return done(`mov ${operand(m, true)}, ${SEG[m.reg & 3]}`);
  }
  if (op === 0x8d) {
    const m = modrm(r, segment);
    return done(`lea ${reg(m.reg, true)}, ${m.memory}`);
  }
  if (op === 0x8e) {
    const m = mem(true);
    return done(`mov ${SEG[m.reg & 3]}, ${operand(m, true)}`);
  }
  if (op === 0x8f) {
    const m = mem(true);
    return done(`pop ${operand(m, true)}`);
  }
  if (op === 0x90) return done('nop');
  if (op > 0x90 && op < 0x98) return done(`xchg ax, ${R16[op - 0x90]}`);
  if (op === 0x98) return done('cbw');
  if (op === 0x99) return done('cwd');
  if (op === 0x9a) {
    const offset = r.u16();
    const seg = r.u16();
    return done(`call far 0x${hex(seg, 4)}:0x${hex(offset, 4)}`);
  }
  if (op === 0x9b) return done('wait');
  if (op === 0x9c) return done('pushf');
  if (op === 0x9d) return done('popf');
  if (op === 0x9e) return done('sahf');
  if (op === 0x9f) return done('lahf');
  if (op >= 0xa0 && op <= 0xa3) {
    const wide = (op & 1) === 1;
    const address = `${segment}[0x${hex(r.u16(), 4)}]`;
    return done(op < 0xa2 ? `mov ${wide ? 'ax' : 'al'}, ${address}` : `mov ${address}, ${wide ? 'ax' : 'al'}`);
  }
  const strings: Record<number, string> = {
    0xa4: 'movsb',
    0xa5: 'movsw',
    0xa6: 'cmpsb',
    0xa7: 'cmpsw',
    0xaa: 'stosb',
    0xab: 'stosw',
    0xac: 'lodsb',
    0xad: 'lodsw',
    0xae: 'scasb',
    0xaf: 'scasw',
  };
  if (strings[op]) return done(strings[op]);
  if (op === 0xa8) return done(`test al, 0x${hex(r.u8(), 2)}`);
  if (op === 0xa9) return done(`test ax, 0x${hex(r.u16(), 4)}`);
  if (op >= 0xb0 && op < 0xb8) return done(`mov ${R8[op - 0xb0]}, 0x${hex(r.u8(), 2)}`);
  if (op >= 0xb8 && op < 0xc0) return done(`mov ${R16[op - 0xb8]}, 0x${hex(r.u16(), 4)}`);
  if (op === 0xc0 || op === 0xc1) {
    const wide = op === 0xc1;
    const m = mem(wide);
    return done(`${SHIFT[m.reg]} ${operand(m, wide)}, ${r.u8()}`);
  }
  if (op === 0xc2) return done(`ret 0x${hex(r.u16(), 4)}`);
  if (op === 0xc3) return done('ret');
  if (op === 0xc4 || op === 0xc5) {
    const m = modrm(r, segment);
    return done(`${op === 0xc4 ? 'les' : 'lds'} ${reg(m.reg, true)}, ${m.memory}`);
  }
  if (op === 0xc6 || op === 0xc7) {
    const wide = op === 0xc7;
    const m = mem(wide);
    return done(`mov ${operand(m, wide)}, 0x${hex(wide ? r.u16() : r.u8(), wide ? 4 : 2)}`);
  }
  if (op === 0xc8) {
    const size = r.u16();
    return done(`enter 0x${hex(size, 4)}, ${r.u8()}`);
  }
  if (op === 0xc9) return done('leave');
  if (op === 0xca) return done(`retf 0x${hex(r.u16(), 4)}`);
  if (op === 0xcb) return done('retf');
  if (op === 0xcc) return done('int3');
  if (op === 0xcd) return done(`int 0x${hex(r.u8(), 2)}`);
  if (op === 0xce) return done('into');
  if (op === 0xcf) return done('iret');
  if (op >= 0xd0 && op <= 0xd3) {
    const wide = (op & 1) === 1;
    const m = mem(wide);
    return done(`${SHIFT[m.reg]} ${operand(m, wide)}, ${op < 0xd2 ? '1' : 'cl'}`);
  }
  if (op === 0xd4) return done(`aam 0x${hex(r.u8(), 2)}`);
  if (op === 0xd5) return done(`aad 0x${hex(r.u8(), 2)}`);
  if (op === 0xd7) return done('xlat');
  if (op >= 0xd8 && op <= 0xdf) {
    const m = mem(true);
    return done(`fpu 0x${hex(op, 2)}/${m.reg} ${operand(m, true)}`);
  }
  if (op >= 0xe0 && op <= 0xe3) {
    const d = signed8(r.u8());
    return done(`${['loopne', 'loope', 'loop', 'jcxz'][op - 0xe0]} ${rel(d)}`);
  }
  if (op === 0xe4) return done(`in al, 0x${hex(r.u8(), 2)}`);
  if (op === 0xe5) return done(`in ax, 0x${hex(r.u8(), 2)}`);
  if (op === 0xe6) return done(`out 0x${hex(r.u8(), 2)}, al`);
  if (op === 0xe7) return done(`out 0x${hex(r.u8(), 2)}, ax`);
  if (op === 0xe8 || op === 0xe9) {
    const d = r.u16();
    const target = (r.at + (d < 0x8000 ? d : d - 0x10000)) & 0xffff;
    return done(`${op === 0xe8 ? 'call' : 'jmp'} near 0x${hex(target, 4)}`);
  }
  if (op === 0xea) {
    const offset = r.u16();
    const seg = r.u16();
    return done(`jmp far 0x${hex(seg, 4)}:0x${hex(offset, 4)}`);
  }
  if (op === 0xeb) {
    const d = signed8(r.u8());
    return done(`jmp short ${rel(d)}`);
  }
  if (op === 0xec) return done('in al, dx');
  if (op === 0xed) return done('in ax, dx');
  if (op === 0xee) return done('out dx, al');
  if (op === 0xef) return done('out dx, ax');
  if (op === 0xf4) return done('hlt');
  if (op === 0xf5) return done('cmc');
  if (op === 0xf6 || op === 0xf7) {
    const wide = op === 0xf7;
    const m = mem(wide);
    const names = ['test', 'test', 'not', 'neg', 'mul', 'imul', 'div', 'idiv'];
    if (m.reg < 2) return done(`test ${operand(m, wide)}, 0x${hex(wide ? r.u16() : r.u8(), wide ? 4 : 2)}`);
    return done(`${names[m.reg]} ${operand(m, wide)}`);
  }
  const flags: Record<number, string> = { 0xf8: 'clc', 0xf9: 'stc', 0xfa: 'cli', 0xfb: 'sti', 0xfc: 'cld', 0xfd: 'std' };
  if (flags[op]) return done(flags[op]);
  if (op === 0xfe) {
    const m = mem(false);
    return done(`${m.reg === 0 ? 'inc' : 'dec'} ${operand(m, false)}`);
  }
  if (op === 0xff) {
    const m = mem(true);
    const names = ['inc', 'dec', 'call', 'call far', 'jmp', 'jmp far', 'push', '?'];
    return done(`${names[m.reg]} ${operand(m, true)}`);
  }
  return { at: start, length: 1, text: `db 0x${hex(op, 2)}` };
}

export function disassemble86(bytes: Uint8Array, from: number, to: number): string[] {
  const lines: string[] = [];
  let at = from;
  while (at < to) {
    const instruction = decode(bytes, at);
    const raw = Array.from(bytes.subarray(at, at + instruction.length), (b) => hex(b, 2)).join(' ');
    lines.push(`${hex(at, 5)}  ${raw.padEnd(20)}  ${instruction.text}`);
    at += instruction.length;
  }
  return lines;
}

if (process.argv[1]?.endsWith('disasm86.ts')) {
  const [out, fromText, toText] = process.argv.slice(2);
  const file = findImages().dos?.read('wc.exe');
  if (!file || file[0] !== 0x4d || file[1] !== 0x5a || !out || !fromText || !toText) {
    console.error('Usage: npm run disasm86 -- <out.txt|-> <from offset in hex> <to offset in hex>');
    process.exit(1);
  }
  const header = (file[8] | (file[9] << 8)) * 16;
  const image = file.subarray(header);
  const lines = disassemble86(image, parseInt(fromText, 16), Math.min(image.length, parseInt(toText, 16)));
  if (out === '-') console.log(lines.join('\n'));
  else writeFileSync(out, lines.join('\n') + '\n');
}
