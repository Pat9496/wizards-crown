import type { FileEntry } from '../data/images.ts';
import { MAX_FILE } from './installer.ts';

export interface FolderItem {
  name: string;
  isDirectory: boolean;
  isFile: boolean;
}

export interface FolderReader {
  list(path: string): Promise<FolderItem[]>;
  size(path: string): Promise<number>;
  read(path: string): Promise<Uint8Array>;
}

export function insideTauri(): boolean {
  return typeof window !== 'undefined' && '__TAURI_INTERNALS__' in window;
}

function join(base: string, name: string): string {
  return base.endsWith('/') || base.endsWith('\\') ? `${base}${name}` : `${base}/${name}`;
}

export async function readFolder(root: string, reader: FolderReader): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  const walk = async (path: string, relative: string): Promise<void> => {
    const items = await reader.list(path);
    for (const item of [...items].sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(path, item.name);
      const shown = relative ? `${relative}/${item.name}` : item.name;
      if (item.isDirectory) await walk(full, shown);
      else if (item.isFile && (await reader.size(full)) <= MAX_FILE) entries.push({ path: shown, data: await reader.read(full) });
    }
  };
  await walk(root, '');
  return entries;
}

export async function chooseGameFolder(onChosen: () => void): Promise<FileEntry[] | undefined> {
  const { open } = await import('@tauri-apps/plugin-dialog');
  const { readDir, readFile, stat } = await import('@tauri-apps/plugin-fs');
  const chosen = await open({ directory: true, multiple: false, recursive: true, title: "Choose the Wizard's Crown folder" });
  if (typeof chosen !== 'string') return undefined;
  onChosen();
  return readFolder(chosen, {
    list: (path) => readDir(path),
    size: async (path) => (await stat(path)).size,
    read: (path) => readFile(path),
  });
}
