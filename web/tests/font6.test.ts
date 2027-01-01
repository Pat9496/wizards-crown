import { describe, expect, it } from 'vitest';
import { GLYPH_HEIGHT, GLYPH_WIDTH, glyphPixel, glyphRows } from '../src/ui/font6.ts';

const printable = Array.from({ length: 95 }, (_, n) => String.fromCharCode(32 + n));

describe('font6', () => {
  it('has a glyph of six rows for every printable character', () => {
    for (const character of printable) {
      const rows = glyphRows(character);
      expect(rows).toHaveLength(GLYPH_HEIGHT);
      for (const row of rows) expect(row).toBeLessThan(1 << GLYPH_WIDTH);
    }
  });

  it('gives every printable character except the lower case letters its own glyph', () => {
    const own = printable.filter((character) => !/[a-z]/.test(character));
    const seen = new Set(own.map((character) => glyphRows(character).join(',')));
    expect(seen.size).toBe(own.length);
  });

  it('draws a lower case letter as its capital', () => {
    for (const letter of 'abcxyz') expect(glyphRows(letter)).toEqual(glyphRows(letter.toUpperCase()));
  });

  it('keeps capitals and digits inside five rows so they sit on the baseline', () => {
    for (const character of printable.filter((c) => /[A-Z0-9]/.test(c))) expect(glyphRows(character)[5]).toBe(0);
  });

  it('lets a comma and a semicolon drop below the baseline', () => {
    expect(glyphRows(',')[5]).not.toBe(0);
    expect(glyphRows(';')[5]).not.toBe(0);
  });

  it('draws the space blank and the letters not blank', () => {
    expect(glyphRows(' ').every((row) => row === 0)).toBe(true);
    for (const character of printable.filter((c) => /[A-Za-z0-9]/.test(c)))
      expect(glyphRows(character).some((row) => row !== 0)).toBe(true);
  });

  it('falls back to the question mark for anything else', () => {
    expect(glyphRows('\u00e9')).toEqual(glyphRows('?'));
    expect(glyphRows('')).toEqual(glyphRows('?'));
    expect(glyphRows('ab')).toEqual(glyphRows('?'));
  });

  it('reads pixels with the leftmost column as the highest bit', () => {
    expect(glyphPixel([16, 0, 0, 0, 0, 1], 0, 0)).toBe(true);
    expect(glyphPixel([16, 0, 0, 0, 0, 1], 1, 0)).toBe(false);
    expect(glyphPixel([16, 0, 0, 0, 0, 1], 4, 5)).toBe(true);
    expect(glyphPixel([16, 0, 0, 0, 0, 1], 3, 5)).toBe(false);
  });

  it('reports nothing outside the glyph', () => {
    const full = [31, 31, 31, 31, 31, 31];
    expect(glyphPixel(full, -1, 0)).toBe(false);
    expect(glyphPixel(full, GLYPH_WIDTH, 0)).toBe(false);
    expect(glyphPixel(full, 0, -1)).toBe(false);
    expect(glyphPixel(full, 0, GLYPH_HEIGHT)).toBe(false);
  });
});
