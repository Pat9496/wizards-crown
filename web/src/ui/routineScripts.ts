import type { FileSource } from '../game/dosEnvironment.ts';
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
