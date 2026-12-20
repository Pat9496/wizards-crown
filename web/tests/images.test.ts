import { zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { classify, versions } from '../src/data/images.ts';
import { expandZips } from '../src/data/zip.ts';

const bytes = (...v: number[]) => Uint8Array.from(v);

describe('classify', () => {
  it('finds the DOS folder by wc.exe and keeps only the files beside it', () => {
    const images = classify([
      { path: 'game/DOS/WC.EXE', data: bytes(1) },
      { path: 'game/DOS/map0', data: bytes(2) },
      { path: 'game/DOS/sub/other', data: bytes(3) },
      { path: 'game/readme.txt', data: bytes(4) },
    ]);
    expect(images.dos?.names()).toEqual(['map0', 'wc.exe']);
    expect(versions(images)).toEqual(['dos']);
  });
  it('tells the two Atari ST disks apart by the word Data in the name', () => {
    const images = classify([
      { path: "Wizard's Crown Data (1987)(SSI).st", data: bytes(1) },
      { path: "Wizard's Crown (1987)(SSI).st", data: bytes(2) },
    ]);
    expect(images.program).toEqual(bytes(2));
    expect(images.data).toEqual(bytes(1));
    expect(versions(images)).toEqual(['atari-st']);
  });
  it('orders the C64 disks by name, drops repeats, and counts the cartridge alone as the C64', () => {
    const disks = classify([
      { path: 'b/Disc 2.d64', data: bytes(2) },
      { path: 'a/Disc 1.d64', data: bytes(1) },
      { path: 'c/disc 1.d64', data: bytes(9) },
    ]);
    expect(disks.c64Disks).toEqual([bytes(1), bytes(2)]);
    expect(versions(classify([{ path: 'x.crt', data: bytes(1) }]))).toEqual(['c64']);
  });
  it('finds nothing in files of no version', () => {
    expect(versions(classify([{ path: 'photo.png', data: bytes(1) }]))).toEqual([]);
  });
  it('treats backslash paths like slashes', () => {
    expect(classify([{ path: 'DOS\\wc.exe', data: bytes(1) }]).dos?.exists('wc.exe')).toBe(true);
  });
});

describe('expandZips', () => {
  it('opens a zip into entries under its name, and leaves other files alone', () => {
    const zip = zipSync({ 'DOS/wc.exe': bytes(7), 'DOS/map0': bytes(8) });
    const entries = expandZips([
      { path: 'game.zip', data: zip },
      { path: 'x.st', data: bytes(1) },
    ]);
    expect(entries.map((e) => e.path).sort()).toEqual(['game.zip/DOS/map0', 'game.zip/DOS/wc.exe', 'x.st']);
    expect(versions(classify(entries))).toEqual(['dos']);
  });
  it('skips a file that is not a zip', () => {
    expect(expandZips([{ path: 'bad.zip', data: bytes(1, 2, 3) }])).toEqual([]);
  });
});
