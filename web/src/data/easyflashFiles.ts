import type { EasyFlashCartridge } from './easyflash.ts';

const BANK_SIZE = 0x4000;
const WINDOW_LOW = 0x8000;
const WINDOW_HIGH = 0xa000;
const FIRST_BANK = 1;
const TABLE_AT = 0x8362 - WINDOW_LOW;
const ENTRY = 24;
const NAME = 16;

export interface CartridgeFile {
  name: string;
  loadAddress: number;
  data: Uint8Array;
}

function area(cartridge: EasyFlashCartridge): Uint8Array {
  const banks = cartridge.banks().filter((b) => b >= FIRST_BANK);
  const last = Math.max(...banks);
  const out = new Uint8Array((last - FIRST_BANK + 1) * BANK_SIZE);
  for (let bank = FIRST_BANK; bank <= last; bank++) {
    const low = cartridge.rom(bank, WINDOW_LOW);
    const high = cartridge.rom(bank, WINDOW_HIGH);
    if (!low || !high) throw new Error(`Cartridge bank ${bank} lacks a ROM window`);
    out.set(low, (bank - FIRST_BANK) * BANK_SIZE);
    out.set(high, (bank - FIRST_BANK) * BANK_SIZE + (WINDOW_HIGH - WINDOW_LOW));
  }
  return out;
}

export function cartridgeFiles(cartridge: EasyFlashCartridge): CartridgeFile[] {
  const memory = area(cartridge);
  const view = new DataView(memory.buffer, memory.byteOffset, memory.byteLength);
  const files: CartridgeFile[] = [];
  let expected: number | undefined;
  let at = TABLE_AT;
  while (at + ENTRY <= memory.length && memory[at] !== 0) {
    let end = at;
    while (end < at + NAME && memory[end] !== 0) end++;
    const name = String.fromCharCode(...memory.subarray(at, end));
    const bank = view.getUint16(at + NAME, true);
    const address = view.getUint16(at + NAME + 2, true);
    const loadAddress = view.getUint16(at + NAME + 4, true);
    const length = view.getUint16(at + NAME + 6, true);
    const start = bank * BANK_SIZE + address - WINDOW_LOW;
    if (address < WINDOW_LOW || address >= WINDOW_LOW + BANK_SIZE || length === 0 || start + length > memory.length)
      throw new Error(`Damaged cartridge directory entry ${files.length}`);
    if (expected !== undefined && start !== expected) throw new Error(`Cartridge file ${name} does not follow the one before it`);
    files.push({ name, loadAddress, data: memory.slice(start, start + length) });
    expected = start + length;
    at += ENTRY;
  }
  if (files.length === 0 || files[0].name !== 'BOOT') throw new Error("This is not the Wizard's Crown cartridge directory");
  return files;
}
