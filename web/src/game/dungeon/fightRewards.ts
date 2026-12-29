import { extractFunctions, type FunctionTarget } from './routines/extract.ts';
import { Runner, type Host } from './routines/runner.ts';
import type { Script } from './routines/script.ts';

const CODE_SEGMENT = 0x15ce;

const entry = (physical: number): FunctionTarget => ({ segment: CODE_SEGMENT, offset: physical - CODE_SEGMENT * 16 });

export const REWARD_ENTRIES = {
  step: entry(0x15f38),
  forget: entry(0x16cbd),
  loot: entry(0x16dca),
  experience: entry(0x16f17),
  carried: entry(0x17300),
  collect: entry(0x173dd),
  coins: entry(0x17b0f),
} as const;

export type RewardEntry = keyof typeof REWARD_ENTRIES;

export interface RewardScripts {
  script: Script;
  failures: Record<string, string>;
}

export interface RewardRun {
  value: number;
  halted: boolean;
}

export function liftRewards(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): RewardScripts | undefined {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, REWARD_ENTRIES);
  return script.entries.step === undefined ? undefined : { script, failures };
}

export function runReward(
  scripts: RewardScripts,
  which: RewardEntry,
  host: Host,
  args: readonly number[] = [],
  entry?: number,
  bp?: number,
  ret?: readonly [number, number],
): RewardRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run(which, args, entry, bp, ret);
  return { value, halted: runner.halted };
}
