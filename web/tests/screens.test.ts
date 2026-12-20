import { describe, expect, it } from 'vitest';
import { atariScreen, c64Screen, dosScreen } from '../src/data/screens.ts';

function appleScreen(rows: string[]): Uint8Array {
  const raw = new Uint8Array(1024).fill(0xa0);
  rows.forEach((row, r) => {
    const at = 128 * (r % 8) + 40 * Math.floor(r / 8);
    for (let c = 0; c < row.length; c++) raw[at + c] = row.charCodeAt(c) | 0x80;
  });
  return raw;
}

describe('text screens', () => {
  it('read a DOS page whose rows lie in the Apple II text-page order', () => {
    const rows = Array.from({ length: 24 }, (_, r) => `row ${r}`);
    expect(dosScreen(appleScreen(rows))).toEqual(rows);
  });
  it('read a C64 page of screen codes behind a load address, in one case', () => {
    const raw = new Uint8Array(1026).fill(32);
    raw.set([1, 2, 3, 33], 2);
    raw.set([8, 9], 2 + 40);
    expect(c64Screen(raw)).toEqual(['ABC!', 'HI']);
  });
  it('read an Atari ST message of lines, without its NULs or blank tail', () => {
    expect(atariScreen(new TextEncoder().encode('One\r\nTwo\0\r\n\r\n'))).toEqual(['One', 'Two']);
  });
  it('refuse a page of the wrong size', () => {
    expect(() => dosScreen(new Uint8Array(10))).toThrow();
    expect(() => c64Screen(new Uint8Array(1024))).toThrow();
  });
});
