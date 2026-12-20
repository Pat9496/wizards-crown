import { writeFileSync } from 'node:fs';
import { c64Files } from '../src/data/c64.ts';
import { findImages } from '../src/data/files.ts';

type Mode = 'imp' | 'acc' | 'imm' | 'zp' | 'zpx' | 'zpy' | 'abs' | 'abx' | 'aby' | 'ind' | 'inx' | 'iny' | 'rel';

const TABLE: Record<number, [string, Mode]> = {};
function define(name: string, codes: Partial<Record<Mode, number>>): void {
  for (const [mode, code] of Object.entries(codes)) TABLE[code] = [name, mode as Mode];
}
define('ADC', { imm: 0x69, zp: 0x65, zpx: 0x75, abs: 0x6d, abx: 0x7d, aby: 0x79, inx: 0x61, iny: 0x71 });
define('AND', { imm: 0x29, zp: 0x25, zpx: 0x35, abs: 0x2d, abx: 0x3d, aby: 0x39, inx: 0x21, iny: 0x31 });
define('ASL', { acc: 0x0a, zp: 0x06, zpx: 0x16, abs: 0x0e, abx: 0x1e });
define('BCC', { rel: 0x90 });
define('BCS', { rel: 0xb0 });
define('BEQ', { rel: 0xf0 });
define('BIT', { zp: 0x24, abs: 0x2c });
define('BMI', { rel: 0x30 });
define('BNE', { rel: 0xd0 });
define('BPL', { rel: 0x10 });
define('BRK', { imp: 0x00 });
define('BVC', { rel: 0x50 });
define('BVS', { rel: 0x70 });
define('CLC', { imp: 0x18 });
define('CLD', { imp: 0xd8 });
define('CLI', { imp: 0x58 });
define('CLV', { imp: 0xb8 });
define('CMP', { imm: 0xc9, zp: 0xc5, zpx: 0xd5, abs: 0xcd, abx: 0xdd, aby: 0xd9, inx: 0xc1, iny: 0xd1 });
define('CPX', { imm: 0xe0, zp: 0xe4, abs: 0xec });
define('CPY', { imm: 0xc0, zp: 0xc4, abs: 0xcc });
define('DEC', { zp: 0xc6, zpx: 0xd6, abs: 0xce, abx: 0xde });
define('DEX', { imp: 0xca });
define('DEY', { imp: 0x88 });
define('EOR', { imm: 0x49, zp: 0x45, zpx: 0x55, abs: 0x4d, abx: 0x5d, aby: 0x59, inx: 0x41, iny: 0x51 });
define('INC', { zp: 0xe6, zpx: 0xf6, abs: 0xee, abx: 0xfe });
define('INX', { imp: 0xe8 });
define('INY', { imp: 0xc8 });
define('JMP', { abs: 0x4c, ind: 0x6c });
define('JSR', { abs: 0x20 });
define('LDA', { imm: 0xa9, zp: 0xa5, zpx: 0xb5, abs: 0xad, abx: 0xbd, aby: 0xb9, inx: 0xa1, iny: 0xb1 });
define('LDX', { imm: 0xa2, zp: 0xa6, zpy: 0xb6, abs: 0xae, aby: 0xbe });
define('LDY', { imm: 0xa0, zp: 0xa4, zpx: 0xb4, abs: 0xac, abx: 0xbc });
define('LSR', { acc: 0x4a, zp: 0x46, zpx: 0x56, abs: 0x4e, abx: 0x5e });
define('NOP', { imp: 0xea });
define('ORA', { imm: 0x09, zp: 0x05, zpx: 0x15, abs: 0x0d, abx: 0x1d, aby: 0x19, inx: 0x01, iny: 0x11 });
define('PHA', { imp: 0x48 });
define('PHP', { imp: 0x08 });
define('PLA', { imp: 0x68 });
define('PLP', { imp: 0x28 });
define('ROL', { acc: 0x2a, zp: 0x26, zpx: 0x36, abs: 0x2e, abx: 0x3e });
define('ROR', { acc: 0x6a, zp: 0x66, zpx: 0x76, abs: 0x6e, abx: 0x7e });
define('RTI', { imp: 0x40 });
define('RTS', { imp: 0x60 });
define('SBC', { imm: 0xe9, zp: 0xe5, zpx: 0xf5, abs: 0xed, abx: 0xfd, aby: 0xf9, inx: 0xe1, iny: 0xf1 });
define('SEC', { imp: 0x38 });
define('SED', { imp: 0xf8 });
define('SEI', { imp: 0x78 });
define('STA', { zp: 0x85, zpx: 0x95, abs: 0x8d, abx: 0x9d, aby: 0x99, inx: 0x81, iny: 0x91 });
define('STX', { zp: 0x86, zpy: 0x96, abs: 0x8e });
define('STY', { zp: 0x84, zpx: 0x94, abs: 0x8c });
define('TAX', { imp: 0xaa });
define('TAY', { imp: 0xa8 });
define('TSX', { imp: 0xba });
define('TXA', { imp: 0x8a });
define('TXS', { imp: 0x9a });
define('TYA', { imp: 0x98 });

const SIZE: Record<Mode, number> = {
  imp: 1,
  acc: 1,
  imm: 2,
  zp: 2,
  zpx: 2,
  zpy: 2,
  inx: 2,
  iny: 2,
  rel: 2,
  abs: 3,
  abx: 3,
  aby: 3,
  ind: 3,
};
const hex = (value: number, digits: number): string => value.toString(16).toUpperCase().padStart(digits, '0');

function operand(mode: Mode, bytes: Uint8Array, at: number, address: number): string {
  const lo = bytes[at + 1] ?? 0;
  const word = lo | ((bytes[at + 2] ?? 0) << 8);
  switch (mode) {
    case 'imp':
      return '';
    case 'acc':
      return 'A';
    case 'imm':
      return `#$${hex(lo, 2)}`;
    case 'zp':
      return `$${hex(lo, 2)}`;
    case 'zpx':
      return `$${hex(lo, 2)},X`;
    case 'zpy':
      return `$${hex(lo, 2)},Y`;
    case 'abs':
      return `$${hex(word, 4)}`;
    case 'abx':
      return `$${hex(word, 4)},X`;
    case 'aby':
      return `$${hex(word, 4)},Y`;
    case 'ind':
      return `($${hex(word, 4)})`;
    case 'inx':
      return `($${hex(lo, 2)},X)`;
    case 'iny':
      return `($${hex(lo, 2)}),Y`;
    case 'rel':
      return `$${hex((address + 2 + (lo < 128 ? lo : lo - 256)) & 0xffff, 4)}`;
  }
}

export function disassemble(bytes: Uint8Array, load: number, from = 0, to = bytes.length): string[] {
  const lines: string[] = [];
  let at = from;
  while (at < to) {
    const address = load + at;
    const entry = TABLE[bytes[at]];
    if (!entry || at + SIZE[entry[1]] > bytes.length) {
      lines.push(`${hex(address, 4)}  ${hex(bytes[at], 2)}        .BYTE $${hex(bytes[at], 2)}`);
      at++;
      continue;
    }
    const [name, mode] = entry;
    const size = SIZE[mode];
    const raw = Array.from(bytes.subarray(at, at + size), (b) => hex(b, 2)).join(' ');
    lines.push(`${hex(address, 4)}  ${raw.padEnd(8)}  ${name} ${operand(mode, bytes, at, address)}`.trimEnd());
    at += size;
  }
  return lines;
}

export function trace(bytes: Uint8Array, load: number, entries: number[]): string[] {
  const starts = new Set<number>();
  const queue = entries.map((e) => e - load).filter((e) => e >= 0 && e < bytes.length);
  while (queue.length > 0) {
    let at = queue.pop()!;
    while (at >= 0 && at < bytes.length && !starts.has(at)) {
      const entry = TABLE[bytes[at]];
      if (!entry) break;
      const [name, mode] = entry;
      const size = SIZE[mode];
      if (at + size > bytes.length) break;
      starts.add(at);
      const word = bytes[at + 1] | ((bytes[at + 2] ?? 0) << 8);
      if (mode === 'rel') {
        const offset = bytes[at + 1] < 128 ? bytes[at + 1] : bytes[at + 1] - 256;
        queue.push(at + 2 + offset);
      }
      if (name === 'JSR') queue.push(word - load);
      if (name === 'JMP' && mode === 'abs') queue.push(word - load);
      if (name === 'JMP' || name === 'RTS' || name === 'RTI' || name === 'BRK') break;
      at += size;
    }
  }
  const lines: string[] = [];
  let at = 0;
  while (at < bytes.length) {
    if (starts.has(at)) {
      lines.push(...disassemble(bytes, load, at, at + SIZE[TABLE[bytes[at]][1]]));
      at += SIZE[TABLE[bytes[at]][1]];
      continue;
    }
    let end = at;
    while (end < bytes.length && !starts.has(end)) end++;
    for (let row = at; row < end; row += 8) {
      const chunk = Array.from(bytes.subarray(row, Math.min(end, row + 8)), (b) => `$${hex(b, 2)}`);
      lines.push(`${hex(load + row, 4)}  .BYTE ${chunk.join(',')}`);
    }
    at = end;
  }
  return lines;
}

if (process.argv[1]?.endsWith('disasm.ts')) {
  const [name, out, fromText, toText, ...entryTexts] = process.argv.slice(2);
  const file = name ? c64Files(findImages())?.readFromCartridge(name) : undefined;
  if (!file) {
    console.error('Usage: npm run disasm -- <cartridge file name> [out.txt] [from address] [to address]');
    process.exit(1);
  }
  const load = file[0] | (file[1] << 8);
  const body = file.subarray(2);
  const from = fromText ? parseInt(fromText, 16) - load : 0;
  const to = toText ? parseInt(toText, 16) - load : body.length;
  const lines =
    fromText === 'trace'
      ? trace(
          body,
          load,
          [toText, ...entryTexts].filter((t): t is string => Boolean(t)).map((t) => parseInt(t, 16)),
        )
      : disassemble(body, load, Math.max(0, from), Math.min(body.length, to));
  if (out && out !== '-') writeFileSync(out, lines.join('\n') + '\n');
  else console.log(lines.join('\n'));
}
