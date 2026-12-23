import type { Random } from './encounter.ts';

export const COIN_OFFSET = 37;
export const COIN_KINDS = 4;
export const FATIGUE_OFFSET = 33;
export const IN_USE_OFFSET = 31;
export const TAVERN_PRICE = 10;
export const RUMOURS = 4;

export function coinValue(record: Uint8Array): number {
  let total = 0;
  let unit = 1;
  for (let kind = 0; kind < COIN_KINDS; kind++, unit *= 10) total += record[COIN_OFFSET + kind] * unit;
  return total;
}

export function pay(record: Uint8Array, cost: number): boolean {
  let unit = 1;
  let total = 0;
  for (let kind = 0; kind < COIN_KINDS; kind++, unit *= 10) {
    total += record[COIN_OFFSET + kind] * unit;
    if (total < cost) continue;
    let left = total - cost;
    for (let down = kind; down >= 0; down--) {
      const size = 10 ** down;
      record[COIN_OFFSET + down] = Math.floor(left / size) & 0xff;
      left %= size;
    }
    return true;
  }
  return false;
}

export interface Tavern {
  rested: number[];
  rumour: number | undefined;
}

export function tavern(records: readonly Uint8Array[], random: Random): Tavern {
  const rested: number[] = [];
  records.forEach((record, k) => {
    if (record[IN_USE_OFFSET] === 0 || record[FATIGUE_OFFSET] === 0) return;
    while (record[FATIGUE_OFFSET] > 0 && pay(record, TAVERN_PRICE)) record[FATIGUE_OFFSET]--;
    rested.push(k);
  });
  return { rested, rumour: random(255) >= 128 ? random(RUMOURS - 1) : undefined };
}

export const ITEM_OFFSET = 82;
export const ITEM_SLOTS = 10;
export const ITEM_BYTES = 8;
export const EMPTY_SLOT = 0xff;

export function freeSlot(record: Uint8Array): number {
  for (let slot = 0; slot < ITEM_SLOTS; slot++) if ((record[ITEM_OFFSET + slot * ITEM_BYTES] & 0x80) !== 0) return slot;
  return -1;
}

export function giveItem(record: Uint8Array, type: number, hands: number): boolean {
  const slot = freeSlot(record);
  if (slot < 0) return false;
  const at = ITEM_OFFSET + slot * ITEM_BYTES;
  record.fill(EMPTY_SLOT, at + 1, at + 6);
  record[at] = type;
  record[at + 6] = hands;
  record[at + 7] = 0;
  return true;
}

export const GENERAL_SHOPS: Readonly<Record<number, number>> = { 7: 2, 8: 7, 9: 8, 10: 9, 11: 11 };

export const MARKET_EVENT = 4;
export const MONEYCHANGER_EVENT = 6;
export const MONEYCHANGER_FEE = 10;
export const ARMORY_EVENT = 5;
export const ARMORY_FIRST = 26;
export const ARMORY_LAST = 57;

export function shopItem(event: number): number | undefined {
  return GENERAL_SHOPS[event];
}

export function shopGoods(event: number): number[] {
  if (event === ARMORY_EVENT) return Array.from({ length: ARMORY_LAST - ARMORY_FIRST + 1 }, (_, k) => ARMORY_FIRST + k);
  const good = shopItem(event);
  return good === undefined ? [] : [good];
}

export function buy(record: Uint8Array, type: number, hands: number, price: number): boolean {
  if (freeSlot(record) < 0 || coinValue(record) < price) return false;
  return pay(record, price) && giveItem(record, type, hands);
}

export const POWER_OFFSET = 43;
export const POWER_MAXIMUM_OFFSET = 77;

export function temple(records: readonly Uint8Array[]): number[] {
  const restored: number[] = [];
  records.forEach((record, k) => {
    if (record[IN_USE_OFFSET] === 0) return;
    record[POWER_OFFSET] = record[POWER_MAXIMUM_OFFSET];
    restored.push(k);
  });
  return restored;
}

export function changeMoney(record: Uint8Array): boolean {
  if (!pay(record, MONEYCHANGER_FEE)) return false;
  for (let kind = 1; kind < COIN_KINDS; kind++) {
    const lower = record[COIN_OFFSET + kind - 1];
    record[COIN_OFFSET + kind] = (record[COIN_OFFSET + kind] + Math.floor(lower / 10)) & 0xff;
    record[COIN_OFFSET + kind - 1] = lower % 10;
  }
  return true;
}
