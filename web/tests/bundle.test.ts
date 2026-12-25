import { describe, expect, it } from 'vitest';
import { completeImages, missingVersions, packImages, unpackImages, withoutStoreFiles } from '../src/data/bundle.ts';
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
  it('merges the DOS files one by one, your own file winning', () => {
    const bundled = emptyImages();
    bundled.dos = new DosFiles([
      ['wc.exe', Uint8Array.of(1)],
      ['map0', Uint8Array.of(2)],
    ]);
    const own = emptyImages();
    own.dos = new DosFiles([
      ['wc.exe', Uint8Array.of(99)],
      ['extra.dat', Uint8Array.of(5)],
    ]);
    const done = completeImages(own, bundled);
    expect(done.dos!.names()).toEqual(['extra.dat', 'map0', 'wc.exe']);
    expect([...done.dos!.read('wc.exe')]).toEqual([99]);
    expect([...done.dos!.read('map0')]).toEqual([2]);
  });
  it('fills in a lone Atari ST disk from the bundle', () => {
    const own = emptyImages();
    own.program = Uint8Array.of(40);
    const done = completeImages(own, full());
    expect([...done.program!]).toEqual([40]);
    expect([...done.data!]).toEqual([5, 6]);
  });
  it('puts your own C64 disks first and adds the bundled ones behind them', () => {
    const own = emptyImages();
    own.c64Disks = [Uint8Array.of(70)];
    const done = completeImages(own, full());
    expect(done.c64Disks.map((d) => [...d])).toEqual([[70], [7], [8, 9]]);
    expect([...done.cartridge!]).toEqual([10]);
  });
  it('lets a lone cartridge stand without the bundled disks', () => {
    const own = emptyImages();
    own.cartridge = Uint8Array.of(80);
    const done = completeImages(own, full());
    expect(done.c64Disks).toEqual([]);
    expect([...done.cartridge!]).toEqual([80]);
  });
  it('leaves the store metadata files out of a bundle', () => {
    const images = emptyImages();
    images.dos = new DosFiles([
      ['wc.exe', Uint8Array.of(1)],
      ['goggame-123.info', Uint8Array.of(2)],
      ['GOGGAME-123.id', Uint8Array.of(3)],
    ]);
    expect(withoutStoreFiles(images).dos!.names()).toEqual(['wc.exe']);
    expect(withoutStoreFiles(emptyImages()).dos).toBeUndefined();
  });
  it('names the versions a bundle lacks', () => {
    expect(missingVersions(full())).toEqual([]);
    const images = emptyImages();
    images.dos = new DosFiles([['wc.exe', Uint8Array.of(1)]]);
    expect(missingVersions(images)).toEqual(['atari-st', 'c64']);
  });
});
