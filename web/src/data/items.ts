export const ITEM_COUNT = 90;

export interface ItemRecord {
  name: string;
  hands: number;
  value: number;
  category: number;
  power: number;
}

const ATARI_NAME = 20;
const DOS_NAME = 21;
const FIELDS = 5;
const C64_LOAD_ADDRESS = 2;

function clean(raw: Uint8Array, screenCodes = false): string {
  let out = '';
  for (const b of raw) {
    if (b === 0) break;
    const v = screenCodes ? b & 0x7f : b;
    out += screenCodes && v < 27 ? String.fromCharCode(64 + v) : v < 32 ? ' ' : String.fromCharCode(v);
  }
  return out.replace(/\s+/g, ' ').trim();
}

function record(raw: Uint8Array, at: number, nameLength: number, screenCodes = false): ItemRecord {
  const f = at + nameLength;
  return {
    name: clean(raw.subarray(at, at + nameLength), screenCodes),
    hands: raw[f],
    value: raw[f + 1] | (raw[f + 2] << 8),
    category: raw[f + 3],
    power: raw[f + 4],
  };
}

export function atariItems(raw: Uint8Array): ItemRecord[] {
  const size = ATARI_NAME + FIELDS;
  if (raw.length < ITEM_COUNT * size) throw new Error('An Atari ST item table holds 90 records of 25 bytes');
  return Array.from({ length: ITEM_COUNT }, (_, k) => record(raw, k * size, ATARI_NAME));
}

export function dosItemTable(exe: Uint8Array): number {
  const size = DOS_NAME + FIELDS;
  const word = (at: number, text: string) => [...text].every((c, i) => exe[at + i] === c.charCodeAt(0));
  for (let at = 0; at + size * 3 < exe.length; at++)
    if (word(at, 'KEY\0') && word(at + size, 'WAND\0') && word(at + size * 2, 'TORCH\0') && word(at + size * 3, 'SCROLL\0')) return at;
  throw new Error('No item table found in the DOS program');
}

export function dosItems(exe: Uint8Array): ItemRecord[] {
  const first = dosItemTable(exe);
  return Array.from({ length: ITEM_COUNT }, (_, k) => record(exe, first + k * (DOS_NAME + FIELDS), DOS_NAME));
}

export function c64Items(raw: Uint8Array): ItemRecord[] {
  const size = ATARI_NAME + FIELDS;
  if (raw.length !== C64_LOAD_ADDRESS + ITEM_COUNT * size) throw new Error('A C64 item table is a load address and 90 records of 25 bytes');
  return Array.from({ length: ITEM_COUNT }, (_, k) => record(raw, C64_LOAD_ADDRESS + k * size, ATARI_NAME, true));
}

export interface WeaponStats {
  protection: number[];
  damage: number;
  kind: number;
}

export function dosWeaponStats(exe: Uint8Array): WeaponStats[] {
  const first = dosItemTable(exe);
  const size = DOS_NAME + FIELDS;
  return Array.from({ length: ITEM_COUNT }, (_, k) => {
    const at = first + k * size;
    return { protection: Array.from(exe.subarray(at + 13, at + 18)), damage: exe[at + 18], kind: exe[at + 19] };
  });
}
