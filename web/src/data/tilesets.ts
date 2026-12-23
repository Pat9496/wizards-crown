import { AtariStDisk } from './atariSt.ts';
import { enhanceTileSet } from './enhance.ts';
import { c64Files } from './c64.ts';
import type { GameImages, Version } from './images.ts';
import { atariTileSet, c64TileSet, dosTileSet, type TileSet } from './shapes.ts';
import {
  atariDungeonShapes,
  atariOutdoorShapes,
  c64DungeonShapes,
  c64OutdoorShapes,
  dosDungeonShapes,
  dosOutdoorShapes,
} from './terrain.ts';

export interface MapTiles {
  version: Version;
  label: string;
  set: TileSet;
  shapes: Uint8Array;
}

function enhanced<T extends { label: string; set: TileSet }>(looks: T[]): T[] {
  return looks.flatMap((look) => [{ ...look, label: `${look.label} (enhanced)`, set: enhanceTileSet(look.set) }, look]);
}

export function outdoorTileSets(images: GameImages): MapTiles[] {
  const out: MapTiles[] = [];
  if (images.data) {
    const disk = new AtariStDisk(images.data);
    out.push({
      version: 'atari-st',
      label: 'Atari ST',
      set: atariTileSet(disk.read('WIZARD.DAT/OUT.SHP')),
      shapes: atariOutdoorShapes(disk),
    });
  }
  const c64 = c64Files(images);
  const glyphs = c64?.find('TOWN.SET');
  const shapes = c64?.find('TOWN.SHAPE');
  if (c64 && glyphs && shapes && c64.find('CROWN.INIT'))
    out.push({ version: 'c64', label: 'Commodore 64', set: c64TileSet(glyphs, shapes), shapes: c64OutdoorShapes(c64) });
  if (images.dos)
    out.push({ version: 'dos', label: 'DOS', set: dosTileSet(images.dos.read('townshp.ds3')), shapes: dosOutdoorShapes(images.dos) });
  return enhanced(out);
}

export function dungeonTileSets(images: GameImages): MapTiles[] {
  const out: MapTiles[] = [];
  if (images.data) {
    const disk = new AtariStDisk(images.data);
    out.push({
      version: 'atari-st',
      label: 'Atari ST',
      set: atariTileSet(disk.read('WIZARD.DAT/DUN.SHP')),
      shapes: atariDungeonShapes(disk),
    });
  }
  const c64 = c64Files(images);
  const glyphs = c64?.find('CHAR.SET');
  const shapes = c64?.find('BATTLE.SHAPE');
  if (c64 && glyphs && shapes && c64.find('MON.INIT'))
    out.push({ version: 'c64', label: 'Commodore 64', set: c64TileSet(glyphs, shapes, [1, 6]), shapes: c64DungeonShapes(c64) });
  if (images.dos)
    out.push({ version: 'dos', label: 'DOS', set: dosTileSet(images.dos.read('batshp.ds3')), shapes: dosDungeonShapes(images.dos) });
  return enhanced(out);
}

export interface FigureTiles {
  version: Version;
  label: string;
  set: TileSet;
}

function figureTileSets(images: GameImages, atari: string, dos: string, c64Shapes: string): FigureTiles[] {
  const out: FigureTiles[] = [];
  if (images.data)
    out.push({ version: 'atari-st', label: 'Atari ST', set: atariTileSet(new AtariStDisk(images.data).read(`WIZARD.DAT/${atari}`)) });
  const c64 = c64Files(images);
  const glyphs = c64?.find('CHAR.SET');
  const shapes = c64?.find(c64Shapes);
  if (glyphs && shapes) out.push({ version: 'c64', label: 'Commodore 64', set: c64TileSet(glyphs, shapes, [1, 6]) });
  if (images.dos) out.push({ version: 'dos', label: 'DOS', set: dosTileSet(images.dos.read(dos)) });
  return enhanced(out);
}

export function characterTileSets(images: GameImages): FigureTiles[] {
  return figureTileSets(images, 'CHAR.SHP', 'charshp.ds3', 'CHAR.SHAPE');
}

export function alternateTileSets(images: GameImages): FigureTiles[] {
  return figureTileSets(images, 'ALT.SHP', 'altshp.ds3', 'ALT.SHAPE');
}

export function plainTiles(): MapTiles {
  const count = 127;
  const palette: [number, number, number][] = [];
  const tiles: Uint8Array[] = [];
  for (let n = 0; n < count; n++) {
    const hue = ((n * 137) % 360) / 60;
    const level = 90 + ((n * 53) % 130);
    const x = 1 - Math.abs((hue % 2) - 1);
    const [r, g, b] = [
      [1, x, 0],
      [x, 1, 0],
      [0, 1, x],
      [0, x, 1],
      [x, 0, 1],
      [1, 0, x],
    ][Math.floor(hue) % 6];
    palette.push([Math.round(r * level), Math.round(g * level), Math.round(b * level)]);
    tiles.push(new Uint8Array(256).fill(n));
  }
  return { version: 'dos', label: 'Plain squares', set: { palette, tiles }, shapes: Uint8Array.from({ length: 128 }, (_, n) => n) };
}
