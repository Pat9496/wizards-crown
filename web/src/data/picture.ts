import type { Rgb } from './shapes.ts';

export const PICTURE_WIDTH = 320;
export const PICTURE_HEIGHT = 200;

export interface Picture {
  palette: Rgb[];
  pixels: Uint8Array;
}

const DEGAS_BYTES = 32034;
const DEGAS_PALETTE_AT = 2;
const DEGAS_PIXELS_AT = 34;
const COLOURS = 16;
const ROW_BYTES = 160;

export function atariPicture(raw: Uint8Array): Picture {
  if (raw.length !== DEGAS_BYTES || ((raw[0] << 8) | raw[1]) !== 0)
    throw new Error('An Atari ST picture is 32,034 bytes in low resolution');
  const palette: Rgb[] = [];
  for (let i = 0; i < COLOURS; i++) {
    const word = (raw[DEGAS_PALETTE_AT + i * 2] << 8) | raw[DEGAS_PALETTE_AT + i * 2 + 1];
    palette.push([0, 1, 2].map((c) => Math.round((((word >> (8 - c * 4)) & 7) * 255) / 7)) as Rgb);
  }
  const pixels = new Uint8Array(PICTURE_WIDTH * PICTURE_HEIGHT);
  for (let y = 0; y < PICTURE_HEIGHT; y++)
    for (let group = 0; group < PICTURE_WIDTH / 16; group++) {
      const at = DEGAS_PIXELS_AT + y * ROW_BYTES + group * 8;
      const planes = [0, 1, 2, 3].map((p) => (raw[at + p * 2] << 8) | raw[at + p * 2 + 1]);
      for (let x = 0; x < 16; x++) {
        let colour = 0;
        for (let p = 0; p < 4; p++) colour |= ((planes[p] >> (15 - x)) & 1) << p;
        pixels[y * PICTURE_WIDTH + group * 16 + x] = colour;
      }
    }
  return { palette, pixels };
}
