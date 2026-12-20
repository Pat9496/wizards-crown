import { DosFiles } from './dosFiles.ts';

export type Version = 'dos' | 'atari-st' | 'c64';

export interface GameImages {
  dos: DosFiles | undefined;
  program: Uint8Array | undefined;
  data: Uint8Array | undefined;
  c64Disks: Uint8Array[];
  cartridge: Uint8Array | undefined;
}

export interface FileEntry {
  path: string;
  data: Uint8Array;
}

const DOS_MARKER = 'wc.exe';

export function emptyImages(): GameImages {
  return { dos: undefined, program: undefined, data: undefined, c64Disks: [], cartridge: undefined };
}

export function versions(images: GameImages): Version[] {
  const out: Version[] = [];
  if (images.dos) out.push('dos');
  if (images.program && images.data) out.push('atari-st');
  if (images.c64Disks.length > 0 || images.cartridge) out.push('c64');
  return out;
}

function parts(path: string): { dir: string; base: string } {
  const clean = path.replaceAll('\\', '/');
  const at = clean.lastIndexOf('/');
  return { dir: at < 0 ? '' : clean.slice(0, at), base: at < 0 ? clean : clean.slice(at + 1) };
}

export function classify(entries: FileEntry[]): GameImages {
  const found = emptyImages();
  const disks = new Map<string, Uint8Array>();
  const marker = entries.find((e) => parts(e.path).base.toLowerCase() === DOS_MARKER);
  if (marker) {
    const dir = parts(marker.path).dir;
    found.dos = new DosFiles(entries.filter((e) => parts(e.path).dir === dir).map((e) => [parts(e.path).base, e.data]));
  }
  for (const entry of entries) {
    const lower = parts(entry.path).base.toLowerCase();
    if (lower.endsWith('.st')) {
      const key = lower.includes('data') ? 'data' : 'program';
      found[key] ??= entry.data;
    } else if (lower.endsWith('.crt')) found.cartridge ??= entry.data;
    else if (lower.endsWith('.d64') && !disks.has(lower)) disks.set(lower, entry.data);
  }
  found.c64Disks = [...disks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, data]) => data);
  return found;
}
