import { skillValue } from './camp.ts';
import { COIN_KINDS, COIN_OFFSET, EMPTY_SLOT, IN_USE_OFFSET, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS, coinValue } from './town.ts';

export const HAGGLING_SKILL = 19;
export const MINIMUM_FACTOR = 32;
export const NO_PART = 0xff;
export const MODIFIER_FIRST = 12;
export const MODIFIER_LAST = 17;
export const BONUS_PRICE = 40;
export const COIN_MAXIMUM = 255;
export const MARKET_PENALTY = 6;

export interface Prices {
  items: readonly number[];
  spells: readonly number[];
}

export function partySkill(records: readonly Uint8Array[], skill: number): number {
  let best = 0;
  for (const record of records) {
    if (record[IN_USE_OFFSET] !== 1 || record[49 + skill] === 0) continue;
    best = Math.max(best, skillValue(record, skill));
  }
  return best;
}

export function haggleFactor(records: readonly Uint8Array[]): number {
  return Math.max(MINIMUM_FACTOR, partySkill(records, HAGGLING_SKILL));
}

export function sellValue(slot: Uint8Array, prices: Prices, factor: number, penalty = 0): number {
  let total = prices.items[slot[0]] ?? 0;
  const part = slot[1];
  if (part <= 0x7f) total += prices.items[part] ?? 0;
  else if ((part & 0x7f) >= MODIFIER_FIRST && (part & 0x7f) <= MODIFIER_LAST) total += prices.items[part & 0x7f] ?? 0;
  if (part <= 0x7f || part === NO_PART) {
    if (slot[2] !== NO_PART) total += prices.spells[slot[2]] ?? 0;
    if (slot[4] !== NO_PART) total += slot[5] * BONUS_PRICE;
  }
  const scaled = (total >> 8) * factor + (((total & 0xff) * factor) >> 8);
  return scaled >> penalty;
}

export function addCoins(record: Uint8Array, copper: number): void {
  let rest = coinValue(record) + copper;
  for (let kind = COIN_KINDS - 1; kind >= 0; kind--) {
    const unit = 10 ** kind;
    const count = Math.min(COIN_MAXIMUM, Math.floor(rest / unit));
    record[COIN_OFFSET + kind] = count;
    rest -= count * unit;
  }
}

export function sellItem(records: readonly Uint8Array[], seller: number, slot: number, prices: Prices, penalty = 0): number | undefined {
  const record = records[seller];
  if (!record || slot < 0 || slot >= ITEM_SLOTS) return undefined;
  const at = ITEM_OFFSET + slot * ITEM_BYTES;
  if ((record[at] & 0x80) !== 0) return undefined;
  const price = sellValue(record.subarray(at, at + ITEM_BYTES), prices, haggleFactor(records), penalty);
  record[at] = EMPTY_SLOT;
  addCoins(record, price);
  return price;
}
