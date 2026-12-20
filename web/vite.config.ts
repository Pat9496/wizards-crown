import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';
import { findImages, versions } from './src/data/files.ts';

const GAMEDATA = fileURLToPath(new URL('../gamedata/wizardscrown', import.meta.url));

function hasImages(): boolean {
  return versions(findImages()).length > 0;
}

function tests(mode: string): string[] {
  const dir = fileURLToPath(new URL('tests', import.meta.url));
  if (mode === 'nodata')
    return readdirSync(dir)
      .filter((f) => f.endsWith('.test.ts') && !/helpers|findImages/.test(readFileSync(join(dir, f), 'utf8')))
      .map((f) => `tests/${f}`);
  if (process.env.VITEST && !hasImages()) {
    console.error(
      [
        '',
        `The tests need your copy of Wizard's Crown (the DOS files, the Atari ST disk images, the C64 disk images or the C64 cartridge) in ${GAMEDATA}`,
        'Without it, `npm run test:nodata` runs the tests that need no game files.',
        '',
      ].join('\n'),
    );
    process.exit(1);
  }
  return ['tests/**/*.test.ts'];
}

export default defineConfig(({ mode }) => ({
  base: process.env.VITE_BASE ?? '/',
  server: { port: 5173, host: true },
  build: { target: 'es2022' },
  test: { environment: 'node', include: tests(mode) },
}));
