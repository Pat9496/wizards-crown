const SIGNATURE = 'GCR-1541';
const HEADER_BYTES = 12;
const SECTOR_BYTES = 256;
const STANDARD_TRACKS = 35;
const SECTORS_PER_ZONE = [
  { last: 17, sectors: 21 },
  { last: 24, sectors: 19 },
  { last: 30, sectors: 18 },
  { last: 35, sectors: 17 },
];
const HEADER_MARK = 0x08;
const DATA_MARK = 0x07;
const GCR_DECODE: Record<number, number> = {
  0x0a: 0x0,
  0x0b: 0x1,
  0x12: 0x2,
  0x13: 0x3,
  0x0e: 0x4,
  0x0f: 0x5,
  0x16: 0x6,
  0x17: 0x7,
  0x09: 0x8,
  0x19: 0x9,
  0x1a: 0xa,
  0x1b: 0xb,
  0x0d: 0xc,
  0x1d: 0xd,
  0x1e: 0xe,
  0x15: 0xf,
};

const SECTOR_COUNT = 683;
const ERROR_NONE = 1;
const ERROR_NO_DATA = 4;

export const D64_BYTES = SECTOR_COUNT * SECTOR_BYTES + SECTOR_COUNT;

export function sectorsOnTrack(track: number): number {
  const zone = SECTORS_PER_ZONE.find((z) => track <= z.last);
  if (!zone) throw new Error(`Track ${track} is outside the standard 35`);
  return zone.sectors;
}

function trackStart(track: number): number {
  let start = 0;
  for (let t = 1; t < track; t++) start += sectorsOnTrack(t);
  return start;
}

class Bits {
  private readonly bytes: Uint8Array;
  readonly length: number;

  constructor(bytes: Uint8Array) {
    this.bytes = bytes;
    this.length = bytes.length * 8;
  }

  bit(position: number): number {
    const p = position % this.length;
    return (this.bytes[p >> 3] >> (7 - (p & 7))) & 1;
  }

  read(position: number, count: number): number {
    let value = 0;
    for (let i = 0; i < count; i++) value = (value << 1) | this.bit(position + i);
    return value;
  }

  decode(position: number, bytes: number): Uint8Array | undefined {
    const out = new Uint8Array(bytes);
    for (let group = 0; group < bytes / 4; group++) {
      const at = position + group * 40;
      const nibbles: number[] = [];
      for (let i = 0; i < 8; i++) {
        const nibble = GCR_DECODE[this.read(at + i * 5, 5)];
        if (nibble === undefined) return undefined;
        nibbles.push(nibble);
      }
      for (let i = 0; i < 4; i++) out[group * 4 + i] = (nibbles[i * 2] << 4) | nibbles[i * 2 + 1];
    }
    return out;
  }

  nextSync(from: number, limit: number): number | undefined {
    let run = 0;
    for (let p = from; p < limit; p++) {
      if (this.bit(p) === 1) run++;
      else {
        if (run >= 10) return p;
        run = 0;
      }
    }
    return undefined;
  }
}

function readTrack(track: Uint8Array, trackNumber: number, out: Uint8Array, found: Set<number>): void {
  const bits = new Bits(track);
  const first = trackStart(trackNumber);
  const total = sectorsOnTrack(trackNumber);
  let position = 0;
  let wanted: number | undefined;
  const limit = bits.length * 2;
  while (position < limit) {
    const sync = bits.nextSync(position, limit);
    if (sync === undefined) break;
    const block = bits.decode(sync, 8);
    position = sync + 1;
    if (!block) continue;
    if (block[0] === HEADER_MARK) {
      wanted = block[3] === trackNumber && block[2] < total ? block[2] : undefined;
    } else if (block[0] === DATA_MARK && wanted !== undefined) {
      const data = bits.decode(sync, 260);
      if (data && !found.has(wanted)) {
        out.set(data.subarray(1, 1 + SECTOR_BYTES), (first + wanted) * SECTOR_BYTES);
        out[SECTOR_COUNT * SECTOR_BYTES + first + wanted] = ERROR_NONE;
        found.add(wanted);
      }
      wanted = undefined;
    }
  }
}

export interface G64Result {
  image: Uint8Array;
  missing: number;
  missingSectors: [number, number][];
}

export function g64ToD64(raw: Uint8Array): G64Result {
  if (raw.length < HEADER_BYTES || String.fromCharCode(...raw.subarray(0, SIGNATURE.length)) !== SIGNATURE)
    throw new Error('Not a G64 disk image');
  const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  const entries = raw[9];
  const image = new Uint8Array(D64_BYTES);
  let missing = 0;
  const missingSectors: [number, number][] = [];
  for (let track = 1; track <= STANDARD_TRACKS; track++) {
    const slot = (track - 1) * 2;
    const found = new Set<number>();
    if (slot < entries) {
      const offset = view.getUint32(HEADER_BYTES + slot * 4, true);
      if (offset > 0 && offset + 2 <= raw.length) {
        const length = view.getUint16(offset, true);
        if (offset + 2 + length <= raw.length) readTrack(raw.subarray(offset + 2, offset + 2 + length), track, image, found);
      }
    }
    missing += sectorsOnTrack(track) - found.size;
    for (let sector = 0; sector < sectorsOnTrack(track); sector++)
      if (!found.has(sector)) {
        missingSectors.push([track, sector]);
        image[SECTOR_COUNT * SECTOR_BYTES + trackStart(track) + sector] = ERROR_NO_DATA;
      }
  }
  return { image, missing, missingSectors };
}
