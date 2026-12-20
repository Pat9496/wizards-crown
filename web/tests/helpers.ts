import { findImages, type GameImages } from '../src/data/files.ts';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';

export function gameImages(): GameImages {
  return findImages();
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

export function cartridge(): EasyFlashCartridge {
  const image = gameImages().cartridge;
  if (!image) throw new Error("The EasyFlash cartridge image of Wizard's Crown is missing");
  return new EasyFlashCartridge(image);
}
