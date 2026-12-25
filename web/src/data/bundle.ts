import { DosFiles } from './dosFiles.ts';
import { emptyImages, versions, type GameImages, type Version } from './images.ts';

interface Header {
  dos?: [string, number][];
  program?: number;
  data?: number;
  c64Disks: number[];
  cartridge?: number;
}

const LENGTH_BYTES = 4;

export function packImages(images: GameImages): Uint8Array {
  const blobs: Uint8Array[] = [];
  const add = (blob: Uint8Array): number => {
    blobs.push(blob);
    return blob.length;
  };
  const header: Header = { c64Disks: [] };
  if (images.dos) header.dos = images.dos.names().map((name): [string, number] => [name, add(images.dos!.read(name))]);
  if (images.program) header.program = add(images.program);
  if (images.data) header.data = add(images.data);
  header.c64Disks = images.c64Disks.map(add);
  if (images.cartridge) header.cartridge = add(images.cartridge);
  const json = new TextEncoder().encode(JSON.stringify(header));
  const out = new Uint8Array(LENGTH_BYTES + json.length + blobs.reduce((sum, blob) => sum + blob.length, 0));
  new DataView(out.buffer).setUint32(0, json.length);
  out.set(json, LENGTH_BYTES);
  let at = LENGTH_BYTES + json.length;
  for (const blob of blobs) {
    out.set(blob, at);
    at += blob.length;
  }
  return out;
}

export function unpackImages(bytes: Uint8Array): GameImages {
  if (bytes.length < LENGTH_BYTES) throw new Error('The bundle is too short');
  const jsonLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
  if (LENGTH_BYTES + jsonLength > bytes.length) throw new Error('The bundle header is cut off');
  const header = JSON.parse(new TextDecoder().decode(bytes.subarray(LENGTH_BYTES, LENGTH_BYTES + jsonLength))) as Header;
  let at = LENGTH_BYTES + jsonLength;
  const take = (length: number): Uint8Array => {
    if (!Number.isInteger(length) || length < 0 || at + length > bytes.length) throw new Error('The bundle is damaged');
    const blob = bytes.slice(at, at + length);
    at += length;
    return blob;
  };
  const images = emptyImages();
  if (header.dos) images.dos = new DosFiles(header.dos.map(([name, length]): [string, Uint8Array] => [name, take(length)]));
  if (header.program !== undefined) images.program = take(header.program);
  if (header.data !== undefined) images.data = take(header.data);
  images.c64Disks = header.c64Disks.map(take);
  if (header.cartridge !== undefined) images.cartridge = take(header.cartridge);
  return images;
}

function mergedDos(own: DosFiles | undefined, bundled: DosFiles | undefined): DosFiles | undefined {
  if (!own || !bundled) return own ?? bundled;
  const names = new Set([...bundled.names(), ...own.names()]);
  return new DosFiles([...names].map((name): [string, Uint8Array] => [name, own.exists(name) ? own.read(name) : bundled.read(name)]));
}

export function completeImages(own: GameImages, bundled: GameImages | undefined): GameImages {
  if (!bundled) return own;
  const ownCartridgeOnly = own.c64Disks.length === 0 && own.cartridge !== undefined;
  return {
    dos: mergedDos(own.dos, bundled.dos),
    program: own.program ?? bundled.program,
    data: own.data ?? bundled.data,
    c64Disks: ownCartridgeOnly ? [] : [...own.c64Disks, ...bundled.c64Disks],
    cartridge: own.cartridge ?? bundled.cartridge,
  };
}

const STORE_FILES = /^goggame-/i;
const ALL_VERSIONS: readonly Version[] = ['dos', 'atari-st', 'c64'];

export function withoutStoreFiles(images: GameImages): GameImages {
  if (!images.dos) return images;
  const names = images.dos.names().filter((name) => !STORE_FILES.test(name));
  return { ...images, dos: new DosFiles(names.map((name): [string, Uint8Array] => [name, images.dos!.read(name)])) };
}

export function missingVersions(images: GameImages): Version[] {
  const present = versions(images);
  return ALL_VERSIONS.filter((version) => !present.includes(version));
}
