import { describe, expect, it } from 'vitest';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { enhancePicture } from '../src/data/enhance.ts';
import { findImages } from '../src/data/files.ts';
import { PICTURE_HEIGHT, PICTURE_WIDTH, atariPicture, type Picture } from '../src/data/picture.ts';
import { enhanceTitle, findBolts, findSky, skyGradient, skyTones } from '../src/data/sky.ts';
import { titlePictures } from '../src/data/title.ts';

const images = findImages();

function brightness([r, g, b]: number[]): number {
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

function synthetic(width: number, height: number, paint: (x: number, y: number) => number): Picture {
  const palette = Array.from({ length: 16 }, (_, i): [number, number, number] => [i * 16, i * 12, i * 8 + 20]);
  const pixels = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) pixels[y * width + x] = paint(x, y);
  return { palette, pixels };
}

describe('skyGradient', () => {
  it('runs from dark to light and is clamped', () => {
    expect(skyGradient(-3)).toEqual(skyGradient(0));
    expect(skyGradient(7)).toEqual(skyGradient(1));
    expect(brightness(skyGradient(1))).toBeGreaterThan(brightness(skyGradient(0)));
  });
  it('never gets darker as the tone rises', () => {
    let last = -1;
    for (let step = 0; step <= 40; step++) {
      const now = brightness(skyGradient(step / 40));
      expect(now).toBeGreaterThanOrEqual(last);
      last = now;
    }
  });
});

describe('findSky', () => {
  it('floods from the top row over the sky colours only', () => {
    const picture = synthetic(6, 5, (x, y) => (y === 2 ? 4 : x === 3 && y === 4 ? 12 : y < 2 ? (x % 2 ? 9 : 12) : 12));
    const sky = findSky(picture, 6);
    expect(Array.from(sky.slice(0, 12))).toEqual(new Array(12).fill(1));
    expect(Array.from(sky.slice(12, 18))).toEqual(new Array(6).fill(0));
    expect(sky[4 * 6 + 3]).toBe(0);
  });
});

describe('findBolts', () => {
  const width = 64;
  const bolt = (x: number, y: number, long: boolean) => (y === 10 && x >= 4 && x < (long ? 44 : 14) ? 14 : 12);
  it('takes a long thin run of the bolt colour inside the sky', () => {
    const picture = synthetic(width, 20, (x, y) => bolt(x, y, true));
    const bolts = findBolts(picture, width, findSky(picture, width));
    expect(bolts.reduce((a, b) => a + b, 0)).toBe(40);
  });
  it('leaves short runs alone', () => {
    const picture = synthetic(width, 20, (x, y) => bolt(x, y, false));
    const bolts = findBolts(picture, width, findSky(picture, width));
    expect(bolts.reduce((a, b) => a + b, 0)).toBe(0);
  });
  it('leaves a run that touches something other than sky', () => {
    const picture = synthetic(width, 20, (x, y) => (y === 11 && x === 20 ? 7 : bolt(x, y, true)));
    const bolts = findBolts(picture, width, findSky(picture, width));
    expect(bolts.reduce((a, b) => a + b, 0)).toBe(0);
  });
});

describe('skyTones', () => {
  it('is brighter where the dither is mostly light', () => {
    const picture = synthetic(60, 12, (x, y) => (x < 30 ? 12 : (x + y) % 5 === 0 ? 12 : 9));
    const sky = findSky(picture, 60);
    const tones = skyTones(picture, 60, sky, new Uint8Array(sky.length));
    expect(tones[6 * 60 + 5]).toBeLessThan(0.2);
    expect(tones[6 * 60 + 55]).toBeGreaterThan(0.6);
    for (const tone of tones) expect(tone >= 0 && tone <= 1).toBe(true);
  });
});

describe('enhanceTitle', () => {
  const width = 64;
  const height = 24;
  const paint = (x: number, y: number): number => {
    if (y === 10 && x >= 4 && x < 44) return 14;
    if (y >= 20) return 7;
    return x < 32 ? 12 : 9;
  };
  const picture = synthetic(width, height, paint);
  const result = enhanceTitle(picture, width);
  const plain = enhancePicture(picture, width);
  const colourAt = (p: Picture, x: number, y: number) => p.palette[p.pixels[y * width + x]];

  it('keeps everything that is not sky as the plain enhancement draws it', () => {
    for (let x = 0; x < width; x++) expect(colourAt(result, x, 22)).toEqual(colourAt(plain, x, 22));
  });
  it('draws the bolt with a white core and a glow that fades into the sky', () => {
    expect(colourAt(result, 20, 10)).toEqual([255, 255, 255]);
    const near = brightness(colourAt(result, 20, 11));
    const far = brightness(colourAt(result, 20, 3));
    expect(near).toBeGreaterThan(far + 20);
  });
  it('turns the two sky colours into many tones', () => {
    const tones = new Set<string>();
    for (let y = 0; y < 6; y++) for (let x = 0; x < width; x++) tones.add(colourAt(result, x, y).join(','));
    expect(tones.size).toBeGreaterThan(4);
    expect(result.palette.length).toBeLessThanOrEqual(256);
  });
});

describe.skipIf(!images.program)('the enhanced title sky', () => {
  const raw = atariPicture(new AtariStDisk(images.program!).read('WIZARD.DAT/WIZPIC.DAT'));
  const plain = enhancePicture(raw, PICTURE_WIDTH);
  const enhanced = enhanceTitle(raw, PICTURE_WIDTH);
  const sky = findSky(raw, PICTURE_WIDTH);
  const bolts = findBolts(raw, PICTURE_WIDTH, sky);
  const colourAt = (p: Picture, i: number) => p.palette[p.pixels[i]];

  it('keeps the original picture exactly as it was decoded', () => {
    const pictures = titlePictures(images);
    expect(pictures[1].picture.pixels).toEqual(raw.pixels);
    expect(pictures[1].picture.palette).toEqual(raw.palette);
    expect(enhanced.pixels).toHaveLength(PICTURE_WIDTH * PICTURE_HEIGHT);
    expect(enhanced.palette.length).toBeLessThanOrEqual(256);
  });
  it('changes nothing outside the sky and the bolts', () => {
    for (let i = 0; i < raw.pixels.length; i++) if (!sky[i] && !bolts[i]) expect(colourAt(enhanced, i)).toEqual(colourAt(plain, i));
  });
  it('finds a sky in the upper part and a bolt on the left', () => {
    let skyCount = 0;
    let lowest = 0;
    for (let i = 0; i < sky.length; i++)
      if (sky[i]) {
        skyCount++;
        lowest = Math.max(lowest, Math.floor(i / PICTURE_WIDTH));
      }
    expect(skyCount).toBeGreaterThan(20000);
    expect(lowest).toBeLessThan(170);
    let boltCount = 0;
    for (let i = 0; i < bolts.length; i++)
      if (bolts[i]) {
        boltCount++;
        expect(i % PICTURE_WIDTH).toBeLessThan(72);
      }
    expect(boltCount).toBeGreaterThan(100);
  });
  it('makes the sky smooth, with many more tones than the two dithered blues', () => {
    const tones = new Set<string>();
    let worst = 0;
    for (let y = 0; y < PICTURE_HEIGHT; y++)
      for (let x = 0; x + 1 < PICTURE_WIDTH; x++) {
        const i = y * PICTURE_WIDTH + x;
        if (!sky[i] || !sky[i + 1] || (x < 80 && y < 120)) continue;
        tones.add(colourAt(enhanced, i).join(','));
        const a = colourAt(enhanced, i);
        const b = colourAt(enhanced, i + 1);
        worst = Math.max(worst, Math.abs(a[0] - b[0]), Math.abs(a[1] - b[1]), Math.abs(a[2] - b[2]));
      }
    expect(tones.size).toBeGreaterThan(12);
    expect(worst).toBeLessThanOrEqual(12);
  });
  it('keeps the light and dark of the original dither', () => {
    let lightSum = 0;
    let lightCount = 0;
    let darkSum = 0;
    let darkCount = 0;
    for (let y = 0; y < PICTURE_HEIGHT; y++)
      for (let x = 80; x < PICTURE_WIDTH; x++) {
        const i = y * PICTURE_WIDTH + x;
        if (!sky[i]) continue;
        if (raw.pixels[i] === 9) {
          lightSum += brightness(colourAt(enhanced, i));
          lightCount++;
        } else if (raw.pixels[i] === 12) {
          darkSum += brightness(colourAt(enhanced, i));
          darkCount++;
        }
      }
    expect(lightSum / lightCount).toBeGreaterThan(darkSum / darkCount);
  });
  it('draws the bolts white and brighter than the sky beside them', () => {
    let checked = 0;
    for (let i = 0; i < bolts.length; i++) {
      if (!bolts[i]) continue;
      expect(colourAt(enhanced, i)).toEqual([255, 255, 255]);
      const x = i % PICTURE_WIDTH;
      for (const side of [i - 6, i + 6])
        if (x >= 6 && x + 6 < PICTURE_WIDTH && sky[side] && !bolts[side]) {
          expect(brightness(colourAt(enhanced, i))).toBeGreaterThan(brightness(colourAt(enhanced, side)));
          checked++;
        }
    }
    expect(checked).toBeGreaterThan(50);
  });
});
