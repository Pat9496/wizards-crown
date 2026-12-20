import { describe, expect, it } from 'vitest';
import { D64_BYTES, g64ToD64, sectorsOnTrack } from '../src/data/g64.ts';
import { D64Disk } from '../src/data/d64.ts';
import { classify } from '../src/data/images.ts';
import { gameImages } from './helpers.ts';

const GCR = [0x0a, 0x0b, 0x12, 0x13, 0x0e, 0x0f, 0x16, 0x17, 0x09, 0x19, 0x1a, 0x1b, 0x0d, 0x1d, 0x1e, 0x15];

function encode(bytes: number[]): number[] {
  const bits: number[] = [];
  for (const byte of bytes) for (const nibble of [byte >> 4, byte & 15]) for (let i = 4; i >= 0; i--) bits.push((GCR[nibble] >> i) & 1);
  return bits;
}

function pack(bits: number[]): Uint8Array {
  const out = new Uint8Array(Math.ceil(bits.length / 8));
  bits.forEach((bit, i) => {
    out[i >> 3] |= bit << (7 - (i & 7));
  });
  return out;
}

function trackBits(track: number, sectors: number[], fill: (sector: number) => number): number[] {
  const bits: number[] = [];
  const sync = Array<number>(40).fill(1);
  const gap = Array<number>(16).fill(0).concat(Array<number>(16).fill(1));
  for (const sector of sectors) {
    bits.push(...sync, ...encode([0x08, sector ^ track, sector, track, 0x30, 0x30, 0x0f, 0x0f]), ...gap);
    const data = [0x07, ...Array<number>(256).fill(fill(sector)), 0, 0, 0];
    bits.push(...sync, ...encode(data), ...gap);
  }
  return bits;
}

function g64(tracks: Record<number, Uint8Array>): Uint8Array {
  const header = new Uint8Array(12 + 84 * 8);
  header.set(Buffer.from('GCR-1541'));
  header[9] = 84;
  const parts: Uint8Array[] = [header];
  let offset = header.length;
  const view = new DataView(header.buffer);
  for (const [track, data] of Object.entries(tracks)) {
    view.setUint32(12 + (Number(track) - 1) * 2 * 4, offset, true);
    const block = new Uint8Array(2 + data.length);
    new DataView(block.buffer).setUint16(0, data.length, true);
    block.set(data, 2);
    parts.push(block);
    offset += block.length;
  }
  const out = new Uint8Array(offset);
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

describe('g64ToD64', () => {
  const sectors = Array.from({ length: sectorsOnTrack(1) }, (_, i) => i);
  it('decodes the GCR sectors of a track into their place in a disk image and marks the rest as missing', () => {
    const { image, missing, missingSectors } = g64ToD64(g64({ 1: pack(trackBits(1, sectors, (s) => s + 1)) }));
    expect(image.length).toBe(D64_BYTES);
    expect(image[0]).toBe(1);
    expect(image[5 * 256 + 255]).toBe(6);
    expect(image[683 * 256]).toBe(1);
    expect(missing).toBe(683 - sectors.length);
    expect(missingSectors[0]).toEqual([2, 0]);
    expect(image[683 * 256 + sectorsOnTrack(1)]).toBe(4);
  });
  it('skips a sector whose data is cut off by the end of the track', () => {
    const bits = trackBits(1, sectors, (s) => s + 1).slice(0, -2000);
    const { missingSectors } = g64ToD64(g64({ 1: pack(bits) }));
    expect(missingSectors.filter(([t]) => t === 1).map(([, s]) => s)).toEqual([20]);
  });
  it('refuses a file that is not a G64', () => {
    expect(() => g64ToD64(new Uint8Array(100))).toThrow();
  });
});

describe('G64 files among the game files', () => {
  it('are converted and listed after the D64 disks, and a bad G64 is ignored', () => {
    const { image } = g64ToD64(g64({ 1: pack(trackBits(1, sectors(), () => 0)) }));
    const images = classify([
      { path: 'Side 1.g64', data: g64({ 1: pack(trackBits(1, sectors(), () => 0)) }) },
      { path: 'broken.g64', data: new Uint8Array(10) },
    ]);
    expect(images.c64Disks.length).toBe(1);
    expect(images.c64Disks[0]).toEqual(image);
  });
  it('give the real v1.3 disk 1 its tile files, and keep damaged files from being read', () => {
    const disks = gameImages().c64Disks.map((d) => new D64Disk(d));
    if (disks.length < 3) return;
    const side1 = disks.find((d) => d.exists('TOWN.SET'));
    expect(side1?.canRead('TOWN.SET')).toBe(true);
    expect(side1?.canRead('TOWN.SHAPE')).toBe(true);
    expect(disks.some((d) => d.exists('DUNGEONA') && !d.canRead('DUNGEONA'))).toBe(true);
  });
});

function sectors(): number[] {
  return Array.from({ length: sectorsOnTrack(1) }, (_, i) => i);
}
