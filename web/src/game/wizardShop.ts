import { IN_USE_OFFSET, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from './town.ts';

export const WIZARD_EVENT = 27;
export const GOLD_OFFSET = 40;
export const IMPROVEMENT_PRICE = 50;
export const MODIFIER_FIRST = 0x3e;
export const MODIFIER_END = 0x51;
export const MODIFIER_TOP = 1;
export const MODIFIER_LEVELS = 5;
export const NO_PART = 0xff;

export interface Candidate {
  character: number;
  slot: number;
}

export interface Offer {
  payments: number[];
  candidates: Candidate[];
}

export function canImprove(slot: Uint8Array): boolean {
  if (slot[0] === NO_PART || slot[1] === NO_PART) return false;
  return slot[1] >= MODIFIER_FIRST && slot[1] < MODIFIER_END && slot[1] % MODIFIER_LEVELS !== MODIFIER_TOP;
}

export function wizardOffer(records: readonly Uint8Array[]): Offer | 'poor' {
  let want = IMPROVEMENT_PRICE;
  const payments = records.map(() => 0);
  const candidates: Candidate[] = [];
  records.forEach((record, character) => {
    if (record[IN_USE_OFFSET] !== 1) return;
    if (want > 0) {
      const give = Math.min(want, record[GOLD_OFFSET]);
      payments[character] = give;
      want -= give;
    }
    for (let slot = 0; slot < ITEM_SLOTS; slot++) {
      const at = ITEM_OFFSET + slot * ITEM_BYTES;
      if (canImprove(record.subarray(at, at + ITEM_BYTES))) candidates.push({ character, slot });
    }
  });
  return want > 0 ? 'poor' : { payments, candidates };
}

export function improve(records: readonly Uint8Array[], offer: Offer, choice: Candidate): boolean {
  const record = records[choice.character];
  if (!record || !offer.candidates.some((c) => c.character === choice.character && c.slot === choice.slot)) return false;
  const at = ITEM_OFFSET + choice.slot * ITEM_BYTES;
  if (!canImprove(record.subarray(at, at + ITEM_BYTES))) return false;
  record[at + 1] += 1;
  records.forEach((character, k) => {
    character[GOLD_OFFSET] -= offer.payments[k] ?? 0;
  });
  return true;
}
