import { AtariStDisk } from './atariSt.ts';
import { D64Disk } from './d64.ts';
import { atariEncounters, atariMap, c64Encounters, c64Map, dosEncounters, dosMap } from './grids.ts';
import { versions, type GameImages, type Version } from './files.ts';
import { GRID_CELLS, MAP_COUNT, type Difference, type GameData, type MapData } from '../game/model.ts';

const ST_FOLDER = 'WIZARD.DAT';

type Candidates<T> = Partial<Record<Version, T>>;

function loadVersion<T>(candidates: Candidates<T>[], index: number, version: Version, read: () => T): void {
  candidates[index] = { ...candidates[index], [version]: read() };
}

function vote(values: Candidates<number>, order: Version[]): number {
  const counts = new Map<number, number>();
  for (const v of order) if (values[v] !== undefined) counts.set(values[v], (counts.get(values[v]) ?? 0) + 1);
  let best = -1;
  let bestCount = 0;
  for (const v of order) {
    const value = values[v];
    if (value !== undefined && counts.get(value)! > bestCount) {
      best = value;
      bestCount = counts.get(value)!;
    }
  }
  return best;
}

function merge(
  kind: 'map' | 'encounter',
  index: number,
  cells: Candidates<Uint8Array>,
  order: Version[],
  differences: Difference[],
): Uint8Array {
  const out = new Uint8Array(GRID_CELLS);
  for (let cell = 0; cell < GRID_CELLS; cell++) {
    const values: Candidates<number> = {};
    for (const v of order) if (cells[v]) values[v] = cells[v][cell]!;
    out[cell] = kind === 'encounter' ? values[order.find((v) => values[v] !== undefined)!]! : vote(values, order);
    if (new Set(Object.values(values)).size > 1) differences.push({ kind, index, cell, values, chosen: out[cell] });
  }
  return out;
}

export function loadGameData(images: GameImages): GameData {
  const found = versions(images).filter((v) => v !== 'c64-cartridge');
  if (found.length === 0) throw new Error("No version of Wizard's Crown with readable maps was found");
  const st = images.data ? new AtariStDisk(images.data) : undefined;
  const c64 = images.c64Disks.map((image) => new D64Disk(image)).find((d) => d.exists('MAP0'));
  const tiles: Candidates<Uint8Array>[] = [];
  const marks: Candidates<Uint8Array>[] = [];
  const encounters: Candidates<Uint8Array>[] = [];
  const addMap = (index: number, version: Version, map: MapData) => {
    loadVersion(tiles, index, version, () => map.tiles);
    loadVersion(marks, index, version, () => map.marked);
  };
  for (let n = 0; n < MAP_COUNT; n++) {
    if (images.dos) {
      addMap(n, 'dos', dosMap(images.dos.read(`map${n}`)));
      loadVersion(encounters, n, 'dos', () => dosEncounters(images.dos!.read(`enc${n}`)));
    }
    if (st && found.includes('atari-st')) {
      addMap(n, 'atari-st', atariMap(st.read(`${ST_FOLDER}/MAP.${n}`)));
      loadVersion(encounters, n, 'atari-st', () => atariEncounters(st.read(`${ST_FOLDER}/ENCOUN.${n}`)));
    }
    if (c64) {
      addMap(n, 'c64-disk', c64Map(c64.read(`MAP${n}`)));
      loadVersion(encounters, n, 'c64-disk', () => c64Encounters(c64.read(`ENCOUNTER${n}`)));
    }
  }
  const differences: Difference[] = [];
  return {
    versions: found,
    maps: Array.from({ length: MAP_COUNT }, (_, n) => ({
      tiles: merge('map', n, tiles[n], found, differences),
      marked: merge('map', n, marks[n], found, differences),
    })),
    encounters: Array.from({ length: MAP_COUNT }, (_, n) => merge('encounter', n, encounters[n], found, differences)),
    differences,
  };
}
