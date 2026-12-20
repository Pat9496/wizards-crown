import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';
import { dungeonTileSets, outdoorTileSets } from '../src/data/tilesets.ts';
import { MAP_PIXELS, renderMap } from '../src/ui/render.ts';
import { png } from './png.ts';
import { loadGameData } from '../src/data/load.ts';
import { DUNGEON_COUNT, GRID_SIZE, MAP_COUNT } from '../src/game/model.ts';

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

const which = process.argv[2] ?? '';
const dungeon = /^[A-La-l]$/.test(which);
const index = dungeon ? which.toUpperCase().charCodeAt(0) - 65 : Number(which);
const out = process.argv[3] ?? `map-${which}.png`;
const wanted = process.argv[4];
if (!Number.isInteger(index) || index < 0 || index >= (dungeon ? DUNGEON_COUNT : MAP_COUNT)) {
  console.error(`Usage: npm run map -- <0-${MAP_COUNT - 1}|A-L> [output.png] [atari-st|c64|dos]`);
  process.exit(1);
}
const images = findImages();
const data = loadGameData(images);
const looks = dungeon ? dungeonTileSets(images) : outdoorTileSets(images);
const tiles = looks.find((l) => l.version === wanted) ?? looks[0];
const map = dungeon ? data.dungeons[index].map : data.maps[index];
if (tiles) {
  const rgba = renderMap(map, tiles);
  const rgb = new Uint8Array(MAP_PIXELS * MAP_PIXELS * 3);
  for (let i = 0; i < MAP_PIXELS * MAP_PIXELS; i++) rgb.set(rgba.subarray(i * 4, i * 4 + 3), i * 3);
  writeFileSync(out, png(MAP_PIXELS, MAP_PIXELS, rgb));
  console.log(`Wrote ${out}: ${dungeon ? 'dungeon ' + which.toUpperCase() : 'map ' + index} with ${tiles.label} tiles`);
} else {
  const size = GRID_SIZE * CELL;
  const rgb = new Uint8Array(size * size * 3);
  for (let y = 0; y < size; y++)
    for (let x = 0; x < size; x++) {
      const at = Math.floor(y / CELL) * GRID_SIZE + Math.floor(x / CELL);
      const edge = x % CELL === 0 || y % CELL === 0;
      const c = map.marked[at] ? [255, 255, 255] : colour(map.tiles[at]);
      rgb.set(edge ? c.map((v) => v * 0.8) : c, (y * size + x) * 3);
    }
  writeFileSync(out, png(size, size, rgb));
  console.log(`Wrote ${out}: map ${index} as coloured squares`);
}
