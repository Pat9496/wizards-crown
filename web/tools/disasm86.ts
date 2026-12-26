import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';
import { decode, hex } from '../src/game/dungeon/routines/disasm.ts';

export { decode };
export type { Instruction } from '../src/game/dungeon/routines/disasm.ts';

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
