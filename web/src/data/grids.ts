import { GRID_CELLS, type MapData } from '../game/model.ts';

const TILE_MASK = 0x7f;
const MARK_BIT = 0x80;
const DOS_END_OF_FILE = 0x1a;
const C64_LOAD_ADDRESS = 2;

function split(values: ArrayLike<number>, markBit: number, tileMask: number): MapData {
  const tiles = new Uint8Array(GRID_CELLS);
  const marked = new Uint8Array(GRID_CELLS);
  for (let i = 0; i < GRID_CELLS; i++) {
    const value = values[i];
    tiles[i] = value & tileMask;
    marked[i] = (value & markBit) !== 0 ? 1 : 0;
    if ((value & ~(markBit | tileMask)) !== 0) throw new Error(`Map cell ${i} holds an unexpected value ${value}`);
  }
  return { tiles, marked };
}

export function dosMap(raw: Uint8Array): MapData {
  if (raw.length !== GRID_CELLS + 1 || raw[GRID_CELLS] !== DOS_END_OF_FILE)
    throw new Error('A DOS map is 900 bytes and an end-of-file mark');
  return split(raw, MARK_BIT, TILE_MASK);
}

export function c64Map(raw: Uint8Array): MapData {
  if (raw.length !== C64_LOAD_ADDRESS + GRID_CELLS) throw new Error('A C64 map is a load address and 900 bytes');
  return split(raw.subarray(C64_LOAD_ADDRESS), MARK_BIT, TILE_MASK);
}

export function atariMap(raw: Uint8Array): MapData {
  if (raw.length !== GRID_CELLS * 2) throw new Error('An Atari ST map is 900 16-bit words');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const words = new Uint16Array(GRID_CELLS);
  for (let i = 0; i < GRID_CELLS; i++) words[i] = view.getUint16(i * 2, false);
  return split(words, 0x8000, TILE_MASK);
}

export function dosEncounters(raw: Uint8Array): Uint8Array {
  if (raw.length !== GRID_CELLS + 1 || raw[GRID_CELLS] !== DOS_END_OF_FILE)
    throw new Error('A DOS encounter table is 900 bytes and an end-of-file mark');
  return raw.slice(0, GRID_CELLS);
}

export function c64Encounters(raw: Uint8Array): Uint8Array {
  if (raw.length !== C64_LOAD_ADDRESS + GRID_CELLS) throw new Error('A C64 encounter table is a load address and 900 bytes');
  return raw.slice(C64_LOAD_ADDRESS);
}

export function atariEncounters(raw: Uint8Array): Uint8Array {
  if (raw.length !== GRID_CELLS) throw new Error('An Atari ST encounter table is 900 bytes');
  return raw.slice();
}
