import { extractFunctions, type FunctionTarget } from './routines/extract.ts';
import { ENGINE_LIBRARY } from './routines/library.ts';
import { Runner, type Host } from './routines/runner.ts';
import { ResumableRunner } from './routines/resumable.ts';
import { SIGHT_LIBRARY } from './routines/sight.ts';
import type { Script, Stmt } from './routines/script.ts';

const FUNCTIONS: ReadonlyArray<readonly [number, number, number]> = [
  [0x05430, 0x0000, 3],
  [0x05568, 0x0000, 2],
  [0x08be2, 0x080a, 2],
  [0x08df2, 0x080a, 2],
  [0x08e4c, 0x080a, 2],
  [0x087c2, 0x080a, 1],
  [0x08628, 0x080a, 1],
  [0x1935c, 0x1929, 0],
  [0x194ad, 0x1929, 2],
  [0x0d4b9, 0x0d34, 2],
  [0x0611e, 0x0594, 2],
  [0x0612f, 0x0594, 1],
  [0x062bf, 0x0594, 1],
  [0x1088b, 0x0fb6, 2],
  [0x06b47, 0x06a0, 0],
  [0x06caa, 0x06a0, 0],
  [0x06e3e, 0x06a0, 0],
  [0x06eab, 0x06a0, 1],
  [0x06f18, 0x06a0, 1],
  [0x06ff3, 0x06a0, 1],
  [0x07a84, 0x06a0, 0],
  [0x07ade, 0x06a0, 0],
  [0x079a7, 0x06a0, 0],
  [0x07e86, 0x06a0, 0],
  [0x0b2dc, 0x0b13, 1],
  [0x0b40a, 0x0b13, 1],
  [0x0bc8f, 0x0b13, 1],
  [0x0bce6, 0x0b13, 2],
  [0x0bba8, 0x0b13, 1],
  [0x0beb7, 0x0b13, 0],
  [0x0beec, 0x0b13, 1],
  [0x0bf2d, 0x0b13, 1],
  [0x0bf93, 0x0b13, 2],
  [0x0b345, 0x0b13, 2],
  [0x0bbfe, 0x0b13, 1],
  [0x0bd4e, 0x0b13, 2],
  [0x0bade, 0x0b13, 3],
  [0x0c035, 0x0b13, 3],
  [0x0b457, 0x0b13, 2],
  [0x0b4ad, 0x0b13, 6],
  [0x0c360, 0x0b13, 1],
  [0x0b8a5, 0x0b13, 3],
];

export interface BoardFunction {
  physical: number;
  target: FunctionTarget;
  params: number;
}

export const BOARD_FUNCTIONS: Readonly<Record<string, BoardFunction>> = Object.fromEntries(
  FUNCTIONS.map(([physical, segment, params]) => [
    `f_${physical.toString(16).padStart(5, '0')}`,
    { physical, target: { segment, offset: physical - segment * 16 }, params },
  ]),
);

export interface BoardScripts {
  script: Script;
  failures: Record<string, string>;
  opaque: Record<string, string>;
}

export interface BoardRun {
  value: number;
  halted: boolean;
}

export function liftBoardFight(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): BoardScripts {
  const targets = Object.fromEntries(Object.entries(BOARD_FUNCTIONS).map(([label, f]) => [label, f.target]));
  const { script, failures, opaque } = extractFunctions(exe, records, header, dungeon, targets);
  return { script, failures, opaque };
}

export function runBoardFunction(
  scripts: BoardScripts,
  which: string,
  host: Host,
  args: readonly number[] = [],
  entry?: number,
  bp?: number,
  ret?: readonly [number, number],
): BoardRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run(which, args, entry, bp, ret);
  return { value, halted: runner.halted };
}

export const FIGHT_LOOP: FunctionTarget = { segment: 0x06a0, offset: 0x000f };
export const TURN_ENTRY: FunctionTarget = { segment: 0x06a0, offset: 0x06ef };

const RANDOM_ITEM_GENERATOR = 'lib_17435';
export const LEFT_TO_THE_PROGRAM: Readonly<Record<string, string>> = {};

export interface FightLoop {
  failures: Record<string, string>;
  functions: number;
  unprovided: string[];
  left: string[];
}

function called(script: Script): Set<string> {
  const names = new Set<string>();
  const visit = (body: readonly Stmt[]): void => {
    for (const stmt of body) {
      if (stmt.k === 'call') names.add(stmt.fn);
      if (stmt.k === 'calltable') for (const target of Object.values(stmt.targets)) names.add(target);
      if (stmt.k === 'if') {
        visit(stmt.yes);
        visit(stmt.no);
      }
      if (stmt.k === 'switch') {
        stmt.cases.forEach(visit);
        visit(stmt.otherwise);
      }
      if (stmt.k === 'loop') visit(stmt.body);
    }
  };
  for (const fn of Object.values(script.functions)) visit(fn.body);
  return names;
}

export function liftFightLoop(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): FightLoop {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, { loop: FIGHT_LOOP });
  const names = [...called(script)].filter((name) => name.startsWith('lib_'));
  const missing = names.filter((name) => !(name in ENGINE_LIBRARY) && !(name in SIGHT_LIBRARY) && name !== RANDOM_ITEM_GENERATOR).sort();
  return {
    failures,
    functions: Object.keys(script.functions).length,
    unprovided: missing.filter((name) => !(name in LEFT_TO_THE_PROGRAM)),
    left: missing.filter((name) => name in LEFT_TO_THE_PROGRAM),
  };
}

export interface BoardTurnScripts {
  script: Script;
  failures: Record<string, string>;
}

export function liftBoardTurn(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): BoardTurnScripts {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, { turn: TURN_ENTRY });
  return { script, failures };
}

export function runBoardTurn(
  scripts: BoardTurnScripts,
  host: Host,
  fighter: number,
  entry: number,
  bp: number,
  ret: readonly [number, number],
): BoardRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run('turn', [fighter], entry, bp, ret);
  return { value, halted: runner.halted };
}

export interface BoardLoopScripts {
  script: Script;
  failures: Record<string, string>;
}

export function liftBoardLoop(
  exe: Uint8Array,
  records: readonly Uint8Array[],
  header: Uint8Array | undefined,
  dungeon: (name: string) => Uint8Array,
): BoardLoopScripts {
  const { script, failures } = extractFunctions(exe, records, header, dungeon, { loop: FIGHT_LOOP });
  return { script, failures };
}

export interface BoardLoopRun {
  runner: ResumableRunner;
  steps: Generator<void, number, void>;
}

export function startBoardLoop(
  scripts: BoardLoopScripts,
  host: Host,
  entry: number,
  bp: number,
  ret: readonly [number, number],
): BoardLoopRun {
  const runner = new ResumableRunner(scripts.script, host);
  return { runner, steps: runner.start('loop', [], entry, bp, ret) };
}

export function runBoardLoop(scripts: BoardLoopScripts, host: Host, entry: number, bp: number, ret: readonly [number, number]): BoardRun {
  const runner = new Runner(scripts.script, host);
  const value = runner.run('loop', [], entry, bp, ret);
  return { value, halted: runner.halted };
}
