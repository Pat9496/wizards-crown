import { CGA_PALETTE, TILE_SIZE, type TileSet } from '../data/shapes.ts';
import type { GameImages } from '../data/images.ts';
import { alternateTileSets, characterTileSets, dungeonTileSets } from '../data/tilesets.ts';
import { SCREEN_HEIGHT, SCREEN_WIDTH } from '../game/tacticalBattle.ts';

export interface LookSets {
  bat: TileSet;
  char: TileSet;
  alt: TileSet;
}

export interface BattleLook {
  label: string;
  sets: LookSets | undefined;
}

export const BOARD_COLUMNS = SCREEN_WIDTH / TILE_SIZE;
export const BOARD_ROWS = 9;

type Kind = keyof LookSets;
const KINDS: readonly Kind[] = ['bat', 'char', 'alt'];

function key(pixels: Uint8Array | number[]): string {
  return String.fromCharCode(...pixels);
}

export function tileIndex(original: LookSets): Map<string, { kind: Kind; index: number }> {
  const found = new Map<string, { kind: Kind; index: number }>();
  for (const kind of KINDS)
    original[kind].tiles.forEach((tile, index) => {
      const at = key(tile);
      if (!found.has(at)) found.set(at, { kind, index });
    });
  return found;
}

const mappings = new WeakMap<LookSets, Map<LookSets, readonly number[]>>();

function colourMap(original: LookSets, sets: LookSets): readonly number[] {
  let byOriginal = mappings.get(sets);
  if (!byOriginal) mappings.set(sets, (byOriginal = new Map<LookSets, readonly number[]>()));
  const cached = byOriginal.get(original);
  if (cached) return cached;
  const counts = Array.from({ length: 4 }, () => new Map<number, number>());
  for (const kind of KINDS)
    original[kind].tiles.forEach((tile, index) => {
      const other = sets[kind].tiles[index];
      if (!other) return;
      tile.forEach((value, at) => {
        if (value < 4) counts[value].set(other[at], (counts[value].get(other[at]) ?? 0) + 1);
      });
    });
  const map = counts.map((seen, value) => {
    let best = value;
    let most = 0;
    for (const [candidate, count] of seen)
      if (count > most) {
        best = candidate;
        most = count;
      }
    return best;
  });
  byOriginal.set(original, map);
  return map;
}

export function renderBattle(pixels: Uint8Array, original: LookSets, look: BattleLook): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(SCREEN_WIDTH * SCREEN_HEIGHT * 4);
  const put = (x: number, y: number, [r, g, b]: readonly number[]) => {
    const at = (y * SCREEN_WIDTH + x) * 4;
    rgba[at] = r;
    rgba[at + 1] = g;
    rgba[at + 2] = b;
    rgba[at + 3] = 255;
  };
  const known = look.sets ? tileIndex(original) : undefined;
  const recolour = look.sets ? colourMap(original, look.sets) : undefined;
  const cell = new Uint8Array(TILE_SIZE * TILE_SIZE);
  for (let cy = 0; cy < SCREEN_HEIGHT / TILE_SIZE; cy++)
    for (let cx = 0; cx < BOARD_COLUMNS; cx++) {
      let replaced: { tile: Uint8Array; palette: readonly (readonly number[])[] } | undefined;
      if (known && look.sets && cy < BOARD_ROWS) {
        for (let y = 0; y < TILE_SIZE; y++)
          for (let x = 0; x < TILE_SIZE; x++) cell[y * TILE_SIZE + x] = pixels[(cy * TILE_SIZE + y) * SCREEN_WIDTH + cx * TILE_SIZE + x];
        const hit = known.get(key(cell));
        const tile = hit ? look.sets[hit.kind].tiles[hit.index] : undefined;
        if (tile) replaced = { tile, palette: look.sets[hit!.kind].palette };
      }
      for (let y = 0; y < TILE_SIZE; y++)
        for (let x = 0; x < TILE_SIZE; x++) {
          const px = cx * TILE_SIZE + x;
          const py = cy * TILE_SIZE + y;
          if (py >= SCREEN_HEIGHT) continue;
          if (replaced) put(px, py, replaced.palette[replaced.tile[y * TILE_SIZE + x]]);
          else if (recolour && look.sets && cy < BOARD_ROWS) put(px, py, look.sets.bat.palette[recolour[pixels[py * SCREEN_WIDTH + px]]]);
          else put(px, py, CGA_PALETTE[pixels[py * SCREEN_WIDTH + px]]);
        }
    }
  return rgba;
}

export interface BattleLooks {
  original: LookSets | undefined;
  looks: BattleLook[];
}

const ORDER: readonly string[] = ['Atari ST (enhanced)', 'Commodore 64 (enhanced)', 'DOS (enhanced)', 'Atari ST', 'Commodore 64', 'DOS'];

export function battleLooks(images: GameImages): BattleLooks {
  const bat = dungeonTileSets(images);
  const char = characterTileSets(images);
  const alt = alternateTileSets(images);
  const find = (list: { label: string; set: TileSet }[], label: string): TileSet | undefined =>
    list.find((entry) => entry.label === label)?.set;
  const sets = (label: string): LookSets | undefined => {
    const [a, b, c] = [find(bat, label), find(char, label), find(alt, label)];
    return a && b && c ? { bat: a, char: b, alt: c } : undefined;
  };
  const looks: BattleLook[] = [];
  for (const label of ORDER) {
    if (label === 'DOS') {
      if (sets('DOS')) looks.push({ label: 'DOS (original picture)', sets: undefined });
      continue;
    }
    const found = sets(label);
    if (found) looks.push({ label, sets: found });
  }
  return { original: sets('DOS'), looks };
}
