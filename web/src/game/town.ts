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
    if (record[IN_USE_OFFSET] !== 1 || record[FATIGUE_OFFSET] === 0) return;
    while (record[FATIGUE_OFFSET] > 0 && pay(record, TAVERN_PRICE)) record[FATIGUE_OFFSET]--;
    rested.push(k);
  });
  return { rested, rumour: random(255) >= 128 ? random(RUMOURS - 1) : undefined };
}
