import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const GAMEDATA = fileURLToPath(new URL('../../../gamedata/wizardscrown', import.meta.url));
export const SRC = fileURLToPath(new URL('../../../src', import.meta.url));

export interface GameImages {
  program: Uint8Array | undefined;
  data: Uint8Array | undefined;
  cartridge: Uint8Array | undefined;
}

export function findImages(dirs: string[] = [GAMEDATA, SRC]): GameImages {
  const found: GameImages = { program: undefined, data: undefined, cartridge: undefined };
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const lower = name.toLowerCase();
      if (lower.endsWith('.st')) {
        const key = lower.includes('data') ? 'data' : 'program';
        found[key] ??= new Uint8Array(readFileSync(join(dir, name)));
      } else if (lower.endsWith('.crt')) found.cartridge ??= new Uint8Array(readFileSync(join(dir, name)));
    }
  }
  return found;
}
