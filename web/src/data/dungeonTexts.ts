const DOS_END = 0x86;
const DOS_FILE_END = 0x1a;

function printable(code: number): string {
  return code >= 0x20 ? String.fromCharCode(code) : '';
}

export function dosDungeonTexts(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  let current = '';
  for (const byte of bytes) {
    if (byte === DOS_FILE_END) break;
    if (byte === DOS_END) {
      texts.push(current);
      current = '';
    } else if (byte !== 0) current += printable(byte & 0x7f);
  }
  if (current) texts.push(current);
  return texts;
}

export function atariDungeonTexts(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  let current = '';
  for (const byte of bytes) {
    if (byte === 0) {
      texts.push(current.replace(/\r?\n/g, ' '));
      current = '';
    } else if (byte === 0x0d || byte === 0x0a || byte >= 0x20) current += String.fromCharCode(byte);
  }
  if (current) texts.push(current.replace(/\r?\n/g, ' '));
  return texts;
}

const C64_LOAD_ADDRESS = 2;

function c64Text(code: number): boolean {
  return code === 0 || (code >= 1 && code <= 26) || (code >= 32 && code <= 63);
}

function c64Letter(code: number): boolean {
  return code >= 1 && code <= 26;
}

export function c64DungeonTexts(bytes: Uint8Array): string[] {
  let best: [number, number] = [0, 0];
  let bestLetters = 0;
  let start = C64_LOAD_ADDRESS;
  while (start < bytes.length) {
    if (!c64Text(bytes[start])) {
      start++;
      continue;
    }
    let end = start;
    let letters = 0;
    while (end < bytes.length && c64Text(bytes[end])) {
      if (end > start && end + 1 < bytes.length && bytes[end] === 32 && c64Letter(bytes[end - 1]) && c64Letter(bytes[end + 1])) letters++;
      end++;
    }
    if (letters > bestLetters) {
      best = [start, end];
      bestLetters = letters;
    }
    start = end;
  }
  const texts: string[] = [];
  let current = '';
  for (let i = best[0]; i < best[1]; i++) {
    const code = bytes[i];
    if (code === 0) {
      texts.push(current);
      current = '';
    } else current += String.fromCharCode(code <= 26 ? code + 64 : code);
  }
  return texts;
}
