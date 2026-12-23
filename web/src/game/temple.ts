import { IN_USE_OFFSET } from './town.ts';

export const TEMPLE_DOOR_EVENT = 30;
export const TEMPLE_WORD = 'shalpa';
export const GATE_WORDS: Readonly<Record<number, string>> = { 28: 'Breakfast', 29: 'Robin' };
export const REST_RATE = 21;
export const REST_VALUE = 32;
export const REST_LIMIT = 78;
export const POWER = 43;
export const POWER_MAX = 77;

const sameWord = (spoken: string, word: string): boolean => spoken.trim().toLowerCase() === word.toLowerCase();

export function templeOpens(spoken: string): boolean {
  return sameWord(spoken, TEMPLE_WORD);
}

export function gateOpens(event: number, spoken: string): boolean {
  const word = GATE_WORDS[event];
  return word !== undefined && sameWord(spoken, word);
}

export function restInTemple(records: readonly Uint8Array[]): void {
  for (const record of records) {
    if (record[IN_USE_OFFSET] !== 1) continue;
    if (record[REST_VALUE] + record[REST_RATE] < record[REST_LIMIT]) record[REST_VALUE] = (record[REST_VALUE] + record[REST_RATE]) & 0xff;
    const half = record[POWER_MAX] >> 1;
    if (record[POWER] < half) record[POWER] = half;
  }
}
