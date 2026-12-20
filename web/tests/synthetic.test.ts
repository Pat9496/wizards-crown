import { describe, expect, it } from 'vitest';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { D64Disk } from '../src/data/d64.ts';
import { DosFiles } from '../src/data/dosFiles.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';

function tinyDisk(): Uint8Array {
  const image = new Uint8Array(720 * 512);
  const view = new DataView(image.buffer);
  view.setUint16(11, 512, true);
  image[13] = 2;
  view.setUint16(14, 1, true);
  image[16] = 2;
  view.setUint16(17, 112, true);
  view.setUint16(19, 720, true);
  view.setUint16(22, 5, true);
  const fat = 512;
  image.set([0xf8, 0xff, 0xff, 0xff, 0x0f, 0x00, 0xff, 0x0f], fat);
  const root = (1 + 10) * 512;
  const put = (at: number, name: string, ext: string, attr: number, cluster: number, size: number) => {
    for (let i = 0; i < 8; i++) image[at + i] = name.charCodeAt(i) || 0x20;
    for (let i = 0; i < 3; i++) image[at + 8 + i] = ext.charCodeAt(i) || 0x20;
    image[at + 11] = attr;
    view.setUint16(at + 26, cluster, true);
    view.setUint32(at + 28, size, true);
  };
  put(root, 'LABEL', '', 0x08, 0, 0);
  put(root + 32, 'DIR', '', 0x10, 2, 0);
  const dataStart = root + 112 * 32;
  put(dataStart, '.', '', 0x10, 2, 0);
  put(dataStart + 32, 'HELLO', 'TXT', 0, 3, 5);
  image.set([0x4f, 0x4b, 0x4f, 0x4b, 0x21], dataStart + 1024);
  return image;
}

describe('AtariStDisk', () => {
  it('lists, walks and reads files in a directory, ignoring case', () => {
    const disk = new AtariStDisk(tinyDisk());
    expect(disk.label).toBe('LABEL');
    expect(disk.list().map((e) => e.name)).toEqual(['DIR']);
    expect(disk.walk()).toEqual(['DIR/HELLO.TXT']);
    expect([...disk.read('dir/hello.txt')]).toEqual([0x4f, 0x4b, 0x4f, 0x4b, 0x21]);
  });
  it('refuses what is not a disk image', () => {
    expect(() => new AtariStDisk(new Uint8Array(2048))).toThrow();
    expect(() => new AtariStDisk(new Uint8Array(10))).toThrow();
  });
  it('reports a missing file', () => {
    expect(() => new AtariStDisk(tinyDisk()).read('NOPE.TXT')).toThrow(/not found/);
  });
});

describe('EasyFlashCartridge', () => {
  it('refuses what is not an EasyFlash cartridge', () => {
    expect(() => new EasyFlashCartridge(new Uint8Array(100))).toThrow();
  });
});

function tinyD64(): Uint8Array {
  const image = new Uint8Array(174848);
  const at = (track: number, sector: number) => (track <= 17 ? (track - 1) * 21 + sector : 357 + (track - 18) * 19 + sector) * 256;
  const bam = at(18, 0);
  image.fill(0xa0, bam + 0x90, bam + 0xa0);
  image.set([0x54, 0x45, 0x53, 0x54], bam + 0x90);
  const dir = at(18, 1);
  image[dir] = 0;
  image[dir + 1] = 0xff;
  image.set([0x82, 1, 0], dir + 2);
  image.fill(0xa0, dir + 5, dir + 21);
  image.set([0x4d, 0x41, 0x50], dir + 5);
  image[dir + 30] = 2;
  const first = at(1, 0);
  image.set([1, 1, 0xaa, 0xbb], first);
  const second = at(1, 1);
  image.set([0, 4, 0xcc, 0xdd, 0xee], second);
  return image;
}

describe('D64Disk', () => {
  it('lists a file and follows its sector chain to the last used byte', () => {
    const disk = new D64Disk(tinyD64());
    expect(disk.name).toBe('TEST');
    expect(disk.entries.map((e) => [e.name, e.type, e.blocks])).toEqual([['MAP', 'PRG', 2]]);
    const data = disk.read('map');
    expect(data.length).toBe(254 + 3);
    expect([...data.subarray(0, 2)]).toEqual([0xaa, 0xbb]);
    expect([...data.subarray(254)]).toEqual([0xcc, 0xdd, 0xee]);
  });
  it('refuses what is not a D64 image and reports a missing file', () => {
    expect(() => new D64Disk(new Uint8Array(1000))).toThrow(/size/);
    expect(() => new D64Disk(tinyD64()).read('NOPE')).toThrow(/not found/);
  });
});

describe('DosFiles', () => {
  it('finds files whatever their case', () => {
    const files = new DosFiles([['WC.EXE', new Uint8Array([1, 2])]]);
    expect(files.exists('wc.exe')).toBe(true);
    expect([...files.read('Wc.Exe')]).toEqual([1, 2]);
    expect(() => files.read('x')).toThrow(/not found/);
  });
});
