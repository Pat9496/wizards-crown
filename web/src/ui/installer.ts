import { unpackImages } from '../data/bundle.ts';
import { classify, versions, type FileEntry, type GameImages } from '../data/images.ts';
import { expandZips } from '../data/zip.ts';

export const MAX_FILE = 64 * 1024 * 1024;

export async function readFiles(files: File[]): Promise<FileEntry[]> {
  const entries: FileEntry[] = [];
  for (const file of files) {
    if (file.size > MAX_FILE) continue;
    const path = file.webkitRelativePath || file.name;
    entries.push({ path, data: new Uint8Array(await file.arrayBuffer()) });
  }
  return entries;
}

export function imagesFrom(entries: FileEntry[]): GameImages | undefined {
  const images = classify(expandZips(entries));
  return versions(images).length > 0 ? images : undefined;
}

export async function developmentCopy(): Promise<GameImages | undefined> {
  const index = await fetch('/devdata/index.json');
  if (!index.ok) return undefined;
  const paths = (await index.json()) as string[];
  const entries: FileEntry[] = [];
  for (const path of paths) {
    const response = await fetch(`/devdata/${path.split('/').map(encodeURIComponent).join('/')}`);
    if (response.ok) entries.push({ path, data: new Uint8Array(await response.arrayBuffer()) });
  }
  return imagesFrom(entries);
}

export async function bundledCopy(): Promise<GameImages | undefined> {
  try {
    const response = await fetch(`${import.meta.env.BASE_URL}bundle.bin`);
    if (!response.ok) return undefined;
    return unpackImages(new Uint8Array(await response.arrayBuffer()));
  } catch {
    return undefined;
  }
}
