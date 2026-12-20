import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { classify, type FileEntry, type GameImages } from './images.ts';
import { expandZips } from './zip.ts';

export { versions } from './images.ts';
export type { GameImages, Version } from './images.ts';

export const GAMEDATA = fileURLToPath(new URL('../../../gamedata/wizardscrown', import.meta.url));
export const SRC = fileURLToPath(new URL('../../../src', import.meta.url));

const MAX_DEPTH = 2;

export function listFiles(root: string, depth = MAX_DEPTH): string[] {
  const out: string[] = [];
  for (const name of readdirSync(root).sort()) {
    const path = join(root, name);
    if (statSync(path).isDirectory()) {
      if (depth > 0) out.push(...listFiles(path, depth - 1));
    } else out.push(path);
  }
  return out;
}

export function findImages(dirs: string[] = [GAMEDATA, SRC]): GameImages {
  const entries: FileEntry[] = [];
  for (const dir of dirs) {
    if (!existsSync(dir)) continue;
    for (const path of listFiles(dir)) entries.push({ path: relative(dir, path), data: new Uint8Array(readFileSync(path)) });
  }
  return classify(expandZips(entries));
}
