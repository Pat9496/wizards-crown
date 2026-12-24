import type { FileSource } from './dosEnvironment.ts';

export interface DungeonChange {
  map: Uint8Array;
  settings: Uint8Array;
}

export type DungeonChanges = Readonly<Record<string, DungeonChange>>;

const FIRST_LETTER = 65;
const LAST_LETTER = 76;
const MAP_FILE = /^dmap([a-l])\.src$/;
const SETTINGS_FILE = /^ddat([a-l])\.src$/;

export function dungeonLetter(index: number): string | undefined {
  const code = FIRST_LETTER + index;
  return Number.isInteger(index) && code >= FIRST_LETTER && code <= LAST_LETTER ? String.fromCharCode(code) : undefined;
}

export function keepChange(changes: DungeonChanges, index: number, map: Uint8Array, settings: Uint8Array): DungeonChanges {
  const letter = dungeonLetter(index);
  if (!letter) return changes;
  return { ...changes, [letter]: { map: map.slice(), settings: settings.slice() } };
}

function overlay(file: Uint8Array, changed: Uint8Array): Uint8Array {
  const out = file.slice();
  out.set(changed.subarray(0, out.length));
  return out;
}

export function withChanges(files: FileSource, changes: DungeonChanges): FileSource {
  return {
    read(name: string): Uint8Array {
      const file = files.read(name);
      const lower = name.toLowerCase();
      const map = MAP_FILE.exec(lower);
      if (map) {
        const change = changes[map[1].toUpperCase()];
        return change ? overlay(file, change.map) : file;
      }
      const settings = SETTINGS_FILE.exec(lower);
      if (settings) {
        const change = changes[settings[1].toUpperCase()];
        return change ? overlay(file, change.settings) : file;
      }
      return file;
    },
  };
}
