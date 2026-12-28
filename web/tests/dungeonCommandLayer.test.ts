import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { BLOCKING_TILES } from '../src/game/board.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { press, type MovementEvent } from '../src/game/dungeon/movement.ts';
import { buildWalk, SEGMENT, seeded, type WalkOracle } from './harness/dungeonOracle.ts';
import { check, draws, fresh, worldOf, type Tally } from './harness/commandParity.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const LONG = FULL ? 3_600_000 : 900_000;
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const keys = (text: string): number[] => [...text].map((key) => key.charCodeAt(0));
const FACING_STEPS = [
  [0, -1],
  [1, 0],
  [0, 1],
  [-1, 0],
];
const SCRIPTS = [
  '?',
  '/',
  '??',
  '?\r',
  '?\r\r',
  '?\r\r\r\r',
  '?\r\r\r\r\r\r\r',
  '/\r\rx',
  '?x',
  '?a',
  '?\rcx',
  '\r',
  '\x1b',
  'cx',
  'cX',
  'cz',
  'cd',
  'c\r',
  'c\x1b',
  'cxcx',
  's',
  't',
  'f',
  'o',
  'oy',
  'on',
  'oyyy',
  'oynn',
  'oyyn',
  'ooyyy',
  'S',
  'T',
  'F',
  'O',
  'Oy',
  'sf',
  'sx',
  'sn',
  'sz',
  'sfs',
  'snsf',
  'SFSN',
  'sXs',
  's\rfs',
  'ssx',
  'tf',
  'fo',
].map(keys);
const LISTS = [
  [0, 0, 0, 0],
  [255, 255, 255, 255],
  [1, 2, 3, 4],
  [7, 0, 40, 200],
  [3, 250, 0, 9],
];
const MUTATIONS: (readonly (readonly [number, number])[])[] = [
  [],
  [[0x20, 5]],
  [
    [0x20, 0],
    [0x43, 90],
    [0x15, 60],
    [0x4c, 200],
    [0x52, 9],
    [0x52 + 7, 0x80],
    [0x52 + 1, 255],
  ],
  [
    [0x20, 7],
    [0x4c, 3],
    [0x43, 3],
    [0x15, 5],
    [0x30, 1],
  ],
];

describe.skipIf(!dos)('command layer against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);

  function oracleAt(letter: number, column: number, row: number, facing: number, party: number, mutation: (typeof MUTATIONS)[number]) {
    const oracle = buildWalk(data, files, { letter, column, row, facing, party });
    const cpu = oracle.loop.machine.cpu;
    for (let character = 0; character < party; character++)
      for (const [offset, value] of mutation) cpu.memory[cpu.physical(SEGMENT, PARTY_BASE + character * RECORD_SIZE + offset)] = value;
    const entered: string[] = [];
    return { oracle, entered };
  }

  function stepper(oracle: WalkOracle, entered: string[], letter: number, tally: Tally) {
    let before = oracle.frame();
    let state = worldOf(data, oracle, letter, before);
    let stopped = false;
    const press = (key: number, list: number[], label: string): void => {
      if (stopped) return;
      entered.length = 0;
      let screens: string[] = [];
      [before, state] = check(oracle, before, state, key, list, tally, label, (step, after, problems) => {
        screens = step.events.flatMap((event: MovementEvent) => (event.kind === 'handover' ? [event.screen] : []));
        if (step.events.some((event) => event.kind === 'handover' && event.screen === 'sheet')) {
          stopped = true;
          problems.length = 0;
          if (after.texts[0] !== 'Name :') problems.push('the program did not show the sheet');
          return;
        }
        if (JSON.stringify(screens) !== JSON.stringify(entered)) problems.push(`screens engine ${screens.join()} oracle ${entered.join()}`);
      });
    };
    return { press, dialog: () => state.dialog?.step };
  }

  function targets(letter: number): [number, number, number][] {
    const raw = files.read(`dmap${String.fromCharCode(97 + letter)}.src`);
    const extras = data.dungeons[letter].extras.dos!;
    const settings = data.dungeons[letter].settings.dos!;
    const free = (x: number, y: number): boolean =>
      x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING_TILES.has(raw[y * GRID_SIZE + x] & 0x3f);
    const found: [number, number, number][] = [];
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const kind = extras.records[256 + settings[160 + extras.layers[0][cell]]];
      const tile = raw[cell] & 0x3f;
      const interesting = tile >= 0x3b || [2, 4, 6, 7].includes(kind) || [6, 7, 18].includes(tile);
      if (!interesting && !(FULL ? cell % 17 === 0 : cell % 97 === letter)) continue;
      const x = cell % GRID_SIZE;
      const y = Math.floor(cell / GRID_SIZE);
      for (let f = 0; f < 4; f++) {
        const fromX = x - FACING_STEPS[f][0];
        const fromY = y - FACING_STEPS[f][1];
        if (free(fromX, fromY) && (interesting || f === cell % 4)) found.push([fromX, fromY, f * 2]);
      }
    }
    return found;
  }

  it(
    'answers help, character, search-like and door commands key by key',
    () => {
      const tally = fresh();
      let counter = 0;
      for (let letter = 0; letter < 12; letter++)
        for (const [column, row, facing] of targets(letter)) {
          const k = counter++;
          const party = FULL ? [1, 3, 8][k % 3] : [1, 3][k % 2];
          const picks = FULL
            ? SCRIPTS
            : [SCRIPTS[k % SCRIPTS.length], SCRIPTS[(k * 7 + 3) % SCRIPTS.length], SCRIPTS[(k * 5 + 11) % SCRIPTS.length]];
          for (const script of picks) {
            const list = LISTS[(k + script.length) % LISTS.length];
            const { oracle, entered } = oracleAt(letter, column, row, facing, party, MUTATIONS[(k >> 1) % MUTATIONS.length]);
            const { press } = stepper(oracle, entered, letter, tally);
            tally.cases++;
            script.forEach((key, index) =>
              press(
                key,
                list,
                `layer ${letter} ${column},${row} f${facing} x${party} ${JSON.stringify(String.fromCharCode(...script))} #${index}`,
              ),
            );
          }
        }
      console.log(`command layer: ${tally.cases} cases, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
      expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
    },
    LONG,
  );

  it(
    'hands the character sheet to the program for every party member',
    () => {
      const problems: string[] = [];
      const sites = Array.from({ length: 12 }, (_, letter) =>
        (data.dungeonEntries.dos![String.fromCharCode(65 + letter)] ?? []).map((entry) => ({
          letter,
          column: entry.columns[0],
          row: entry.rows[0],
          facing: entry.facing[0],
        })),
      ).flat();
      sites.forEach((site, k) => {
        const party = [1, 3, 8][k % 3];
        for (let member = 0; member < 8; member++)
          for (const upper of [false, true]) {
            const { oracle } = oracleAt(site.letter, site.column, site.row, site.facing, party, []);
            let state = worldOf(data, oracle, site.letter, oracle.frame());
            state = press(state, 0x63, () => 0).state;
            oracle.press(0x63);
            const key = 0x61 + member - (upper ? 0x20 : 0);
            const engine = press(state, key, () => 0).events;
            const shown = oracle.press(key).texts;
            const handed = engine.some((event) => event.kind === 'handover' && event.screen === 'sheet' && event.character === member);
            const opened = shown[0] === 'Name :';
            if (handed !== opened || (handed && member >= party))
              problems.push(`site ${k} member ${member} engine ${handed} oracle ${opened}`);
          }
      });
      console.log(`sheet hand-overs: ${sites.length} sites, ${problems.length} mismatches`);
      expect(problems).toEqual([]);
    },
    FULL ? 2_400_000 : 600_000,
  );

  it(
    'follows seeded random walks over every command',
    () => {
      const tally = fresh();
      const pool = [...keys('8888662244eeeyynnvwWnNaaibfsto?/xcxcdOSTFE\r'), 0x3c, 0x3e, 27, 13];
      const sites = Array.from({ length: 12 }, (_, letter) =>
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
        const site = sites[next(sites.length - 1)];
        const party = [1, 3, 8][seed % 3];
        const { oracle, entered } = oracleAt(site.letter, site.column, site.row, site.facing, party, MUTATIONS[seed % MUTATIONS.length]);
        const { press, dialog } = stepper(oracle, entered, site.letter, tally);
        tally.cases++;
        const history: number[] = [];
        for (let k = 0; k < steps; k++) {
          const key = pool[next(pool.length - 1)];
          history.push(key);
          if (dialog() === 'check' && (key | 0x20) >= 0x61 && (key | 0x20) < 0x61 + party && (key | 0x20) !== 0x78) break;
          press(
            key,
            draws(next),
            `walk ${seed} #${k} dlg ${dialog()} after ${String.fromCharCode(...history.slice(-10).map((v) => (v > 31 && v < 127 ? v : 63)))}`,
          );
        }
      }
      console.log(`command walks: ${tally.cases} walks, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
      expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
    },
    LONG,
  );
});
