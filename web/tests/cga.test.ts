import { describe, expect, it } from 'vitest';
import { CGA_HEIGHT, CGA_WIDTH, cgaPixels, cgaRgba } from '../src/game/cga.ts';
import { CGA_PALETTE } from '../src/data/shapes.ts';

const VIDEO = 0xb8000;

function memory(): Uint8Array {
  return new Uint8Array(VIDEO + 0x4000);
}

describe('the CGA screen', () => {
  it('has 4 pixels in each byte, the high bits first', () => {
    const ram = memory();
    ram[VIDEO] = 0b00011011;
    const pixels = cgaPixels(ram);
    expect([...pixels.slice(0, 5)]).toEqual([0, 1, 2, 3, 0]);
    expect(pixels).toHaveLength(CGA_WIDTH * CGA_HEIGHT);
  });

  it('keeps the even rows in the first half and the odd rows in the second half', () => {
    const ram = memory();
    ram[VIDEO + 80] = 0b11000000;
    ram[VIDEO + 0x2000] = 0b01000000;
    ram[VIDEO + 0x2000 + 80] = 0b10000000;
    const pixels = cgaPixels(ram);
    expect(pixels[2 * CGA_WIDTH]).toBe(3);
    expect(pixels[CGA_WIDTH]).toBe(1);
    expect(pixels[3 * CGA_WIDTH]).toBe(2);
    expect(pixels[0]).toBe(0);
  });

  it('reaches the last pixel of the last row', () => {
    const ram = memory();
    ram[VIDEO + 0x2000 + 99 * 80 + 79] = 0b00000011;
    const pixels = cgaPixels(ram);
    expect(pixels[CGA_WIDTH * CGA_HEIGHT - 1]).toBe(3);
    expect(pixels[CGA_WIDTH * CGA_HEIGHT - 2]).toBe(0);
  });

  it('paints each pixel with its palette colour at full opacity', () => {
    const rgba = cgaRgba(Uint8Array.of(0, 1, 2, 3));
    expect(rgba).toHaveLength(16);
    CGA_PALETTE.forEach(([r, g, b], k) => expect([...rgba.slice(k * 4, k * 4 + 4)]).toEqual([r, g, b, 255]));
    expect([
      ...cgaRgba(Uint8Array.of(1), [
        [1, 2, 3],
        [4, 5, 6],
      ]),
    ]).toEqual([4, 5, 6, 255]);
  });
});
