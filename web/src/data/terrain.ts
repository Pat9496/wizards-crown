import { AtariStDisk } from './atariSt.ts';
import type { DosFiles } from './dosFiles.ts';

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
