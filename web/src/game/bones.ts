import { randomItems } from './lootRoll.ts';
import { IN_USE_OFFSET, ITEM_BYTES, ITEM_OFFSET, freeSlot } from './town.ts';

export const BONES_EVENT = 24;
export const BONES_FLAG = 12;
export const BONES_ITEMS = 20;

export interface BonesResult {
  taken: boolean;
  found: Uint8Array[];
  left: Uint8Array[];
}

export function giveEntry(records: readonly Uint8Array[], entry: Uint8Array): boolean {
  for (const record of records) {
    if (record[IN_USE_OFFSET] !== 1) continue;
    const slot = freeSlot(record);
    if (slot < 0) continue;
    record.set(entry, ITEM_OFFSET + slot * ITEM_BYTES);
    return true;
  }
  return false;
}

export function bones(records: readonly Uint8Array[], story: Uint8Array, exe: Uint8Array, random: (most: number) => number): BonesResult {
  if (story[BONES_FLAG] !== 0) return { taken: false, found: [], left: [] };
  story[BONES_FLAG] = 1;
  const found = randomItems(exe, random, BONES_ITEMS);
  const left = found.filter((entry) => !giveEntry(records, entry));
  return { taken: true, found, left };
}
