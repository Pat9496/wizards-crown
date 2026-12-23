import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { enhancePicture } from '../src/data/enhance.ts';
import { PICTURE_HEIGHT, PICTURE_WIDTH, atariPicture } from '../src/data/picture.ts';
import { titlePictures } from '../src/data/title.ts';

const images = findImages();

describe('atariPicture', () => {
  it('rejects data that is not a low resolution picture', () => {
    expect(() => atariPicture(new Uint8Array(10))).toThrow();
    const wrong = new Uint8Array(32034);
    wrong[1] = 1;
    expect(() => atariPicture(wrong)).toThrow();
  });
  it('reads planes into colour numbers', () => {
    const raw = new Uint8Array(32034);
    raw[34] = 0x80;
    raw[36] = 0x80;
    const picture = atariPicture(raw);
    expect(picture.pixels).toHaveLength(PICTURE_WIDTH * PICTURE_HEIGHT);
    expect(picture.pixels[0]).toBe(3);
    expect(picture.pixels[1]).toBe(0);
  });
});

describe('enhancePicture', () => {
  it('keeps the size and adds shades', () => {
    const raw = new Uint8Array(32034);
    for (let i = 34; i < raw.length; i += 2) raw[i] = 0xff;
    raw[2] = 0;
    raw[3] = 0x70;
    const base = atariPicture(raw);
    const result = enhancePicture(base, PICTURE_WIDTH);
    expect(result.pixels).toHaveLength(base.pixels.length);
    expect(new Set(result.pixels).size).toBeGreaterThan(1);
  });
});

describe.skipIf(!images.program)('the title screen', () => {
  it('offers the enhanced picture first and the original after it, both 320 by 200', () => {
    const pictures = titlePictures(images);
    expect(pictures.map((p) => p.label)).toEqual(['Atari ST (enhanced)', 'Atari ST']);
    for (const p of pictures) expect(p.picture.pixels).toHaveLength(PICTURE_WIDTH * PICTURE_HEIGHT);
  });
});
