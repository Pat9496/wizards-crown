import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { missingVersions, packImages, withoutStoreFiles } from '../src/data/bundle.ts';
import { findImages, versions } from '../src/data/files.ts';

const found = findImages();
const names = versions(found);
if (names.length === 0) {
  console.log('No game files found in gamedata/ or src/, so nothing was bundled');
  process.exit(0);
}
const folder = fileURLToPath(new URL('../public', import.meta.url));
mkdirSync(folder, { recursive: true });
const bundle = withoutStoreFiles(found);
writeFileSync(`${folder}/bundle.bin`, packImages(bundle));
console.log(`Bundled: ${names.join(', ')}`);
const absent = missingVersions(bundle);
if (absent.length > 0) {
  console.warn(`WARNING: the bundle is incomplete. Missing: ${absent.join(', ')}.`);
  console.warn(
    'A player whose copy lacks these versions will not get them, and loops that need them (for example the DOS program for Explore and the tactical battles) will be unavailable.',
  );
}
