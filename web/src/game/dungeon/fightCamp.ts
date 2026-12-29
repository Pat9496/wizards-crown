import { extractFunctions, type FunctionTarget } from './routines/extract.ts';
import { Runner, type Host } from './routines/runner.ts';
import type { Script } from './routines/script.ts';

const CODE_SEGMENT = 0x15ce;

const entry = (physical: number): FunctionTarget => ({ segment: CODE_SEGMENT, offset: physical - CODE_SEGMENT * 16 });

export const CAMP_ENTRIES = {
  camp: entry(0x15ce6),
} as const;

export interface CampScripts {
  script: Script;
  failures: Record<string, string>;
}

export interface CampRun {
  value: number;
  halted: boolean;
}

export function liftCamp(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): CampScripts {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, CAMP_ENTRIES);
  return { script, failures };
}

export function runCamp(scripts: CampScripts, host: Host, entryPointer?: number, bp?: number, ret?: readonly [number, number]): CampRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run('camp', [], entryPointer, bp, ret);
  return { value, halted: runner.halted };
}
