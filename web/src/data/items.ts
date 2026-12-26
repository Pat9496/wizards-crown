export const ITEM_COUNT = 90;

export interface ItemRecord {
  name: string;
  hands: number;
  value: number;
  category: number;
  power: number;
  size?: number;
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

function record(raw: Uint8Array, at: number, nameLength: number, screenCodes = false, sized = false): ItemRecord {
  const f = at + nameLength;
  return {
    ...(sized ? { size: raw[f - 1] } : {}),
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
  return Array.from({ length: ITEM_COUNT }, (_, k) => record(exe, first + k * (DOS_NAME + FIELDS), DOS_NAME, false, true));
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

function weaponStats(raw: Uint8Array, first: number, nameBytes: number): WeaponStats[] {
  const size = nameBytes + FIELDS;
  const stats = nameBytes - 8;
  return Array.from({ length: ITEM_COUNT }, (_, k) => {
    const at = first + k * size + stats;
    return { protection: Array.from(raw.subarray(at, at + 5)), damage: raw[at + 5], kind: raw[at + 6] };
  });
}

export function dosWeaponStats(exe: Uint8Array): WeaponStats[] {
  return weaponStats(exe, dosItemTable(exe), DOS_NAME);
}

export function atariWeaponStats(raw: Uint8Array): WeaponStats[] {
  if (raw.length < ITEM_COUNT * (ATARI_NAME + FIELDS)) throw new Error('An Atari ST item table holds 90 records of 25 bytes');
  return weaponStats(raw, 0, ATARI_NAME);
}

export function c64WeaponStats(raw: Uint8Array): WeaponStats[] {
  if (raw.length !== C64_LOAD_ADDRESS + ITEM_COUNT * (ATARI_NAME + FIELDS)) {
    throw new Error('A C64 item table is a load address and 90 records of 25 bytes');
  }
  return weaponStats(raw, C64_LOAD_ADDRESS, ATARI_NAME);
}

export const SPELL_COUNT = 24;
const SPELL_BYTES = 24;
const SPELL_PRICE = 21;

export function dosSpellPrices(exe: Uint8Array): number[] {
  const name = [...'COUNTER MAGIC\0'].map((c) => c.charCodeAt(0));
  for (let at = 0; at + SPELL_COUNT * SPELL_BYTES <= exe.length; at++) {
    if (!name.every((byte, i) => exe[at + i] === byte)) continue;
    return Array.from(
      { length: SPELL_COUNT },
      (_, k) => exe[at + k * SPELL_BYTES + SPELL_PRICE] | (exe[at + k * SPELL_BYTES + SPELL_PRICE + 1] << 8),
    );
  }
  throw new Error('No spell table found in the DOS program');
}

export interface SpellRule {
  cost: number;
  difficulty: number;
  targeted: boolean;
}

const SPELL_COST = 19;
const SPELL_DIFFICULTY = 20;
const SPELL_TARGET = 23;

export function dosSpellRules(exe: Uint8Array): SpellRule[] {
  const name = [...'COUNTER MAGIC\0'].map((c) => c.charCodeAt(0));
  for (let at = 0; at + SPELL_COUNT * SPELL_BYTES <= exe.length; at++) {
    if (!name.every((byte, i) => exe[at + i] === byte)) continue;
    return Array.from({ length: SPELL_COUNT }, (_, k) => ({
      cost: exe[at + k * SPELL_BYTES + SPELL_COST],
      difficulty: exe[at + k * SPELL_BYTES + SPELL_DIFFICULTY],
      targeted: exe[at + k * SPELL_BYTES + SPELL_TARGET] !== 0,
    }));
  }
  throw new Error('No spell table found in the DOS program');
}

export function dosSpellNames(exe: Uint8Array): string[] {
  const name = [...'COUNTER MAGIC\0'].map((c) => c.charCodeAt(0));
  for (let at = 0; at + SPELL_COUNT * SPELL_BYTES <= exe.length; at++) {
    if (!name.every((byte, i) => exe[at + i] === byte)) continue;
    return Array.from({ length: SPELL_COUNT }, (_, k) => {
      const raw = exe.subarray(at + k * SPELL_BYTES, at + k * SPELL_BYTES + 18);
      const end = raw.indexOf(0);
      return String.fromCharCode(...(end < 0 ? raw : raw.subarray(0, end)));
    });
  }
  throw new Error('No spell table found in the DOS program');
}

export const SKILL_COUNT = 30;
const SKILL_BYTES = 18;

export function dosSkillTable(exe: Uint8Array): { names: string[]; costs: number[] } {
  const first = [...'Close Combat\0'].map((c) => c.charCodeAt(0));
  const second = [...'Sword\0'].map((c) => c.charCodeAt(0));
  for (let at = 0; at + SKILL_COUNT * SKILL_BYTES <= exe.length; at++) {
    if (!first.every((byte, i) => exe[at + i] === byte) || !second.every((byte, i) => exe[at + SKILL_BYTES + i] === byte)) continue;
    const names = Array.from({ length: SKILL_COUNT }, (_, k) => {
      const raw = exe.subarray(at + k * SKILL_BYTES, at + k * SKILL_BYTES + SKILL_BYTES - 1);
      const end = raw.indexOf(0);
      return String.fromCharCode(...(end < 0 ? raw : raw.subarray(0, end)));
    });
    return { names, costs: Array.from({ length: SKILL_COUNT }, (_, k) => exe[at + k * SKILL_BYTES + SKILL_BYTES - 1]) };
  }
  throw new Error('No skill table found in the DOS program');
}
