import { DosFiles } from '../data/dosFiles.ts';
import { emptyImages, type GameImages } from '../data/images.ts';

const DATABASE = 'wizards-crown';
const STORE = 'game';
const KEY = 'images';

interface Stored {
  dos?: [string, Uint8Array][];
  program?: Uint8Array;
  data?: Uint8Array;
  c64Disks: Uint8Array[];
  cartridge?: Uint8Array;
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DATABASE, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('The browser storage could not be opened'));
  });
}

async function run<T>(mode: IDBTransactionMode, action: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((resolve, reject) => {
      const request = action(db.transaction(STORE, mode).objectStore(STORE));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error ?? new Error('The browser storage failed'));
    });
  } finally {
    db.close();
  }
}

export async function saveImages(images: GameImages): Promise<void> {
  const stored: Stored = { c64Disks: images.c64Disks };
  if (images.dos) stored.dos = images.dos.names().map((n): [string, Uint8Array] => [n, images.dos!.read(n)]);
  if (images.program) stored.program = images.program;
  if (images.data) stored.data = images.data;
  if (images.cartridge) stored.cartridge = images.cartridge;
  await run('readwrite', (store) => store.put(stored, KEY));
}

export async function loadImages(): Promise<GameImages | undefined> {
  const stored = await run<Stored | undefined>('readonly', (store) => store.get(KEY) as IDBRequest<Stored | undefined>);
  if (!stored) return undefined;
  const images = emptyImages();
  if (stored.dos) images.dos = new DosFiles(stored.dos);
  images.program = stored.program;
  images.data = stored.data;
  images.c64Disks = stored.c64Disks;
  images.cartridge = stored.cartridge;
  return images;
}

export async function clearImages(): Promise<void> {
  await run('readwrite', (store) => store.delete(KEY));
}
