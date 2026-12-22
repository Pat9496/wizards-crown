import type { DungeonEntry } from '../game/model.ts';
import { dosItemTable } from './items.ts';

const ITEM_TABLE_OFFSET = 0x322;
const PARTY_SIZE = 8;

interface Source {
  columns: number;
  rows: number;
  facing: number;
  count: number;
  step: number;
}

const SOURCES: Record<string, Source[]> = {
  A: [{ columns: 0x5b82, rows: 0x5b8a, facing: 0x5b92, count: 1, step: 0 }],
  B: [
    { columns: 0x63da, rows: 0x63e2, facing: 0x63ea, count: 1, step: 0 },
    { columns: 0x63f2, rows: 0x63fa, facing: 0x6402, count: 1, step: 0 },
  ],
  C: [{ columns: 0x64be, rows: 0x64c6, facing: 0x64ce, count: 1, step: 0 }],
  D: [{ columns: 0x655e, rows: 0x657e, facing: 0x659e, count: 4, step: PARTY_SIZE }],
  E: [{ columns: 0x66ec, rows: 0x6704, facing: 0x671c, count: 3, step: PARTY_SIZE }],
  F: [{ columns: 0x67d0, rows: 0x67d8, facing: 0x67e0, count: 1, step: 0 }],
  G: [{ columns: 0x6802, rows: 0x681a, facing: 0x6832, count: 3, step: PARTY_SIZE }],
  H: [{ columns: 0x68f6, rows: 0x690e, facing: 0x6926, count: 3, step: PARTY_SIZE }],
  I: [{ columns: 0x6980, rows: 0x6990, facing: 0x69a0, count: 2, step: PARTY_SIZE }],
  J: [{ columns: 0x69b2, rows: 0x69c2, facing: 0x69d2, count: 2, step: PARTY_SIZE }],
  K: [{ columns: 0x6a7a, rows: 0x6a8a, facing: 0x6a9a, count: 2, step: PARTY_SIZE }],
  L: [{ columns: 0x6ad0, rows: 0x6ad8, facing: 0x6ae0, count: 1, step: 0 }],
};

export function dosDungeonEntries(exe: Uint8Array): Record<string, DungeonEntry[]> {
  const base = dosItemTable(exe) - ITEM_TABLE_OFFSET;
  const read = (at: number) => {
    const from = base + at;
    if (from < 0 || from + PARTY_SIZE > exe.length) throw new Error('A dungeon entry lies outside the DOS program');
    return Array.from(exe.subarray(from, from + PARTY_SIZE));
  };
  return Object.fromEntries(
    Object.entries(SOURCES).map(([letter, sources]) => [
      letter,
      sources.flatMap((source) =>
        Array.from({ length: source.count }, (_, k) => ({
          columns: read(source.columns + k * source.step),
          rows: read(source.rows + k * source.step),
          facing: read(source.facing + k * source.step),
        })),
      ),
    ]),
  );
}
