import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { c64Files } from '../src/data/c64.ts';
import { atariTileSet, c64TileSet, dosTileSet, TILE_SIZE, type TileSet } from '../src/data/shapes.ts';
import { atariOutdoorShapes, c64OutdoorShapes, dosOutdoorShapes } from '../src/data/terrain.ts';
import { png } from './png.ts';
import { loadGameData } from '../src/data/load.ts';
import { GRID_SIZE, MAP_COUNT } from '../src/game/model.ts';

const CELL = 16;

function colour(tile: number): [number, number, number] {
  const hue = ((tile * 137) % 360) / 60;
  const level = 90 + ((tile * 53) % 130);
  const x = 1 - Math.abs((hue % 2) - 1);
  const [r, g, b] = [
    [1, x, 0],
    [x, 1, 0],
    [0, 1, x],
    [0, x, 1],
    [x, 0, 1],
    [1, 0, x],
  ][Math.floor(hue) % 6];
  return [Math.round(r * level), Math.round(g * level), Math.round(b * level)];
}

const index = Number(process.argv[2]);
const out = process.argv[3] ?? `map-${process.argv[2]}.png`;
if (!Number.isInteger(index) || index < 0 || index >= MAP_COUNT) {
  console.error(`Usage: npm run map -- <0-${MAP_COUNT - 1}> [output.png]`);
  process.exit(1);
}
const images = findImages();
const data = loadGameData(images);
const map = data.maps[index];
let tiles: { set: TileSet; shapes: Uint8Array; version: string } | undefined;
if (images.data) {
  const disk = new AtariStDisk(images.data);
  tiles = { set: atariTileSet(disk.read('WIZARD.DAT/OUT.SHP')), shapes: atariOutdoorShapes(disk), version: 'atari-st' };
} else if (images.dos) {
  tiles = { set: dosTileSet(images.dos.read('townshp.ds3')), shapes: dosOutdoorShapes(images.dos), version: 'dos' };
} else {
  const files = c64Files(images);
  const glyphs = files?.readFromCartridge('TOWN.SET');
  const shapes = files?.readFromCartridge('TOWN.SHAPE');
  if (files && glyphs && shapes && files.readFromCartridge('CROWN.INIT'))
    tiles = { set: c64TileSet(glyphs, shapes), shapes: c64OutdoorShapes(files), version: 'c64' };
}
const cell = tiles ? TILE_SIZE : CELL;
const size = GRID_SIZE * cell;
const rgb = new Uint8Array(size * size * 3);
for (let y = 0; y < size; y++)
  for (let x = 0; x < size; x++) {
    const at = Math.floor(y / cell) * GRID_SIZE + Math.floor(x / cell);
    if (tiles) {
      const shape = tiles.set.tiles[tiles.shapes[map.tiles[at]]];
      rgb.set(tiles.set.palette[shape[(y % cell) * TILE_SIZE + (x % cell)]], (y * size + x) * 3);
      continue;
    }
    const edge = x % cell === 0 || y % cell === 0;
    const c = map.marked[at] ? [255, 255, 255] : colour(map.tiles[at]);
    rgb.set(edge ? c.map((v) => v * 0.8) : c, (y * size + x) * 3);
  }
writeFileSync(out, png(size, size, rgb));
console.log(`Wrote ${out}: map ${index}, ${tiles ? `with ${tiles.version} tiles` : 'as coloured squares'}`);
