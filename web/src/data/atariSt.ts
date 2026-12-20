const SECTOR = 512;
const DIR_ENTRY = 32;
const ATTR_VOLUME = 0x08;
const ATTR_DIRECTORY = 0x10;

export interface StEntry {
  name: string;
  directory: boolean;
  cluster: number;
  size: number;
}

export class AtariStDisk {
  readonly label: string;
  private readonly image: Uint8Array;
  private readonly spc: number;
  private readonly fat: Uint8Array;
  private readonly rootStart: number;
  private readonly rootEntries: number;
  private readonly dataStart: number;
  private readonly clusters: number;

  constructor(image: Uint8Array) {
    if (image.length < SECTOR * 2) throw new Error('Not an Atari ST disk image: too small');
    this.image = image;
    const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
    const bps = view.getUint16(11, true);
    this.spc = view.getUint8(13);
    const reserved = view.getUint16(14, true);
    const fats = view.getUint8(16);
    this.rootEntries = view.getUint16(17, true);
    const total = view.getUint16(19, true);
    const perFat = view.getUint16(22, true);
    if (bps !== SECTOR || this.spc === 0 || fats === 0 || perFat === 0 || total === 0)
      throw new Error('Not an Atari ST disk image: unusable boot sector');
    if (total * SECTOR > image.length) throw new Error('Atari ST disk image is shorter than its boot sector says');
    this.fat = image.subarray(reserved * SECTOR, (reserved + perFat) * SECTOR);
    this.rootStart = (reserved + fats * perFat) * SECTOR;
    this.dataStart = this.rootStart + this.rootEntries * DIR_ENTRY;
    this.clusters = Math.floor((total * SECTOR - this.dataStart) / (this.spc * SECTOR));
    this.label = this.readEntries(image.subarray(this.rootStart, this.dataStart), true).find((e) => e.label)?.name ?? '';
  }

  list(path = ''): StEntry[] {
    return this.directory(path).map(({ label: _label, ...entry }) => entry);
  }

  exists(path: string): boolean {
    try {
      this.find(path);
      return true;
    } catch {
      return false;
    }
  }

  read(path: string): Uint8Array {
    const entry = this.find(path);
    if (entry.directory) throw new Error(`${path} is a directory`);
    return this.readChain(entry.cluster, entry.size);
  }

  walk(path = ''): string[] {
    const out: string[] = [];
    for (const entry of this.list(path)) {
      const full = path ? `${path}/${entry.name}` : entry.name;
      if (entry.directory) out.push(...this.walk(full));
      else out.push(full);
    }
    return out;
  }

  private find(path: string): StEntry {
    const parts = path.split('/').filter((p) => p !== '');
    if (parts.length === 0) throw new Error('Empty path');
    let current = '';
    let entry: StEntry | undefined;
    for (const part of parts) {
      entry = this.directory(current).find((e) => e.name.toUpperCase() === part.toUpperCase());
      if (!entry) throw new Error(`${path} not found on the disk`);
      current = current ? `${current}/${entry.name}` : entry.name;
    }
    return entry!;
  }

  private directory(path: string): (StEntry & { label: boolean })[] {
    if (path.split('/').every((p) => p === '')) return this.readEntries(this.image.subarray(this.rootStart, this.dataStart), false);
    const entry = this.find(path);
    if (!entry.directory) throw new Error(`${path} is not a directory`);
    return this.readEntries(this.readChain(entry.cluster, null), false);
  }

  private readEntries(raw: Uint8Array, keepLabel: boolean): (StEntry & { label: boolean })[] {
    const view = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
    const out: (StEntry & { label: boolean })[] = [];
    for (let at = 0; at + DIR_ENTRY <= raw.length; at += DIR_ENTRY) {
      const first = raw[at];
      if (first === 0) break;
      if (first === 0xe5 || first === 0x2e) continue;
      const attr = raw[at + 11];
      const label = (attr & ATTR_VOLUME) !== 0;
      if (label && !keepLabel) continue;
      const base = ascii(raw, at, 8);
      const ext = ascii(raw, at + 8, 3);
      out.push({
        name: label ? (base + ext).replace(/[\0 ]+$/, '') : ext ? `${base}.${ext}` : base,
        directory: (attr & ATTR_DIRECTORY) !== 0,
        cluster: view.getUint16(at + 26, true),
        size: view.getUint32(at + 28, true),
        label,
      });
    }
    return out;
  }

  private next(cluster: number): number {
    const at = (cluster * 3) >> 1;
    if (at + 1 >= this.fat.length) throw new Error(`Cluster ${cluster} lies outside the FAT`);
    const pair = this.fat[at] | (this.fat[at + 1] << 8);
    return cluster & 1 ? pair >> 4 : pair & 0xfff;
  }

  private readChain(first: number, size: number | null): Uint8Array {
    const chunk = this.spc * SECTOR;
    const parts: Uint8Array[] = [];
    let cluster = first;
    for (let guard = 0; cluster >= 2 && cluster < 0xff0; guard++) {
      if (guard > this.clusters || cluster - 2 >= this.clusters) throw new Error('Damaged cluster chain');
      const at = this.dataStart + (cluster - 2) * chunk;
      parts.push(this.image.subarray(at, at + chunk));
      cluster = this.next(cluster);
    }
    const all = new Uint8Array(parts.length * chunk);
    parts.forEach((p, i) => all.set(p, i * chunk));
    return size === null ? all : all.slice(0, size);
  }
}

function ascii(raw: Uint8Array, at: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(raw[at + i]);
  return out.trimEnd();
}
