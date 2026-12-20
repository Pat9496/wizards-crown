const HEADER_MAGIC = 'C64 CARTRIDGE   ';
const CHIP_MAGIC = 'CHIP';
const HARDWARE_EASYFLASH = 32;

export interface Chip {
  type: number;
  bank: number;
  address: number;
  data: Uint8Array;
}

export class EasyFlashCartridge {
  readonly name: string;
  readonly chips: Chip[];

  constructor(image: Uint8Array) {
    const view = new DataView(image.buffer, image.byteOffset, image.byteLength);
    if (image.length < 0x40 || text(image, 0, 16) !== HEADER_MAGIC) throw new Error('Not a C64 cartridge image');
    if (view.getUint16(0x16, false) !== HARDWARE_EASYFLASH) throw new Error('Not an EasyFlash cartridge');
    const headerLength = view.getUint32(0x10, false);
    if (headerLength < 0x40 || headerLength > image.length) throw new Error('Damaged cartridge header');
    this.name = text(image, 0x20, 32).replace(/\0.*$/s, '');
    this.chips = [];
    for (let at = headerLength; at < image.length; ) {
      if (at + 16 > image.length || text(image, at, 4) !== CHIP_MAGIC) throw new Error(`Damaged CHIP packet at ${at}`);
      const packet = view.getUint32(at + 4, false);
      const size = view.getUint16(at + 14, false);
      if (packet < 16 + size || at + packet > image.length) throw new Error(`Damaged CHIP packet at ${at}`);
      this.chips.push({
        type: view.getUint16(at + 8, false),
        bank: view.getUint16(at + 10, false),
        address: view.getUint16(at + 12, false),
        data: image.slice(at + 16, at + 16 + size),
      });
      at += packet;
    }
  }

  banks(): number[] {
    return [...new Set(this.chips.map((c) => c.bank))].sort((a, b) => a - b);
  }

  rom(bank: number, address: number): Uint8Array | undefined {
    return this.chips.find((c) => c.bank === bank && c.address === address)?.data;
  }
}

function text(raw: Uint8Array, at: number, length: number): string {
  let out = '';
  for (let i = 0; i < length; i++) out += String.fromCharCode(raw[at + i]);
  return out;
}
