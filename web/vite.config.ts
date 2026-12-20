import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import { findImages, listFiles, SRC, versions } from './src/data/files.ts';

const GAMEDATA = fileURLToPath(new URL('../gamedata/wizardscrown', import.meta.url));

function hasImages(): boolean {
  return versions(findImages()).length > 0;
}

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

function developmentData(): Plugin {
  const roots = [GAMEDATA, SRC].filter((dir) => existsSync(dir));
  const files = () => roots.flatMap((root) => listFiles(root).map((path) => ({ root, path })));
  return {
    name: 'development-game-data',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/devdata/', (req, res, next) => {
        if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) {
          res.statusCode = 403;
          res.end();
          return;
        }
        const name = decodeURIComponent((req.url ?? '/').slice(1).split('?')[0] ?? '');
        try {
          if (name === 'index.json') {
            res.setHeader('Content-Type', 'application/json');
            res.end(JSON.stringify(files().map(({ root, path }) => relative(root, path))));
            return;
          }
          const hit = files().find(({ root, path }) => relative(root, path) === name && resolve(path).startsWith(resolve(root)));
          if (!hit) return next();
          res.setHeader('Content-Type', 'application/octet-stream');
          res.end(readFileSync(hit.path));
        } catch {
          next();
        }
      });
    },
  };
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
  plugins: [developmentData()],
  server: { port: 5173, host: true },
  build: { target: 'es2022' },
  test: { environment: 'node', include: tests(mode) },
}));
