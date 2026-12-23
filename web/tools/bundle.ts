import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { packImages } from '../src/data/bundle.ts';
import { findImages, versions } from '../src/data/files.ts';

const found = findImages();
const names = versions(found);
if (names.length === 0) {
  console.log('No game files found in gamedata/ or src/, so nothing was bundled');
  process.exit(0);
}
const folder = fileURLToPath(new URL('../public', import.meta.url));
mkdirSync(folder, { recursive: true });
writeFileSync(`${folder}/bundle.bin`, packImages(found));
console.log(`Bundled: ${names.join(', ')}`);
