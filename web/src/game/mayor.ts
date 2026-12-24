import { addCoins } from './market.ts';
import { IN_USE_OFFSET, ITEM_BYTES, ITEM_OFFSET, freeSlot } from './town.ts';

export const MAYOR_EVENT = 14;
export const MAYOR_PAID = 4;
export const CLEARED_ZONE = 14;
export const CLEARED_BELOW = 0xbf;
export const CLEARING_ZONE = 15;
export const CLEARING_FROM = 0xf5;
export const MAYOR_REWARD = 2000;

export function mayorReward(records: readonly Uint8Array[], counters: Uint8Array, story: Uint8Array): boolean {
  if (story[MAYOR_PAID] !== 0) return false;
  if (counters[CLEARED_ZONE] >= CLEARED_BELOW || counters[CLEARING_ZONE] < CLEARING_FROM) return false;
  for (const record of records) if (record[IN_USE_OFFSET] === 1) addCoins(record, MAYOR_REWARD);
  story[MAYOR_PAID] = 1;
  return true;
}

export const LORD_EVENT = 23;
export const LORD_FLAG = 8;
export const LORD_DONE = 0x80;
export const LORD_SWORD = Uint8Array.from([0x1e, 0x3f, 0xff, 0xff, 0xff, 0xff, 0x01, 0x00]);

export type LordGift = { kind: 'none' } | { kind: 'full' } | { kind: 'given'; character: number };

export function lordReward(records: readonly Uint8Array[], story: Uint8Array): LordGift {
  const flag = story[LORD_FLAG];
  if ((flag & LORD_DONE) !== 0 || flag === 0) return { kind: 'none' };
  const character = records.findIndex((record) => record[IN_USE_OFFSET] === 1 && freeSlot(record) >= 0);
  if (character < 0) return { kind: 'full' };
  const record = records[character];
  record.set(LORD_SWORD, ITEM_OFFSET + freeSlot(record) * ITEM_BYTES);
  story[LORD_FLAG] = LORD_DONE;
  return { kind: 'given', character };
}
