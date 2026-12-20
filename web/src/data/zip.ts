import { unzipSync } from 'fflate';
import type { FileEntry } from './images.ts';

const MAX_FILE = 64 * 1024 * 1024;
const MAX_TOTAL = 256 * 1024 * 1024;

export function expandZips(entries: FileEntry[]): FileEntry[] {
  const out: FileEntry[] = [];
  let total = 0;
  for (const entry of entries) {
    if (!entry.path.toLowerCase().endsWith('.zip')) {
      out.push(entry);
      continue;
    }
    let files: Record<string, Uint8Array>;
    try {
      files = unzipSync(entry.data, { filter: (file) => !file.name.endsWith('/') && file.originalSize <= MAX_FILE });
    } catch {
      continue;
    }
    for (const [name, data] of Object.entries(files)) {
      total += data.length;
      if (total > MAX_TOTAL) throw new Error('The zip files hold too much data');
      out.push({ path: `${entry.path}/${name}`, data });
    }
  }
  return out;
}
