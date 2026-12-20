import { describe, expect, it } from 'vitest';
import { atariEncounters, atariMap, c64Encounters, c64Map, dosEncounters, dosMap } from '../src/data/grids.ts';
import { GRID_CELLS } from '../src/game/model.ts';

function cells(): number[] {
  const values = Array.from({ length: GRID_CELLS }, (_, i) => i % 68);
  values[5] = 0x98;
  return values;
}

describe('map grids', () => {
  it('read the same map from DOS, C64 and Atari ST layouts, with the marked cell', () => {
    const base = cells();
    const dos = dosMap(Uint8Array.from([...base, 0x1a]));
    const c64 = c64Map(Uint8Array.from([0x00, 0xc0, ...base]));
    const words = new Uint8Array(GRID_CELLS * 2);
    const view = new DataView(words.buffer);
    base.forEach((v, i) => view.setUint16(i * 2, (v & 0x7f) | ((v & 0x80) << 8), false));
    const st = atariMap(words);
    for (const map of [dos, c64, st]) {
      expect(map.tiles[5]).toBe(0x18);
      expect(map.marked[5]).toBe(1);
      expect(map.marked[6]).toBe(0);
      expect([...map.tiles]).toEqual([...dos.tiles]);
    }
  });
  it('refuse a wrong length or an unknown bit', () => {
    expect(() => dosMap(new Uint8Array(900))).toThrow();
    expect(() => c64Map(new Uint8Array(900))).toThrow();
    expect(() => atariMap(new Uint8Array(900))).toThrow();
    const words = new Uint8Array(GRID_CELLS * 2);
    words[1] = 0;
    words[0] = 0x01;
    expect(() => atariMap(words)).toThrow(/unexpected/);
  });
});

describe('encounter grids', () => {
  it('drop the DOS end-of-file mark and the C64 load address', () => {
    const base = Uint8Array.from({ length: GRID_CELLS }, (_, i) => i % 256);
    expect([...dosEncounters(Uint8Array.from([...base, 0x1a]))]).toEqual([...base]);
    expect([...c64Encounters(Uint8Array.from([0, 0, ...base]))]).toEqual([...base]);
    expect([...atariEncounters(base)]).toEqual([...base]);
  });
});
