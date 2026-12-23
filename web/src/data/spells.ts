import { SPELL_COUNT, type SpellRule } from './items.ts';

const COST_SIGNATURE = [1, 1, 2, 255, 1, 1, 2, 255, 2, 3, 4, 3, 4, 3, 5, 3];
const TARGET_SIGNATURE = [0, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0, 1, 1, 0, 0, 1, 0, 0, 1];
const ATARI_STRIDE = 4;
const ATARI_GAP = 1;

function find(raw: Uint8Array, signature: readonly number[], stride: number, from = 0): number {
  const last = raw.length - (signature.length - 1) * stride;
  for (let at = from; at < last; at++) {
    if (signature.every((value, k) => raw[at + k * stride] === value)) return at;
  }
  return -1;
}

function read(raw: Uint8Array, at: number, stride: number): number[] {
  return Array.from({ length: SPELL_COUNT }, (_, k) => raw[at + k * stride]);
}

function rules(cost: number[], difficulty: number[], target: number[]): SpellRule[] {
  return cost.map((value, k) => ({ cost: value, difficulty: difficulty[k], targeted: target[k] !== 0 }));
}

export function c64SpellRules(w: Uint8Array): SpellRule[] {
  const cost = find(w, COST_SIGNATURE, 1);
  const target = find(w, TARGET_SIGNATURE, 1);
  if (cost < 0 || target < 0) throw new Error('No spell table found in the C64 program');
  return rules(read(w, cost, 1), read(w, cost + SPELL_COUNT, 1), read(w, target, 1));
}

export function atariSpellRules(program: Uint8Array): SpellRule[] {
  const cost = find(program, COST_SIGNATURE, ATARI_STRIDE);
  const target = find(program, TARGET_SIGNATURE, ATARI_STRIDE);
  if (cost < 0 || target < 0) throw new Error('No spell table found in the Atari ST program');
  const difficulty = cost + (SPELL_COUNT + ATARI_GAP) * ATARI_STRIDE;
  return rules(read(program, cost, ATARI_STRIDE), read(program, difficulty, ATARI_STRIDE), read(program, target, ATARI_STRIDE));
}

function readNames(raw: Uint8Array, screenCodes: boolean): string[] {
  const first = [...'COUNTER MAGIC'].map((c) => (screenCodes ? (c === ' ' ? 32 : c.charCodeAt(0) - 64) : c.charCodeAt(0)));
  for (let at = 0; at + first.length < raw.length; at++) {
    if (!first.every((byte, i) => (raw[at + i] & (screenCodes ? 0x7f : 0xff)) === byte)) continue;
    const names: string[] = [];
    let from = at;
    while (names.length < SPELL_COUNT && from < raw.length) {
      let end = from;
      while (end < raw.length && raw[end] !== 0) end++;
      const text = Array.from(raw.subarray(from, end), (b) => {
        const v = screenCodes ? b & 0x7f : b;
        return screenCodes && v < 27 ? String.fromCharCode(64 + v) : String.fromCharCode(v);
      }).join('');
      names.push(text.trim());
      from = end + 1;
    }
    if (names.length === SPELL_COUNT) return names;
  }
  throw new Error('No spell names found');
}

export function atariSpellNames(text: Uint8Array): string[] {
  return readNames(text, false);
}

export function c64SpellNames(raw: Uint8Array): string[] {
  return readNames(raw, true);
}
