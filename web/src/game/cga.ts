import { CGA_PALETTE, type Rgb } from '../data/shapes.ts';

export const CGA_WIDTH = 320;
export const CGA_HEIGHT = 200;

const VIDEO = 0xb8000;
const ODD_ROWS = 0x2000;
const ROW_BYTES = 80;

export function cgaPixels(memory: Uint8Array): Uint8Array {
  const out = new Uint8Array(CGA_WIDTH * CGA_HEIGHT);
  for (let y = 0; y < CGA_HEIGHT; y++)
    for (let x = 0; x < CGA_WIDTH; x++) {
      const byte = memory[VIDEO + (y & 1) * ODD_ROWS + (y >> 1) * ROW_BYTES + (x >> 2)];
      out[y * CGA_WIDTH + x] = (byte >> (6 - 2 * (x & 3))) & 3;
    }
  return out;
}

export function cgaRgba(pixels: Uint8Array, palette: readonly Rgb[] = CGA_PALETTE): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(pixels.length * 4);
  pixels.forEach((value, k) => {
    const [r, g, b] = palette[value];
    rgba[k * 4] = r;
    rgba[k * 4 + 1] = g;
    rgba[k * 4 + 2] = b;
    rgba[k * 4 + 3] = 255;
  });
  return rgba;
}
