import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { BLOCKING_TILES } from '../src/game/board.ts';
import {
  COLUMN_BYTE,
  FACING_BYTE,
  LIFE_BYTE,
  ROW_BYTE,
  STATUS_BYTE,
  MOVEMENT_TEXTS,
  keyDirection,
  press,
  type MovementState,
} from '../src/game/dungeon/movement.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { buildWalk, seeded, type WalkFrame, type WalkOracle, type WalkSetup } from './harness/dungeonOracle.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const MOVES = ['1', '2', '3', '4', '6', '7', '8', '9'].map((key) => key.charCodeAt(0));
const TURNS = [0x3c, 0x3e, 0x2c, 0x2e];
const IDLE = [...'05bdghijklpqruvxyz'].map((key) => key.charCodeAt(0)).concat([13, 27, 0xca, 0xcc, 0xce]);
const EXTENDED = [0xc7, 0xc8, 0xc9, 0xcb, 0xcd, 0xcf, 0xd0, 0xd1];
const WALK = [...'8888666622224444979731317373'].map((key) => key.charCodeAt(0));
const FORMATIONS = (process.env.WC_FORMATIONS ?? '1,3,8').split(',').map(Number);

interface Tally {
  cases: number;
  presses: number;
  mismatches: string[];
  covered: Record<string, number>;
}

function fresh(): Tally {
  return { cases: 0, presses: 0, mismatches: [], covered: {} };
}

function text(values: ArrayLike<number>): string {
  return Array.from(values).join(',');
}

function same(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
  return true;
}

function draws(next: (most: number) => number): number[] {
  return [next(120), next(120), next(120), next(120)];
}

describe.skipIf(!dos)('dungeon movement parity against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);

  const worldOf = (oracle: WalkOracle, letter: number, frame: WalkFrame): MovementState => ({
    world: {
      dungeon: letter,
      tiles: frame.tiles.slice(),
      extras: data.dungeons[letter].extras.dos!,
      settings: oracle.loop.settings().slice(),
    },
    records: frame.records.map((record) => record.slice()),
    active: frame.active,
    trail: frame.trail.slice(),
  });

  function check(
    oracle: WalkOracle,
    before: WalkFrame,
    state: MovementState,
    key: number,
    list: number[],
    tally: Tally,
    label: string,
  ): [WalkFrame, MovementState] {
    const asked: number[] = [];
    let next = 0;
    const step = press(state, key, (most) => {
      asked.push(most);
      return (list[next++] ?? 0) % (most + 1);
    });
    const after = oracle.press(key, list);
    tally.presses++;
    const cover = (name: string, amount: number): void => {
      tally.covered[name] = (tally.covered[name] ?? 0) + amount;
    };
    for (const event of step.events) {
      if (event.kind === 'moved' && event.character !== state.active) cover('follower steps', 1);
      if (event.kind === 'routine' && event.character !== state.active) cover('follower routines', 1);
      if (event.kind === 'water' && event.character !== state.active) cover('follower water', 1);
      if (event.kind === 'uncovered' && event.character !== state.active) cover('follower area uncovers', 1);
    }
    cover('tie-break draws', asked.filter((most) => most === 1).length);
    const problems: string[] = [];
    if (step.state.active !== after.active) problems.push(`active ${step.state.active} oracle ${after.active}`);
    step.state.records.forEach((record, k) => {
      const got = [record[COLUMN_BYTE], record[ROW_BYTE], record[FACING_BYTE], record[LIFE_BYTE], record[STATUS_BYTE]];
      const other = after.records[k];
      const want = [other[COLUMN_BYTE], other[ROW_BYTE], other[FACING_BYTE], other[LIFE_BYTE], other[STATUS_BYTE]];
      if (!same(got, want)) problems.push(`character ${k} engine ${text(got)} oracle ${text(want)}`);
    });
    if (!same(step.state.world.tiles, after.tiles)) problems.push('map flags');
    if (!same(step.state.world.settings.slice(0, after.settings.length), after.settings)) problems.push('area bytes');
    if (!same(step.state.trail, after.trail)) problems.push('trail');
    if (!same(after.clock, before.clock)) problems.push(`clock oracle ${text(before.clock)} to ${text(after.clock)}`);
    const routines = step.events.flatMap((event) => (event.kind === 'routine' ? [oracle.canon[event.routine]] : []));
    if (!same(routines, after.routines)) problems.push(`routines engine ${text(routines)} oracle ${text(after.routines)}`);
    const water = step.events.filter((event) => event.kind === 'text' && event.text === MOVEMENT_TEXTS.water).length;
    if (water !== after.texts.filter((text) => text === MOVEMENT_TEXTS.water.trim()).length) problems.push('water text');
    if (!same(asked, after.asked)) problems.push(`draws engine ${text(asked)} oracle ${text(after.asked)}`);
    if (problems.length > 0 && tally.mismatches.length < 40) tally.mismatches.push(`${label} key ${key}: ${problems.join('; ')}`);
    else if (problems.length > 0) tally.mismatches.push('');
    return [
      after,
      { ...step.state, records: after.records.map((record) => record.slice()), active: after.active, trail: after.trail.slice() },
    ];
  }

  function sequence(setup: WalkSetup, keys: number[], tally: Tally, label: string, seed = 1): void {
    const oracle = buildWalk(data, files, setup);
    const next = seeded();
    for (let k = 0; k < seed; k++) next(1);
    let before = oracle.frame();
    let state = worldOf(oracle, setup.letter, before);
    tally.cases++;
    keys.forEach((key, k) => {
      [before, state] = check(oracle, before, state, key, draws(next), tally, `${label} #${k}`);
    });
  }

  const entrances = (): WalkSetup[] =>
    Array.from({ length: 12 }, (_, letter) =>
      (data.dungeonEntries.dos![String.fromCharCode(65 + letter)] ?? []).map((entry) => ({
        letter,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: 1,
      })),
    ).flat();

  it('walks from every entrance in all directions', () => {
    const tally = fresh();
    const sites = entrances();
    expect(sites.length).toBe(25);
    for (const site of sites)
      for (const party of FORMATIONS)
        sequence(
          { ...site, party },
          [...WALK, ...WALK.slice().reverse(), ...TURNS],
          tally,
          `walk ${site.letter} ${site.column},${site.row} x${party}`,
        );
    console.log(
      `entrance walks: ${tally.cases} cases, ${tally.presses} presses, ${tally.mismatches.length} mismatches, ${JSON.stringify(tally.covered)}`,
    );
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 120_000);

  it(
    'presses every movement key on open squares',
    () => {
      const tally = fresh();
      const next = seeded();
      for (const party of FORMATIONS) {
        const stride = FULL ? 1 : party === 1 ? 13 : 59;
        for (let letter = 0; letter < 12; letter++) {
          const map = files.read(`dmap${String.fromCharCode(97 + letter)}.src`);
          const entry = data.dungeonEntries.dos![String.fromCharCode(65 + letter)][0];
          for (let cell = party; cell < GRID_SIZE * GRID_SIZE; cell += stride) {
            if (BLOCKING_TILES.has(map[cell] & 0x3f)) continue;
            const setup = { letter, column: cell % GRID_SIZE, row: Math.floor(cell / GRID_SIZE), facing: entry.facing[0], party };
            const oracle = buildWalk(data, files, setup);
            const begin = oracle.frame();
            const restore = oracle.restorer();
            tally.cases++;
            for (const key of [...MOVES, ...EXTENDED]) {
              restore();
              check(
                oracle,
                begin,
                worldOf(oracle, letter, begin),
                key,
                draws(next),
                tally,
                `sweep ${String.fromCharCode(65 + letter)} ${setup.column},${setup.row} x${party}`,
              );
            }
          }
        }
      }
      console.log(
        `sweeps: ${tally.cases} squares, ${tally.presses} presses, ${tally.mismatches.length} mismatches, ${JSON.stringify(tally.covered)}`,
      );
      expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
    },
    FULL ? 3_600_000 : 120_000,
  );

  it('follows seeded random walks with turns', () => {
    const tally = fresh();
    const sites = entrances();
    const walks = FULL ? 50 : 12;
    const steps = FULL ? 200 : 100;
    const pool = [...MOVES, ...MOVES, ...MOVES, ...TURNS, ...EXTENDED, 0x57, 0x77];
    const withNext = [...pool, 0x4e, 0x6e];
    for (let seed = 0; seed < walks; seed++) {
      const next = seeded();
      for (let k = 0; k <= seed; k++) next(1);
      const site = sites[next(sites.length - 1)];
      const party = FORMATIONS[seed % FORMATIONS.length];
      const keyset = withNext;
      const keys = Array.from({ length: steps }, () => keyset[next(keyset.length - 1)]);
      sequence({ ...site, party }, keys, tally, `random ${seed}`, seed + 5);
    }
    console.log(
      `random walks: ${tally.cases} walks, ${tally.presses} presses, ${tally.mismatches.length} mismatches, ${JSON.stringify(tally.covered)}`,
    );
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 120_000);

  it('ignores keys that do nothing', () => {
    const tally = fresh();
    for (const site of entrances()) sequence({ ...site, party: 1 }, IDLE, tally, `idle ${site.letter}`);
    console.log(
      `idle keys: ${tally.cases} cases, ${tally.presses} presses, ${tally.mismatches.length} mismatches, ${JSON.stringify(tally.covered)}`,
    );
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 120_000);

  it('maps keys to directions', () => {
    expect(['1', '2', '3', '4', '5', '6', '7', '8', '9'].map((key) => keyDirection(key.charCodeAt(0)))).toEqual([
      5, 4, 3, 6, 10, 2, 7, 0, 1,
    ]);
    expect(Array.from({ length: 11 }, (_, k) => keyDirection(0xc7 + k))).toEqual([7, 0, 1, 10, 6, 10, 2, 10, 5, 4, 3]);
    expect(keyDirection(0x30)).toBeUndefined();
  });
});
