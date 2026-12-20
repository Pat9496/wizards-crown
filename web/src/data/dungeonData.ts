import { GRID_CELLS, type DungeonExtras } from '../game/model.ts';

export const DUNGEON_SETTINGS_BYTES = 288;
export const DUNGEON_EXTRAS_BYTES = 2 * GRID_CELLS + 320;
const C64_LOAD_ADDRESS = 2;

export function dungeonExtras(bytes: Uint8Array): DungeonExtras {
  if (bytes.length < DUNGEON_EXTRAS_BYTES) throw new Error(`Dungeon extras are at least ${DUNGEON_EXTRAS_BYTES} bytes`);
  return {
    layers: [bytes.slice(0, GRID_CELLS), bytes.slice(GRID_CELLS, 2 * GRID_CELLS)],
    records: bytes.slice(2 * GRID_CELLS, DUNGEON_EXTRAS_BYTES),
  };
}

export function dungeonSettings(bytes: Uint8Array): Uint8Array {
  if (bytes.length < DUNGEON_SETTINGS_BYTES) throw new Error(`Dungeon data is at least ${DUNGEON_SETTINGS_BYTES} bytes`);
  return bytes.slice(0, DUNGEON_SETTINGS_BYTES);
}

export function c64DungeonSettings(bytes: Uint8Array): Uint8Array {
  return dungeonSettings(bytes.subarray(C64_LOAD_ADDRESS));
}
