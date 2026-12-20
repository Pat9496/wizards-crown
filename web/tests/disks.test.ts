import { describe, expect, it } from 'vitest';
import { atariTileSet, dosTileSet } from '../src/data/shapes.ts';
import { c64Disks, cartridge, dataDisk, dosFiles, gameImages, programDisk } from './helpers.ts';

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

describe("Wizard's Crown, DOS files", () => {
  const files = dosFiles();
  it('holds the program, the maps and the encounter tables', () => {
    expect(files.read('wc.exe').length).toBe(185894);
    expect(files.read('wiz.exe').length).toBe(6772);
    for (const n of [0, 1, 2, 3, 4, 5, 6]) {
      expect(files.read(`map${n}`).length).toBe(901);
      expect(files.read(`enc${n}`).length).toBe(901);
    }
  });
});

describe("Wizard's Crown, C64 disks", () => {
  const disks = c64Disks();
  it('start with the two game disks', () => {
    expect(disks.slice(0, 2).map((d) => d.name)).toEqual(['DISK1', 'DISK2']);
    expect(disks.slice(0, 2).map((d) => d.entries.length)).toEqual([27, 41]);
  });
  it('read every file to a whole number of blocks', () => {
    for (const disk of disks)
      for (const entry of disk.entries) {
        if (!disk.canRead(entry.name)) continue;
        const size = disk.read(entry.name).length;
        expect(size).toBeGreaterThan((entry.blocks - 1) * 254);
        expect(size).toBeLessThanOrEqual(entry.blocks * 254);
      }
  });
  it('hold maps of 900 bytes behind a 2-byte load address', () => {
    expect(disks[0].read('MAP0').length).toBe(902);
  });
});

describe("Wizard's Crown, tile sets", () => {
  it('decode in every version, within their palettes', () => {
    const images = gameImages();
    if (images.data) {
      const st = dataDisk();
      for (const name of ['OUT', 'DUN', 'ALT', 'CHAR']) {
        const set = atariTileSet(st.read(`WIZARD.DAT/${name}.SHP`));
        expect(set.palette[0]).toEqual([0, 0, 0]);
        for (const tile of set.tiles) expect(Math.max(...tile)).toBeLessThan(set.palette.length);
      }
    }
    if (images.dos)
      for (const name of ['town', 'char', 'alt', 'add', 'bat']) expect(dosTileSet(images.dos.read(`${name}shp.ds3`)).tiles.length).toBe(64);
  });
});
