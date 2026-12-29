import type { FileSource } from '../game/dosEnvironment.ts';
import { liftBoardLoop, type BoardLoopScripts } from '../game/dungeon/boardFight.ts';
import { liftQuickStack, type QuickScripts } from '../game/dungeon/quickCombat.ts';
import { extractDos } from '../game/dungeon/routines/extract.ts';
import type { RoutineScripts } from './dungeonShadow.ts';

interface Start {
  characters: readonly { record: Uint8Array }[];
  header: Uint8Array;
}

let cached: { files: FileSource; scripts: RoutineScripts | undefined } | undefined;

export function routineScripts(files: FileSource, start: Start): RoutineScripts | undefined {
  if (cached?.files === files) return cached.scripts;
  let scripts: RoutineScripts | undefined;
  try {
    const { script, failures } = extractDos(
      files.read('wc.exe'),
      start.characters.map((character) => character.record),
      start.header,
      (name) => files.read(name),
    );
    scripts = { script, failures };
  } catch {
    scripts = undefined;
  }
  cached = { files, scripts };
  return scripts;
}

let cachedQuick: { files: FileSource; scripts: QuickScripts | undefined } | undefined;

export function quickScripts(files: FileSource, start: Start): QuickScripts | undefined {
  if (cachedQuick?.files === files) return cachedQuick.scripts;
  let scripts: QuickScripts | undefined;
  try {
    const lifted = liftQuickStack(
      files.read('wc.exe'),
      start.characters.map((character) => character.record),
      start.header,
      (name) => files.read(name),
    );
    scripts = Object.keys(lifted.failures).length === 0 ? lifted : undefined;
  } catch {
    scripts = undefined;
  }
  cachedQuick = { files, scripts };
  return scripts;
}

let cachedBoard: { files: FileSource; scripts: BoardLoopScripts | undefined } | undefined;

export function boardScripts(files: FileSource, start: Start): BoardLoopScripts | undefined {
  if (cachedBoard?.files === files) return cachedBoard.scripts;
  let scripts: BoardLoopScripts | undefined;
  try {
    const lifted = liftBoardLoop(
      files.read('wc.exe'),
      start.characters.map((character) => character.record),
      start.header,
      (name) => files.read(name),
    );
    scripts = Object.keys(lifted.failures).length === 0 ? lifted : undefined;
  } catch {
    scripts = undefined;
  }
  cachedBoard = { files, scripts };
  return scripts;
}
