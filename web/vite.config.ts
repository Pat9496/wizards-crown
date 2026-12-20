import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const GAMEDATA = fileURLToPath(new URL('../gamedata/wizardscrown', import.meta.url));
const SRC = fileURLToPath(new URL('../src', import.meta.url));

function hasImages(): boolean {
  return [GAMEDATA, SRC].some((dir) => existsSync(dir) && readdirSync(dir).some((f) => f.toLowerCase().endsWith('.st')));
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
        `The tests need your copy of Wizard's Crown (the Atari ST disk images and the C64 cartridge) in ${GAMEDATA}`,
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
