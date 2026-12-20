import { writeFileSync } from 'node:fs';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { findImages } from '../src/data/files.ts';
import { c64Files } from '../src/data/c64.ts';
import { atariTileSet, c64TileSet, dosTileSet, TILE_SIZE, TILES_PER_SET, type TileSet } from '../src/data/shapes.ts';
import { png } from './png.ts';

const ST_SETS = ['OUT', 'DUN', 'ALT', 'CHAR'];
const DOS_SETS = ['town', 'char', 'alt', 'add', 'bat'];
const C64_SETS = ['town', 'char', 'alt', 'battle'];
const C64_GLYPHS: Record<string, [string, string]> = {
  town: ['TOWN.SET', 'TOWN.SHAPE'],
  char: ['CHAR.SET', 'CHAR.SHAPE'],
  alt: ['CHAR.SET', 'ALT.SHAPE'],
  battle: ['CHAR.SET', 'BATTLE.SHAPE'],
};
const SCALE = 3;
const COLUMNS = 8;

const [version, set, out = `tiles-${process.argv[2]}-${process.argv[3]}.png`] = process.argv.slice(2);
const images = findImages();
let tiles: TileSet | undefined;
if (version === 'atari-st' && set && ST_SETS.includes(set.toUpperCase()) && images.data)
  tiles = atariTileSet(new AtariStDisk(images.data).read(`WIZARD.DAT/${set.toUpperCase()}.SHP`));
else if (version === 'dos' && set && DOS_SETS.includes(set.toLowerCase()) && images.dos)
  tiles = dosTileSet(images.dos.read(`${set.toLowerCase()}shp.ds3`));
else if (version === 'c64' && set && C64_SETS.includes(set.toLowerCase())) {
  const files = c64Files(images);
  const [glyphName, shapeName] = C64_GLYPHS[set.toLowerCase()];
  const glyphs = files?.readFromCartridge(glyphName);
  const shapes = files?.readFromCartridge(shapeName);
  if (glyphs && shapes) tiles = c64TileSet(glyphs, shapes);
}
if (!tiles) {
  console.error(
    `Usage: npm run tiles -- atari-st <${ST_SETS.join('|')}> [out.png]\n       npm run tiles -- dos <${DOS_SETS.join('|')}> [out.png]\n       npm run tiles -- c64 <${C64_SETS.join('|')}> [out.png] (needs the cartridge)`,
  );
  process.exit(1);
}
const rows = TILES_PER_SET / COLUMNS;
const width = COLUMNS * TILE_SIZE * SCALE;
const height = rows * TILE_SIZE * SCALE;
const rgb = new Uint8Array(width * height * 3);
for (let y = 0; y < height; y++)
  for (let x = 0; x < width; x++) {
    const tx = Math.floor(x / SCALE);
    const ty = Math.floor(y / SCALE);
    const n = Math.floor(ty / TILE_SIZE) * COLUMNS + Math.floor(tx / TILE_SIZE);
    rgb.set(tiles.palette[tiles.tiles[n][(ty % TILE_SIZE) * TILE_SIZE + (tx % TILE_SIZE)]], (y * width + x) * 3);
  }
writeFileSync(out, png(width, height, rgb));
console.log(`Wrote ${out}: ${TILES_PER_SET} tiles of ${set} from ${version}`);
