export const MONSTER_COUNT = 76;
export const MONSTER_STATS = 35;

export interface MonsterRecord {
  name: string;
  stats: Uint8Array;
}

const DOS_NAME = 21;
const ATARI_NAME = 20;
const ATARI_FIRST = 729;
const C64_NAME = 20;
const C64_FIRST = 4239;

function cleanName(raw: string): string {
  return raw
    .replace(/^\s+/, '')
    .replace(/^(AN|A)\s+/, '')
    .trim();
}

function ascii(raw: Uint8Array): string {
  let out = '';
  for (const b of raw) {
    if (b === 0) break;
    out += String.fromCharCode(b);
  }
  return out;
}

function screen(raw: Uint8Array): string {
  let out = '';
  for (const b of raw) {
    const v = b & 0x7f;
    if (v === 0) break;
    out += v < 27 ? String.fromCharCode(64 + v) : String.fromCharCode(v);
  }
  return out;
}

function records(raw: Uint8Array, first: number, nameLength: number, decode: (name: Uint8Array) => string): MonsterRecord[] {
  const size = nameLength + MONSTER_STATS;
  if (raw.length < first + MONSTER_COUNT * size) throw new Error('A monster table is shorter than its 76 records');
  return Array.from({ length: MONSTER_COUNT }, (_, k) => {
    const at = first + k * size;
    return { name: cleanName(decode(raw.subarray(at, at + nameLength))), stats: raw.slice(at + nameLength, at + size) };
  });
}

export function dosMonsters(raw: Uint8Array): MonsterRecord[] {
  if (raw.length !== MONSTER_COUNT * (DOS_NAME + MONSTER_STATS)) throw new Error('A DOS monster table is 4,256 bytes');
  return records(raw, 0, DOS_NAME, ascii);
}

export function atariMonsters(raw: Uint8Array): MonsterRecord[] {
  return records(raw, ATARI_FIRST, ATARI_NAME, ascii);
}

export function c64Monsters(raw: Uint8Array): MonsterRecord[] {
  return records(raw, C64_FIRST, C64_NAME, screen);
}
