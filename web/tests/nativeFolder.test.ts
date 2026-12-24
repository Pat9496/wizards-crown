import { describe, expect, it } from 'vitest';
import { MAX_FILE } from '../src/ui/installer.ts';
import { readFolder, type FolderItem, type FolderReader } from '../src/ui/nativeFolder.ts';

function fake(tree: Record<string, FolderItem[]>, sizes: Record<string, number> = {}): FolderReader {
  return {
    list: (path) => Promise.resolve(tree[path] ?? []),
    size: (path) => Promise.resolve(sizes[path] ?? 1),
    read: (path) => Promise.resolve(new TextEncoder().encode(path)),
  };
}

const file = (name: string): FolderItem => ({ name, isDirectory: false, isFile: true });
const folder = (name: string): FolderItem => ({ name, isDirectory: true, isFile: false });

describe('readFolder', () => {
  it('reads nested files with paths relative to the chosen folder', async () => {
    const reader = fake({
      '/games/wc': [file('b.bin'), folder('DOS')],
      '/games/wc/DOS': [file('a.exe'), folder('deep')],
      '/games/wc/DOS/deep': [file('c.dat')],
    });
    const entries = await readFolder('/games/wc', reader);
    expect(entries.map((entry) => entry.path)).toEqual(['b.bin', 'DOS/a.exe', 'DOS/deep/c.dat']);
    expect(new TextDecoder().decode(entries[1]?.data)).toBe('/games/wc/DOS/a.exe');
  });

  it('does not double a trailing separator in the chosen folder', async () => {
    const reader = fake({ '/games/wc/': [file('x')] });
    const entries = await readFolder('/games/wc/', reader);
    expect(new TextDecoder().decode(entries[0]?.data)).toBe('/games/wc/x');
  });

  it('joins Windows paths without doubling the backslash', async () => {
    const reader = fake({ 'C:\\wc\\': [file('x')] });
    const entries = await readFolder('C:\\wc\\', reader);
    expect(new TextDecoder().decode(entries[0]?.data)).toBe('C:\\wc\\x');
  });

  it('skips files over the size limit and entries that are neither files nor folders', async () => {
    const reader = fake(
      { '/r': [file('big'), file('ok'), { name: 'link', isDirectory: false, isFile: false }] },
      { '/r/big': MAX_FILE + 1, '/r/ok': MAX_FILE },
    );
    const entries = await readFolder('/r', reader);
    expect(entries.map((entry) => entry.path)).toEqual(['ok']);
  });

  it('returns nothing for an empty folder', async () => {
    expect(await readFolder('/empty', fake({}))).toEqual([]);
  });
});
