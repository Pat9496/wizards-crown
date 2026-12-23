import { describe, expect, it } from 'vitest';
import { completeImages, packImages, unpackImages } from '../src/data/bundle.ts';
import { DosFiles } from '../src/data/dosFiles.ts';
import { emptyImages } from '../src/data/images.ts';

function full() {
  const images = emptyImages();
  images.dos = new DosFiles([['wc.exe', Uint8Array.of(1, 2, 3)]]);
  images.program = Uint8Array.of(4);
  images.data = Uint8Array.of(5, 6);
  images.c64Disks = [Uint8Array.of(7), Uint8Array.of(8, 9)];
  images.cartridge = Uint8Array.of(10);
  return images;
}

describe('bundle', () => {
  it('packs and unpacks every image', () => {
    const back = unpackImages(packImages(full()));
    expect([...back.dos!.read('wc.exe')]).toEqual([1, 2, 3]);
    expect([...back.program!]).toEqual([4]);
    expect([...back.data!]).toEqual([5, 6]);
    expect(back.c64Disks.map((d) => [...d])).toEqual([[7], [8, 9]]);
    expect([...back.cartridge!]).toEqual([10]);
  });
  it('rejects cut-off data', () => {
    expect(() => unpackImages(packImages(full()).subarray(0, 12))).toThrow();
    expect(() => unpackImages(new Uint8Array(2))).toThrow();
  });
  it('fills in the versions you lack and keeps your own', () => {
    const own = emptyImages();
    own.dos = new DosFiles([['wc.exe', Uint8Array.of(99)]]);
    const done = completeImages(own, full());
    expect([...done.dos!.read('wc.exe')]).toEqual([99]);
    expect([...done.program!]).toEqual([4]);
    expect(done.c64Disks).toHaveLength(2);
    expect(completeImages(own, undefined)).toBe(own);
  });
});
