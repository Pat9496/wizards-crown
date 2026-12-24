import type { Random } from './encounter.ts';
import { COIN_KINDS, COIN_OFFSET, IN_USE_OFFSET, giveItem } from './town.ts';

export const COIN_CAPS = [250, 120, 50, 10];
export const COIN_AMOUNT_STAT = 16;
export const ITEM_STATS = [31, 32, 33];
export const COIN_MAXIMUM = 250;
export const CHARACTER_SLOTS = 8;

export interface CoinGift {
  character: number;
  kind: number;
  count: number;
}

export interface Rewards {
  coins: CoinGift[];
  items: number[];
}

export function coinChance(random: Random): number {
  return Math.min(255, (random(16) >> 1) + (random(14) >> 1) + 50);
}

export function coinGifts(amount: number, chance: number, records: readonly Uint8Array[], random: Random): CoinGift[] {
  const gifts: CoinGift[] = [];
  if (amount === 0 || !records.some((record) => record[IN_USE_OFFSET] === 1)) return gifts;
  for (let kind = 0; kind < COIN_KINDS; kind++) {
    if (random(255) >= chance) break;
    const roll = random(255) >> Math.trunc(amount / 100);
    if (roll >= COIN_CAPS[kind]) break;
    let character = random(CHARACTER_SLOTS - 1);
    while (records[character]?.[IN_USE_OFFSET] !== 1) character = random(CHARACTER_SLOTS - 1);
    gifts.push({ character, kind, count: random(amount) });
  }
  return gifts;
}

export function collectRewards(defeated: readonly Uint8Array[], records: readonly Uint8Array[], random: Random): Rewards {
  const chance = coinChance(random);
  const rewards: Rewards = { coins: [], items: [] };
  for (const stats of defeated) {
    rewards.coins.push(...coinGifts(stats[COIN_AMOUNT_STAT], chance, records, random));
    for (const slot of ITEM_STATS) if (stats[slot] !== 0) rewards.items.push(stats[slot]);
  }
  return rewards;
}

export function applyRewards(records: readonly Uint8Array[], rewards: Rewards, hands: (item: number) => number): number[] {
  for (const gift of rewards.coins) {
    const record = records[gift.character];
    if (!record) continue;
    const at = COIN_OFFSET + gift.kind;
    record[at] = Math.min(COIN_MAXIMUM, record[at] + gift.count);
  }
  const left: number[] = [];
  for (const item of rewards.items) {
    const taker = records.find((record) => record[IN_USE_OFFSET] === 1 && giveItem(record, item, hands(item)));
    if (!taker) left.push(item);
  }
  return left;
}
