import { describe, expect, it } from 'vitest';
import { c64Files } from '../src/data/c64.ts';
import { EasyFlashCartridge } from '../src/data/easyflash.ts';
import { cartridgeFiles } from '../src/data/easyflashFiles.ts';
import { atariItems, c64Items, ITEM_COUNT } from '../src/data/items.ts';
import { atariTileSet, c64TileSet, TILES_PER_SET } from '../src/data/shapes.ts';
import { atariOutdoorShapes, c64OutdoorShapes, TERRAIN_USED } from '../src/data/terrain.ts';
import { loadGameData } from '../src/data/load.ts';
import { dataDisk, gameImages } from './helpers.ts';

describe('C64 glyph tiles', () => {
  it('draw a tile of four 8 by 8 glyphs, each in its own colour', () => {
    const glyphs = new Uint8Array(2 + 512 * 8);
    glyphs.set([0x80], 2 + 1 * 8);
    glyphs.set([0xc0], 2 + 2 * 8);
    const shapes = new Uint8Array(2 + TILES_PER_SET * 8);
    shapes.set([1, 2, 0, 0, 5, 9, 0, 0], 2);
    const tile = c64TileSet(glyphs, shapes).tiles[0];
    expect(tile[0]).toBe(5);
    expect(tile[1]).toBe(0);
    expect(tile[8]).toBe(1);
    expect(tile[9]).toBe(1);
    expect(tile[10]).toBe(0);
  });
  it('refuse files of the wrong size', () => {
    expect(() => c64TileSet(new Uint8Array(10), new Uint8Array(10))).toThrow();
  });
});

describe('C64 item table', () => {
  it('reads screen-code names', () => {
    const raw = new Uint8Array(2 + ITEM_COUNT * 25);
    raw.set([11, 5, 25], 2);
    raw.set([1, 1, 0, 17, 0], 2 + 20);
    expect(c64Items(raw)[0]).toEqual({ name: 'KEY', hands: 1, value: 1, category: 17, power: 0 });
    expect(() => c64Items(new Uint8Array(10))).toThrow();
  });
});

describe("Wizard's Crown, C64 cartridge files", () => {
  const image = gameImages().cartridge;
  const files = image ? cartridgeFiles(new EasyFlashCartridge(image)) : [];
  it("lists the game's files from BOOT to $", () => {
    expect(files.length).toBe(158);
    expect(files[0].name).toBe('BOOT');
    expect(files[files.length - 1].name).toBe('$');
  });
  it('holds the item table, the terrain table and the town tiles', () => {
    const c64 = c64Files(gameImages())!;
    for (const name of ['ITEMDATA', 'CROWN.INIT', 'TOWN.SET', 'TOWN.SHAPE']) expect(c64.exists(name)).toBe(true);
    expect(c64.read('ITEMDATA').length).toBe(2 + ITEM_COUNT * 25);
  });
  it('reads items and outdoor terrain as the Atari ST has them', () => {
    const images = gameImages();
    if (!images.data) return;
    const c64 = c64Files(images)!;
    const st = dataDisk();
    expect(c64Items(c64.read('ITEMDATA'))).toEqual(atariItems(st.read('WIZARD.DAT/ITEMDATA.DAT')));
    expect([...c64OutdoorShapes(c64).subarray(0, TERRAIN_USED)]).toEqual([...atariOutdoorShapes(st).subarray(0, TERRAIN_USED)]);
  });
  it('draws 64 tiles within the C64 palette', () => {
    const c64 = c64Files(gameImages())!;
    const set = c64TileSet(c64.read('TOWN.SET'), c64.read('TOWN.SHAPE'));
    expect(set.tiles.length).toBe(atariTileSet(dataDisk().read('WIZARD.DAT/OUT.SHP')).tiles.length);
    for (const tile of set.tiles) expect(Math.max(...tile)).toBeLessThan(16);
  });
});

describe('loaded data with the C64 as a version', () => {
  const data = loadGameData(gameImages());
  it('has one C64 version and its items', () => {
    expect(data.versions.filter((v) => v === 'c64').length).toBe(1);
    expect(data.items[0].variants.c64).toBeDefined();
  });
});
