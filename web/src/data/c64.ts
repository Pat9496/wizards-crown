import { D64Disk } from './d64.ts';
import { EasyFlashCartridge } from './easyflash.ts';
import { cartridgeFiles, type CartridgeFile } from './easyflashFiles.ts';
import type { GameImages } from './images.ts';

export class C64Files {
  private readonly disks: D64Disk[];
  private readonly cartridge: CartridgeFile[];

  constructor(disks: D64Disk[], cartridge: CartridgeFile[]) {
    this.disks = disks;
    this.cartridge = cartridge;
  }

  exists(name: string): boolean {
    return this.disks.some((d) => d.canRead(name)) || this.cartridge.some((f) => f.name === name);
  }

  read(name: string): Uint8Array {
    const disk = this.disks.find((d) => d.canRead(name));
    if (disk) return disk.read(name);
    const file = this.readFromCartridge(name);
    if (!file) throw new Error(`${name} not found on the C64 disks or the cartridge`);
    return file;
  }

  find(name: string): Uint8Array | undefined {
    return this.exists(name) ? this.read(name) : undefined;
  }

  readFromCartridge(name: string): Uint8Array | undefined {
    const file = this.cartridge.find((f) => f.name === name);
    if (!file) return undefined;
    const out = new Uint8Array(file.data.length + 2);
    out[0] = file.loadAddress & 0xff;
    out[1] = file.loadAddress >> 8;
    out.set(file.data, 2);
    return out;
  }
}

export function c64Files(images: GameImages): C64Files | undefined {
  if (images.c64Disks.length === 0 && !images.cartridge) return undefined;
  return new C64Files(
    images.c64Disks.map((image) => new D64Disk(image)),
    images.cartridge ? cartridgeFiles(new EasyFlashCartridge(images.cartridge)) : [],
  );
}
