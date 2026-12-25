import type { FileSource } from './dosEnvironment.ts';

const MONSTER_FILE = 'monsrec.dat';
const RECORD_COUNT = 76;
const NAME_SIZE = 21;
const STAT_SIZE = 35;
const RECORD_SIZE = NAME_SIZE + STAT_SIZE;

export function withMonsterStats(files: FileSource, stats: readonly Uint8Array[]): FileSource {
  if (stats.length !== RECORD_COUNT || stats.some((record) => record.length !== STAT_SIZE))
    throw new Error('The monster stats must be 76 records of 35 bytes');
  return {
    read(name: string): Uint8Array {
      const file = files.read(name);
      if (name.toLowerCase() !== MONSTER_FILE) return file;
      if (file.length !== RECORD_COUNT * RECORD_SIZE) throw new Error('The DOS monster file is not 76 records of 56 bytes');
      const out = file.slice();
      stats.forEach((record, k) => out.set(record, k * RECORD_SIZE + NAME_SIZE));
      return out;
    },
  };
}

export function withChosenMonsters(files: FileSource, chosen: () => readonly Uint8Array[] | undefined): FileSource {
  return {
    read(name: string): Uint8Array {
      if (name.toLowerCase() !== MONSTER_FILE) return files.read(name);
      const stats = chosen();
      return (stats ? withMonsterStats(files, stats) : files).read(name);
    },
  };
}
