import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DosFiles } from './dosFiles.ts';

export const GAMEDATA = fileURLToPath(new URL('../../../gamedata/wizardscrown', import.meta.url));
export const SRC = fileURLToPath(new URL('../../../src', import.meta.url));

export type Version = 'dos' | 'atari-st' | 'c64-disk' | 'c64-cartridge';

export interface GameImages {
  dos: DosFiles | undefined;
  program: Uint8Array | undefined;
  data: Uint8Array | undefined;
  c64Disks: Uint8Array[];
  cartridge: Uint8Array | undefined;
}

const DOS_MARKER = 'wc.exe';

export function versions(images: GameImages): Version[] {
  const out: Version[] = [];
  if (images.dos) out.push('dos');
  if (images.program && images.data) out.push('atari-st');
  if (images.c64Disks.length > 0) out.push('c64-disk');
  if (images.cartridge) out.push('c64-cartridge');
  return out;
}

function isDosFolder(dir: string): boolean {
  return readdirSync(dir).some((f) => f.toLowerCase() === DOS_MARKER);
}

function readDos(dir: string): DosFiles {
  const entries: [string, Uint8Array][] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isFile()) entries.push([name, new Uint8Array(readFileSync(path))]);
  }
  return new DosFiles(entries);
}

export function findImages(dirs: string[] = [GAMEDATA, SRC]): GameImages {
  const found: GameImages = { dos: undefined, program: undefined, data: undefined, c64Disks: [], cartridge: undefined };
  const disks = new Map<string, Uint8Array>();
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    const candidates = [
      dir,
      ...readdirSync(dir)
        .map((n) => join(dir, n))
        .filter((p) => statSync(p).isDirectory()),
    ];
    for (const candidate of candidates) if (!found.dos && isDosFolder(candidate)) found.dos = readDos(candidate);
    for (const name of readdirSync(dir).sort()) {
      const lower = name.toLowerCase();
      const path = join(dir, name);
      if (!statSync(path).isFile()) continue;
      if (lower.endsWith('.st')) {
        const key = lower.includes('data') ? 'data' : 'program';
        found[key] ??= new Uint8Array(readFileSync(path));
      } else if (lower.endsWith('.crt')) found.cartridge ??= new Uint8Array(readFileSync(path));
      else if (lower.endsWith('.d64') && !disks.has(lower)) disks.set(lower, new Uint8Array(readFileSync(path)));
    }
  }
  found.c64Disks = [...disks.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, data]) => data);
  return found;
}
