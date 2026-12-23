import { pay } from './town.ts';

export const TRAINING_EVENT = 18;
export const SKILL_OFFSET = 49;
export const TRAINABLE_LIMIT = 28;
export const UNTRAINABLE = [9, 22, 24];
export const SKILL_CAP = 100;

export function canTrain(record: Uint8Array, skill: number): boolean {
  if (skill < 0 || skill >= TRAINABLE_LIMIT || UNTRAINABLE.includes(skill)) return false;
  const value = record[SKILL_OFFSET + skill];
  return value > 0 && value < SKILL_CAP;
}

export function trainingPrice(record: Uint8Array, skill: number, costs: readonly number[]): number {
  return (costs[skill] ?? 0) * record[SKILL_OFFSET + skill];
}

export function train(record: Uint8Array, skill: number, costs: readonly number[]): 'trained' | 'poor' | 'refused' {
  if (!canTrain(record, skill)) return 'refused';
  if (!pay(record, trainingPrice(record, skill, costs))) return 'poor';
  record[SKILL_OFFSET + skill] += 1;
  return 'trained';
}
