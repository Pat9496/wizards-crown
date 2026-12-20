import { findImages, type GameImages } from '../src/data/files.ts';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { D64Disk } from '../src/data/d64.ts';
import { DosFiles } from '../src/data/dosFiles.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';

export function gameImages(): GameImages {
  return findImages();
}

export function dosFiles(): DosFiles {
  const files = gameImages().dos;
  if (!files) throw new Error("The DOS files of Wizard's Crown are missing");
  return files;
}

export function programDisk(): AtariStDisk {
  const image = gameImages().program;
  if (!image) throw new Error("The Atari ST program disk image of Wizard's Crown is missing");
  return new AtariStDisk(image);
}

export function dataDisk(): AtariStDisk {
  const image = gameImages().data;
  if (!image) throw new Error("The Atari ST data disk image of Wizard's Crown is missing");
  return new AtariStDisk(image);
}

export function c64Disks(): D64Disk[] {
  const disks = gameImages().c64Disks.map((image) => new D64Disk(image));
  if (disks.length === 0) throw new Error("The C64 disk images of Wizard's Crown are missing");
  return disks;
}

export function cartridge(): EasyFlashCartridge {
  const image = gameImages().cartridge;
  if (!image) throw new Error("The EasyFlash cartridge image of Wizard's Crown is missing");
  return new EasyFlashCartridge(image);
}
