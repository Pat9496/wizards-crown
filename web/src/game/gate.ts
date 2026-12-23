import { GATE_WORDS } from './temple.ts';
import { IN_USE_OFFSET, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from './town.ts';

export const GATE_EVENTS: ReadonlySet<number> = new Set(Object.keys(GATE_WORDS).map(Number));
export const GATE_KEY_ITEM = 0;
export const GATE_KEY_MARK = 14;
const PARTY_SIZE = 8;

export function hasGateKey(records: readonly Uint8Array[]): boolean {
  for (const record of records.slice(0, PARTY_SIZE)) {
    if (record[IN_USE_OFFSET] !== 1) continue;
    for (let slot = 0; slot < ITEM_SLOTS; slot++) {
      const at = ITEM_OFFSET + slot * ITEM_BYTES;
      if (record[at] === GATE_KEY_ITEM && record[at + 1] === GATE_KEY_MARK) return true;
    }
  }
  return false;
}
