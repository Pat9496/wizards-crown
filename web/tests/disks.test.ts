import { describe, expect, it } from 'vitest';
import { cartridge, dataDisk, programDisk } from './helpers.ts';

describe("Wizard's Crown, Atari ST program disk", () => {
  const disk = programDisk();
  it('holds the loader and the game program', () => {
    expect(disk.label).toBe('WGAME');
    expect(disk.exists('WIZARD.PRG')).toBe(true);
    expect(disk.read('WIZARD.DAT/WIZAR.PRG').length).toBe(227422);
    expect(disk.read('WIZARD.DAT/WIZPIC.DAT').length).toBe(32034);
    expect(disk.read('WIZARD.DAT/INNA.RSC').length).toBe(4568);
  });
});

describe("Wizard's Crown, Atari ST data disk", () => {
  const disk = dataDisk();
  it('holds the maps, shapes, text and monster tables', () => {
    const names = disk.list('WIZARD.DAT').map((e) => e.name);
    for (const name of ['MAP.0', 'OUT.SHP', 'DUN.SHP', 'CHAR.SHP', 'TEXTAND.STR', 'MONSTBLS.DAT', 'ITEMDATA.DAT', 'PARTY.DAT'])
      expect(names).toContain(name);
    expect(disk.read('WIZARD.DAT/MAP.0').length).toBe(1800);
    expect(disk.read('WIZARD.DAT/OUT.SHP').length).toBe(8228);
  });
  it('reads every file to its recorded size', () => {
    for (const entry of disk.list('WIZARD.DAT')) expect(disk.read(`WIZARD.DAT/${entry.name}`).length).toBe(entry.size);
  });
});

describe("Wizard's Crown, C64 EasyFlash cartridge", () => {
  const crt = cartridge();
  it('is an EasyFlash image of ROM chips', () => {
    expect(crt.name).toBe('EasyFlash');
    expect(crt.chips.length).toBe(59);
    expect(crt.banks().length).toBeGreaterThan(0);
  });
});
