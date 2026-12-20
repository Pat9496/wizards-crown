import { AtariStDisk } from '../src/data/atariSt.ts';
import { D64Disk } from '../src/data/d64.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';
import { cartridgeFiles } from '../src/data/easyflashFiles.ts';
import { findImages, versions } from '../src/data/files.ts';

const images = findImages();
console.log(`Versions found: ${versions(images).join(', ') || 'none'}`);

if (images.dos) {
  console.log('DOS files');
  for (const name of images.dos.names()) console.log(`  ${name.padEnd(28)} ${images.dos.read(name).length}`);
}

for (const [title, image] of [
  ['Atari ST program disk', images.program],
  ['Atari ST data disk', images.data],
] as const) {
  if (!image) continue;
  const disk = new AtariStDisk(image);
  console.log(`${title} (${disk.label || 'no label'})`);
  for (const path of disk.walk()) console.log(`  ${path.padEnd(28)} ${disk.read(path).length}`);
}

for (const image of images.c64Disks) {
  const disk = new D64Disk(image);
  console.log(`C64 disk ${disk.name}`);
  for (const entry of disk.entries)
    console.log(`  ${entry.name.padEnd(18)} ${entry.type} ${String(disk.read(entry.name).length).padStart(6)}`);
}

if (images.cartridge) {
  const crt = new EasyFlashCartridge(images.cartridge);
  console.log(`C64 cartridge files`);
  for (const file of cartridgeFiles(crt))
    console.log(`  ${file.name.padEnd(18)} ${String(file.data.length).padStart(6)} at $${file.loadAddress.toString(16).toUpperCase()}`);
  console.log(`C64 cartridge ${crt.name}: ${crt.chips.length} chips, ${crt.banks().length} banks`);
  for (const chip of crt.chips)
    console.log(`  bank ${String(chip.bank).padStart(2)} at $${chip.address.toString(16).toUpperCase()} ${chip.data.length} bytes`);
}
