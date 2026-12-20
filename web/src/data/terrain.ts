import { AtariStDisk } from './atariSt.ts';
import type { C64Files } from './c64.ts';
import type { DosFiles } from './dosFiles.ts';
import type { TerrainAttributes } from '../game/model.ts';

export const TERRAIN_ENTRIES = 128;
export const TERRAIN_USED = 82;

const ST_ENTRY = 6;
const DOS_ENTRY = 4;

export function atariOutdoorShapes(disk: AtariStDisk): Uint8Array {
  const raw = disk.read('WIZARD.DAT/OUT.TER');
  if (raw.length !== TERRAIN_ENTRIES * ST_ENTRY) throw new Error('An Atari ST terrain table is 768 bytes');
  const shapes = new Uint8Array(TERRAIN_ENTRIES);
  for (let t = 0; t < TERRAIN_USED; t++) shapes[t] = (raw[t * ST_ENTRY] << 8) | raw[t * ST_ENTRY + 1];
  return shapes;
}

export function dosOutdoorShapes(files: DosFiles): Uint8Array {
  const raw = files.read('outterr.dst');
  if (raw.length !== TERRAIN_ENTRIES * DOS_ENTRY) throw new Error('A DOS terrain table is 512 bytes');
  const shapes = new Uint8Array(TERRAIN_ENTRIES);
  for (let t = 0; t < TERRAIN_USED; t++) shapes[t] = raw[t * DOS_ENTRY + 3]!;
  return shapes;
}

const C64_LOAD_ADDRESS = 2;
const C64_TABLE = 0x180;

export function c64OutdoorShapes(files: C64Files): Uint8Array {
  const raw = files.read('CROWN.INIT');
  if (raw.length < C64_LOAD_ADDRESS + C64_TABLE + TERRAIN_USED) throw new Error('A C64 terrain file is too short');
  const shapes = new Uint8Array(TERRAIN_ENTRIES);
  for (let t = 0; t < TERRAIN_USED; t++) shapes[t] = raw[C64_LOAD_ADDRESS + C64_TABLE + t]!;
  return shapes;
}

export const DUNGEON_TERRAIN_USED = 127;

export function atariDungeonShapes(disk: AtariStDisk): Uint8Array {
  const raw = disk.read('WIZARD.DAT/DUN.TER');
  if (raw.length !== TERRAIN_ENTRIES * ST_ENTRY) throw new Error('An Atari ST terrain table is 768 bytes');
  return Uint8Array.from({ length: TERRAIN_ENTRIES }, (_, t) =>
    t < DUNGEON_TERRAIN_USED ? (raw[t * ST_ENTRY] << 8) | raw[t * ST_ENTRY + 1] : 0,
  );
}

export function dosDungeonShapes(files: DosFiles): Uint8Array {
  const raw = files.read('batterr.dst');
  if (raw.length !== TERRAIN_ENTRIES * DOS_ENTRY) throw new Error('A DOS terrain table is 512 bytes');
  return Uint8Array.from({ length: TERRAIN_ENTRIES }, (_, t) => (t < DUNGEON_TERRAIN_USED ? raw[t * DOS_ENTRY + 3] : 0));
}

export function c64DungeonShapes(files: C64Files): Uint8Array {
  const raw = files.read('MON.INIT');
  if (raw.length < C64_LOAD_ADDRESS + C64_TABLE + DUNGEON_TERRAIN_USED) throw new Error('A C64 terrain file is too short');
  return Uint8Array.from({ length: TERRAIN_ENTRIES }, (_, t) => (t < DUNGEON_TERRAIN_USED ? raw[C64_LOAD_ADDRESS + C64_TABLE + t] : 0));
}

export function atariTerrainAttributes(disk: AtariStDisk): TerrainAttributes {
  const raw = disk.read('WIZARD.DAT/DUN.TER');
  if (raw.length !== TERRAIN_ENTRIES * ST_ENTRY) throw new Error('An Atari ST terrain table is 768 bytes');
  return {
    first: Uint8Array.from({ length: DUNGEON_TERRAIN_USED }, (_, t) => raw[t * ST_ENTRY + 2]),
    second: Uint8Array.from({ length: DUNGEON_TERRAIN_USED }, (_, t) => raw[t * ST_ENTRY + 3]),
  };
}

export function dosTerrainAttributes(files: DosFiles): TerrainAttributes {
  const raw = files.read('batterr.dst');
  if (raw.length !== TERRAIN_ENTRIES * DOS_ENTRY) throw new Error('A DOS terrain table is 512 bytes');
  return {
    first: Uint8Array.from({ length: DUNGEON_TERRAIN_USED }, (_, t) => raw[t * DOS_ENTRY]),
    second: Uint8Array.from({ length: DUNGEON_TERRAIN_USED }, (_, t) => raw[t * DOS_ENTRY + 1]),
  };
}

export function c64TerrainAttributes(files: C64Files): TerrainAttributes {
  const raw = files.read('MON.INIT');
  if (raw.length < C64_LOAD_ADDRESS + C64_TABLE) throw new Error('A C64 terrain file is too short');
  return {
    first: raw.slice(C64_LOAD_ADDRESS, C64_LOAD_ADDRESS + DUNGEON_TERRAIN_USED),
    second: raw.slice(C64_LOAD_ADDRESS + TERRAIN_ENTRIES, C64_LOAD_ADDRESS + TERRAIN_ENTRIES + DUNGEON_TERRAIN_USED),
  };
}
