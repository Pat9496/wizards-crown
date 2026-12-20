import { writeFileSync } from 'node:fs';
import { AtariStDisk } from '../src/data/atariSt.ts';
import { findImages } from '../src/data/files.ts';
import { atariTileSet, dosTileSet, TILE_SIZE, TILES_PER_SET, type TileSet } from '../src/data/shapes.ts';
import { png } from './png.ts';

const ST_SETS = ['OUT', 'DUN', 'ALT', 'CHAR'];
const DOS_SETS = ['town', 'char', 'alt', 'add', 'bat'];
const SCALE = 3;
const COLUMNS = 8;

const [version, set, out = `tiles-${process.argv[2]}-${process.argv[3]}.png`] = process.argv.slice(2);
const images = findImages();
let tiles: TileSet | undefined;
if (version === 'atari-st' && set && ST_SETS.includes(set.toUpperCase()) && images.data)
  tiles = atariTileSet(new AtariStDisk(images.data).read(`WIZARD.DAT/${set.toUpperCase()}.SHP`));
else if (version === 'dos' && set && DOS_SETS.includes(set.toLowerCase()) && images.dos)
  tiles = dosTileSet(images.dos.read(`${set.toLowerCase()}shp.ds3`));
if (!tiles) {
  console.error(
    `Usage: npm run tiles -- atari-st <${ST_SETS.join('|')}> [out.png]\n       npm run tiles -- dos <${DOS_SETS.join('|')}> [out.png]`,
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
