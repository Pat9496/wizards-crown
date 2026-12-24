import { COIN_KINDS, COIN_OFFSET, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from './town.ts';

export const COIN_NAMES = ['copper', 'silver', 'electrum', 'gold'];
const EQUIPPED = 0x80;

export function carriedItems(record: Uint8Array, itemName: (item: number) => string): string[] {
  const names: string[] = [];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const at = ITEM_OFFSET + slot * ITEM_BYTES;
    if ((record[at] & 0x80) !== 0) continue;
    names.push(`${itemName(record[at])}${(record[at + 7] & EQUIPPED) !== 0 ? ' (in use)' : ''}`);
  }
  return names;
}

export function carriedCoins(record: Uint8Array): string {
  const parts: string[] = [];
  for (let kind = 0; kind < COIN_KINDS; kind++)
    if (record[COIN_OFFSET + kind] > 0) parts.push(`${record[COIN_OFFSET + kind]} ${COIN_NAMES[kind]}`);
  return parts.length > 0 ? parts.join(', ') : 'no coins';
}

export function characterSheet(record: Uint8Array, name: string, itemName: (item: number) => string): string {
  const items = carriedItems(record, itemName);
  return [
    `${name}: life ${record[25]}/${record[24]}, serious ${record[29]}, light ${record[30]}, fatigue ${record[33]}, power ${record[43]}/${record[77]}`,
    `  ${carriedCoins(record)}; ${items.length > 0 ? items.join(', ') : 'nothing carried'}`,
  ].join('\n');
}

export function carriedSlots(record: Uint8Array, itemName: (item: number) => string): { slot: number; label: string }[] {
  const entries: { slot: number; label: string }[] = [];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const type = record[ITEM_OFFSET + slot * ITEM_BYTES];
    if ((type & 0x80) === 0) entries.push({ slot, label: itemName(type) });
  }
  return entries;
}
