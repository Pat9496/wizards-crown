export const SCREEN_ROWS = 24;
export const SCREEN_COLS = 40;

const DOS_PAGE = 1024;
const DOS_ROW_STRIDE = 128;
const C64_LOAD_ADDRESS = 2;

function trim(rows: string[]): string[] {
  const out = rows.map((r) => r.trimEnd());
  while (out.length > 0 && out[out.length - 1] === '') out.pop();
  return out;
}

export function dosScreen(raw: Uint8Array): string[] {
  if (raw.length !== DOS_PAGE) throw new Error('A DOS text screen is 1,024 bytes');
  const rows: string[] = [];
  for (let r = 0; r < SCREEN_ROWS; r++) {
    const at = DOS_ROW_STRIDE * (r % 8) + SCREEN_COLS * Math.floor(r / 8);
    rows.push(Array.from(raw.subarray(at, at + SCREEN_COLS), (b) => String.fromCharCode(b & 0x7f)).join(''));
  }
  return trim(rows);
}

function screenCode(code: number): string {
  const v = code & 0x7f;
  if (v === 0) return '@';
  if (v < 27) return String.fromCharCode(64 + v);
  if (v < 32) return '[£]↑←'[v - 27];
  return String.fromCharCode(v);
}

export function c64Screen(raw: Uint8Array): string[] {
  if (raw.length !== C64_LOAD_ADDRESS + DOS_PAGE) throw new Error('A C64 text screen is a load address and 1,024 bytes');
  const rows: string[] = [];
  for (let r = 0; r < SCREEN_ROWS; r++) {
    const at = C64_LOAD_ADDRESS + SCREEN_COLS * r;
    rows.push(Array.from(raw.subarray(at, at + SCREEN_COLS), screenCode).join(''));
  }
  return trim(rows);
}

export function atariScreen(raw: Uint8Array): string[] {
  return trim(new TextDecoder('latin1').decode(raw).replaceAll('\0', '').split('\r\n'));
}

export function atariPages(raw: Uint8Array): string[][] {
  const pages: string[][] = [];
  let start = 0;
  for (let i = 0; i < raw.length; i++)
    if (raw[i] === 0) {
      if (i > start) pages.push(atariScreen(raw.subarray(start, i)));
      start = i + 1;
    }
  if (start < raw.length) pages.push(atariScreen(raw.subarray(start)));
  return pages;
}
