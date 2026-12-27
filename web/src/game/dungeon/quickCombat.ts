import { extractFunctions, type FunctionTarget } from './routines/extract.ts';
import { Runner, type Host } from './routines/runner.ts';
import type { Script } from './routines/script.ts';

const CODE_SEGMENT = 0x13cd;

const entry = (physical: number): FunctionTarget => ({ segment: CODE_SEGMENT, offset: physical - CODE_SEGMENT * 16 });

export const QUICK_ENTRIES = {
  opponent: entry(0x14670),
  monsterFighter: entry(0x14ff8),
  partyFighter: entry(0x150e3),
  bonus: entry(0x1523e),
} as const;

export const QUICK_BLOCKED = {
  start: entry(0x13cd6),
  monsters: entry(0x13f5c),
  party: entry(0x141e6),
  list: entry(0x143f4),
  round: entry(0x1471a),
  draw: entry(0x14b7c),
  finish: entry(0x14dc0),
} as const;

export type QuickEntry = keyof typeof QUICK_ENTRIES;
export type QuickBlocked = keyof typeof QUICK_BLOCKED;

export interface QuickScripts {
  script: Script;
  failures: Record<string, string>;
}

export interface QuickRun {
  value: number;
  halted: boolean;
}

export function liftQuickCombat(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): QuickScripts | undefined {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, QUICK_ENTRIES);
  return Object.keys(failures).length === 0 && script.entries.opponent !== undefined ? { script, failures } : undefined;
}

export function blockedQuickCombat(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): { failures: Record<string, string>; opaque: Record<string, string> } {
  const { failures, opaque } = extractFunctions(exe, records, header, dungeon, QUICK_BLOCKED);
  return { failures, opaque };
}

export function runQuickCombat(scripts: QuickScripts, which: QuickEntry, host: Host, args: readonly number[] = []): QuickRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run(which, args);
  return { value, halted: runner.halted };
}
