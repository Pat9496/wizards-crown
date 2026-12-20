import { AtariStDisk } from '../src/data/atariSt.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';
import { findImages } from '../src/data/files.ts';

const images = findImages();

for (const [title, image] of [
  ['Program disk', images.program],
  ['Data disk', images.data],
] as const) {
  if (!image) {
    console.log(`${title}: not found`);
    continue;
  }
  const disk = new AtariStDisk(image);
  console.log(`${title} (${disk.label || 'no label'})`);
  for (const path of disk.walk()) console.log(`  ${path.padEnd(28)} ${disk.read(path).length}`);
}

if (images.cartridge) {
  const crt = new EasyFlashCartridge(images.cartridge);
  console.log(`Cartridge ${crt.name}: ${crt.chips.length} chips, ${crt.banks().length} banks`);
  for (const chip of crt.chips)
    console.log(`  bank ${String(chip.bank).padStart(2)} at $${chip.address.toString(16).toUpperCase()} ${chip.data.length} bytes`);
} else console.log('Cartridge: not found');
