import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { BLOCKING_TILES } from '../src/game/board.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { buildWalk, SEGMENT, seeded } from './harness/dungeonOracle.ts';
import { check, draws, fresh, worldOf, type Tally } from './harness/commandParity.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const keys = (text: string): number[] => [...text].map((key) => key.charCodeAt(0));
const FACING_STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];

type Mutation = readonly (readonly [number, number])[];

const SLOT = (slot: number, bytes: number[]): Mutation => bytes.map((value, k) => [0x52 + slot * 8 + k, value] as const);
const MUTATIONS: Mutation[] = [
  [],
  [[0x17, 60]],
  [[0x41, 45], [0x21, 2], ...SLOT(0, [7, 255, 255, 255, 16, 9, 1, 0x80]), ...SLOT(1, [8, 255, 255, 255, 16, 200, 1, 0])],
  [
    [0x41, 0],
    [0x17, 0],
  ],
  [[0x41, 250], [0x17, 3], ...SLOT(0, [7, 255, 255, 255, 16, 200, 1, 0x80])],
  [
    [0x17, 40],
    [0x30, 1],
  ],
  [
    [0x41, 30],
    [0x21, 40],
  ],
];
const SCRIPTS = ['e', 'ey', 'en', 'exy', 'exn', 'ee', 'een', 'eyen'].map(keys).concat([
  [0x65, 27, 0x79],
  [0x65, 13, 0x6e],
]);
const LISTS = [
  [0, 0, 0, 0],
  [255, 255, 255, 255],
  [1, 2, 3, 4],
  [7, 0, 40, 200],
  [3, 250, 0, 9],
];

describe.skipIf(!dos)('search against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);

  function run(
    letter: number,
    column: number,
    row: number,
    facing: number,
    party: number,
    mutation: Mutation,
    script: number[],
    list: number[],
    tally: Tally,
    label: string,
  ): void {
    const oracle = buildWalk(data, files, { letter, column, row, facing, party });
    const cpu = oracle.loop.machine.cpu;
    for (let character = 0; character < party; character++)
      for (const [offset, value] of mutation) cpu.memory[cpu.physical(SEGMENT, PARTY_BASE + character * RECORD_SIZE + offset)] = value;
    let before = oracle.frame();
    let state = worldOf(data, oracle, letter, before);
    tally.cases++;
    script.forEach((key, k) => {
      [before, state] = check(oracle, before, state, key, list, tally, `${label} #${k}`);
    });
  }

  function targets(letter: number): [number, number, number, number][] {
    const raw = files.read(`dmap${String.fromCharCode(97 + letter)}.src`);
    const extras = data.dungeons[letter].extras.dos!;
    const settings = data.dungeons[letter].settings.dos!;
    const free = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING_TILES.has(raw[y * GRID_SIZE + x] & 0x3f);
    const found: [number, number, number, number][] = [];
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const type = extras.layers[0][cell];
      const routine = settings[160 + type];
      const kind = extras.records[256 + routine];
      const interesting = kind >= 1 && kind <= 5;
      if (!interesting && !(FULL ? cell % 5 === 0 : cell % 41 === letter % 41)) continue;
      const x = cell % GRID_SIZE;
      const y = Math.floor(cell / GRID_SIZE);
      for (let f = 0; f < 4; f++) {
        const [dx, dy] = FACING_STEPS[f];
        const fromX = x - dx;
        const fromY = y - dy;
        if (free(fromX, fromY) && (interesting || FULL || f === (cell + letter) % 4)) found.push([letter, fromX, fromY, f * 2]);
      }
    }
    return found;
  }

  it('searches the square ahead, answers the trap question and pays the failure', () => {
    const tally = fresh();
    let counter = 0;
    for (let letter = 0; letter < 12; letter++)
      for (const [, column, row, facing] of targets(letter)) {
        const k = counter++;
        const mutation = MUTATIONS[k % MUTATIONS.length];
        const script = SCRIPTS[(k >> 1) % SCRIPTS.length];
        const lists = FULL ? LISTS : [LISTS[k % LISTS.length], LISTS[(k + 2) % LISTS.length]];
        const party = FULL ? [1, 3, 8][k % 3] : 1;
        for (const list of lists)
          run(
            letter,
            column,
            row,
            facing,
            party,
            mutation,
            script,
            list,
            tally,
            `search ${letter} ${column},${row} f${facing} m${k % MUTATIONS.length} ${String.fromCharCode(...script)} [${list.join()}]`,
          );
      }
    console.log(`search: ${tally.cases} cases, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 900_000);

  it('follows seeded random walks that include searches', () => {
    const tally = fresh();
    const pool = [...keys('8888662244eeeyynnvwWnNaaibf'), 0x3c, 0x3e, 27, 13];
    const entries = Array.from({ length: 12 }, (_, letter) =>
      (data.dungeonEntries.dos![String.fromCharCode(65 + letter)] ?? []).map((entry) => ({
        letter,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
      })),
    ).flat();
    const walks = FULL ? 120 : 24;
    const steps = FULL ? 250 : 120;
    for (let seed = 0; seed < walks; seed++) {
      const next = seeded();
      for (let k = 0; k <= seed; k++) next(1);
      const site = entries[next(entries.length - 1)];
      const party = [1, 3, 8][seed % 3];
      const mutation = MUTATIONS[seed % MUTATIONS.length];
      const oracle = buildWalk(data, files, { ...site, party });
      const cpu = oracle.loop.machine.cpu;
      for (let character = 0; character < party; character++)
        for (const [offset, value] of mutation) cpu.memory[cpu.physical(SEGMENT, PARTY_BASE + character * RECORD_SIZE + offset)] = value;
      let before = oracle.frame();
      let state = worldOf(data, oracle, site.letter, before);
      tally.cases++;
      const history: number[] = [];
      for (let k = 0; k < steps; k++) {
        const key = pool[next(pool.length - 1)];
        history.push(key);
        if (!state.dialog && (key | 0x20) === 0x66) {
          oracle.press(key, draws(next));
          before = oracle.frame();
          state = worldOf(data, oracle, site.letter, before);
          continue;
        }
        [before, state] = check(
          oracle,
          before,
          state,
          key,
          draws(next),
          tally,
          `walk ${seed} #${k} after ${String.fromCharCode(...history.slice(-30).map((v) => (v > 31 && v < 127 ? v : 63)))}`,
        );
      }
    }
    console.log(`search walks: ${tally.cases} walks, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 900_000);
});
