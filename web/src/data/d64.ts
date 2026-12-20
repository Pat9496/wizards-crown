const SECTOR = 256;
const ZONES = [
  { last: 17, sectors: 21 },
  { last: 24, sectors: 19 },
  { last: 30, sectors: 18 },
  { last: 40, sectors: 17 },
];
const SIZES = new Map([
  [683 * SECTOR, 35],
  [683 * SECTOR + 683, 35],
  [768 * SECTOR, 40],
  [768 * SECTOR + 768, 40],
]);
const DIRECTORY_TRACK = 18;
const NO_ERROR = 1;
const FILE_TYPES = ['DEL', 'SEQ', 'PRG', 'USR', 'REL'];

export interface D64Entry {
  name: string;
  type: string;
  blocks: number;
  track: number;
  sector: number;
}

export class D64Disk {
  readonly name: string;
  readonly entries: D64Entry[];
  private readonly image: Uint8Array;
  private readonly tracks: number;
  private readonly errors: Uint8Array | undefined;

  constructor(image: Uint8Array) {
    const tracks = SIZES.get(image.length);
    if (tracks === undefined) throw new Error('Not a D64 disk image: unexpected size');
    this.image = image;
    this.tracks = tracks;
    const sectors = tracks === 35 ? 683 : 768;
    this.errors = image.length > sectors * SECTOR ? image.subarray(sectors * SECTOR) : undefined;
    const bam = this.sector(DIRECTORY_TRACK, 0);
    this.name = petscii(bam.subarray(0x90, 0xa0));
    this.entries = this.readDirectory();
  }

  exists(name: string): boolean {
    return this.entries.some((e) => same(e.name, name));
  }

  canRead(name: string): boolean {
    if (!this.exists(name)) return false;
    try {
      this.read(name);
      return true;
    } catch {
      return false;
    }
  }

  read(name: string): Uint8Array {
    const entry = this.entries.find((e) => same(e.name, name));
    if (!entry) throw new Error(`${name} not found on the disk`);
    return this.readChain(entry.track, entry.sector);
  }

  private offset(track: number, sector: number): number {
    if (track < 1 || track > this.tracks) throw new Error(`Track ${track} is outside the disk`);
    let before = 0;
    let first = 1;
    for (const zone of ZONES) {
      if (track <= zone.last) {
        if (sector < 0 || sector >= zone.sectors) throw new Error(`Sector ${sector} is outside track ${track}`);
        return (before + (track - first) * zone.sectors + sector) * SECTOR;
      }
      before += (zone.last - first + 1) * zone.sectors;
      first = zone.last + 1;
    }
    throw new Error(`Track ${track} is outside the disk`);
  }

  private sector(track: number, sector: number): Uint8Array {
    const at = this.offset(track, sector);
    const error = this.errors?.[at / SECTOR];
    if (error !== undefined && error !== 0 && error !== NO_ERROR)
      throw new Error(`Track ${track} sector ${sector} is unreadable on this disk image`);
    return this.image.subarray(at, at + SECTOR);
  }

  private readDirectory(): D64Entry[] {
    const out: D64Entry[] = [];
    const seen = new Set<number>();
    let track = DIRECTORY_TRACK;
    let sector = 1;
    while (track !== 0) {
      const key = track * 256 + sector;
      if (seen.has(key)) throw new Error('Damaged directory chain');
      seen.add(key);
      const block = this.sector(track, sector);
      for (let i = 0; i < 8; i++) {
        const at = i * 32;
        const type = block[at + 2];
        if ((type & 0x80) === 0 || (type & 7) > 4) continue;
        out.push({
          name: petscii(block.subarray(at + 5, at + 21)),
          type: FILE_TYPES[type & 7],
          track: block[at + 3],
          sector: block[at + 4],
          blocks: block[at + 30] | (block[at + 31] << 8),
        });
      }
      track = block[0]!;
      sector = block[1]!;
    }
    return out;
  }

  private readChain(firstTrack: number, firstSector: number): Uint8Array {
    const parts: Uint8Array[] = [];
    const seen = new Set<number>();
    let track = firstTrack;
    let sector = firstSector;
    while (track !== 0) {
      const key = track * 256 + sector;
      if (seen.has(key)) throw new Error('Damaged file chain');
      seen.add(key);
      const block = this.sector(track, sector);
      const last = block[0] === 0;
      parts.push(block.subarray(2, last ? Math.max(2, block[1] + 1) : SECTOR));
      track = block[0]!;
      sector = block[1]!;
    }
    const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
    let at = 0;
    for (const p of parts) {
      out.set(p, at);
      at += p.length;
    }
    return out;
  }
}

function same(a: string, b: string): boolean {
  return a.toUpperCase() === b.toUpperCase();
}

function petscii(raw: Uint8Array): string {
  let end = raw.length;
  while (end > 0 && raw[end - 1] === 0xa0) end--;
  let out = '';
  for (let i = 0; i < end; i++) out += String.fromCharCode(raw[i]);
  return out;
}
