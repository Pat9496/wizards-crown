import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { BLOCKING_TILES, STEPS } from '../src/game/board.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { TILE_MASK } from '../src/game/dungeon/doors.ts';
import { ROUTINE_COUNTS, extractDos } from '../src/game/dungeon/routines/extract.ts';
import type { Script } from '../src/game/dungeon/routines/script.ts';
import { keyDirection } from '../src/game/dungeon/movement.ts';
import { dungeonLetter } from '../src/game/dungeonChanges.ts';
import { squareRoutine } from '../src/game/dungeonSquares.ts';
import { GRID_SIZE } from '../src/game/model.ts';
import { RoutineWatch, Shadow, frameOf, type RoutineScripts } from '../src/ui/dungeonShadow.ts';

const images = findImages();
const dos = images.dos;
const data = dos ? loadGameData(images) : undefined;
const PARTY = 3;
const SAMPLE = process.env.WC_PARITY_FULL ? Number.MAX_SAFE_INTEGER : 3;
const EXTRA_KEYS = ['', 'n', ' ', '\r', 'y', 'yy', 'nn'];

interface Entry {
  columns: number[];
  rows: number[];
  facing: number[];
}

interface Site {
  index: number;
  entry: Entry;
  key: string;
}

function scripts(): RoutineScripts {
  const start = data!.startParty.dos!;
  const { script, failures } = extractDos(
    dos!.read('wc.exe'),
    start.characters.map((c) => c.record),
    start.header,
    (name) => dos!.read(name),
  );
  return { script, failures };
}

function build(index: number, entry: Entry, watch: (most: number, value: number) => void): DungeonLoop {
  const files = dos!;
  const start = data!.startParty.dos!;
  const lower = dungeonLetter(index)!.toLowerCase();
  let state = 7;
  return new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: start.characters.slice(0, PARTY).map((c) => c.record.slice()),
    header: start.header,
    random: (most) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      const value = Math.floor(state / 65536) % (most + 1);
      watch(most, value);
      return value;
    },
    files,
    entry,
  });
}

function drive(index: number, entry: Entry, keys: string, available: RoutineScripts | undefined): Shadow {
  const holder: { shadow?: Shadow } = {};
  const loop = build(index, entry, (most, value) => holder.shadow?.record(most, value));
  loop.start();
  loop.snapshot();
  const shadow = new Shadow({
    capture: () => frameOf(loop, PARTY),
    extras: (dungeon) => data!.dungeons[dungeon].extras.dos,
    dungeon: index,
    routines: new RoutineWatch(loop, PARTY, index),
    ...(available ? { scripts: available } : {}),
  });
  holder.shadow = shadow;
  for (const key of keys) {
    const code = key.charCodeAt(0);
    shadow.begin(code);
    loop.press(code);
    shadow.finish(loop.snapshot());
  }
  return shadow;
}

function sites(): Site[] {
  const found: Site[] = [];
  const digits = new Map<number, string>();
  for (const digit of '123456789') {
    const direction = keyDirection(digit.charCodeAt(0));
    if (direction !== undefined && direction < 8 && direction % 2 === 0 && !digits.has(direction)) digits.set(direction, digit);
  }
  ROUTINE_COUNTS.forEach((_, index) => {
    const lower = dungeonLetter(index)!.toLowerCase();
    const map = dos!.read(`dmap${lower}.src`);
    const settings = dos!.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`);
    const extras = data!.dungeons[index].extras.dos!;
    const open = (x: number, y: number) =>
      x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING_TILES.has(map[y * GRID_SIZE + x] & TILE_MASK);
    const here: Site[] = [];
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const x = cell % GRID_SIZE;
      const y = Math.floor(cell / GRID_SIZE);
      if (!open(x, y) || squareRoutine(extras, settings, x, y, true) === undefined) continue;
      for (const [direction, digit] of digits) {
        const fromX = x - STEPS[direction].x;
        const fromY = y - STEPS[direction].y;
        if (!open(fromX, fromY) || squareRoutine(extras, settings, fromX, fromY, true) !== undefined) continue;
        here.push({ index, entry: { columns: [fromX], rows: [fromY], facing: [direction] }, key: `a${digit}` });
        break;
      }
    }
    const step = Math.max(1, Math.floor(here.length / Math.min(SAMPLE, here.length || 1)));
    for (let k = 0; k < here.length && found.filter((site) => site.index === index).length < SAMPLE; k += step) found.push(here[k]);
  });
  return found;
}

function settle(site: Site, available: RoutineScripts | undefined): Shadow {
  let last = drive(site.index, site.entry, site.key, available);
  for (const extra of EXTRA_KEYS.slice(1)) {
    if (!last.waiting) break;
    last = drive(site.index, site.entry, `${site.key}${extra}`, available);
  }
  return last;
}

const UNLIFTED = new Set(['A27', 'E19', 'G6', 'H4', 'H6', 'I6', 'J4']);

describe.skipIf(!dos)('square routines in the engine check', () => {
  it('finds no difference where the engine runs the routine beside the program', () => {
    const available = scripts();
    const reasons: Record<string, number> = {};
    const problems: string[] = [];
    let compared = 0;
    const visited = sites();
    expect(visited.length).toBeGreaterThan(ROUTINE_COUNTS.length);
    for (const site of visited) {
      const shadow = settle(site, available);
      compared += shadow.routines;
      for (const [reason, count] of Object.entries(shadow.reasons)) reasons[reason] = (reasons[reason] ?? 0) + count;
      if (shadow.errors > 0)
        problems.push(`${dungeonLetter(site.index)} ${JSON.stringify(site.entry)}: ${shadow.found.map((d) => d.program).join('; ')}`);
      for (const difference of shadow.found)
        problems.push(
          `${dungeonLetter(site.index)} ${JSON.stringify(site.entry)} ${site.key}: ${difference.what}: engine ${difference.engine}, program ${difference.program}`,
        );
    }
    expect(problems.slice(0, 20)).toEqual([]);
    expect(compared).toBeGreaterThan(0);
    const unexpected = Object.keys(reasons)
      .map((reason) => /^routine (\w+) not lifted$/.exec(reason)?.[1])
      .filter((label): label is string => label !== undefined && !UNLIFTED.has(label));
    expect(unexpected).toEqual([]);
  }, 600_000);

  it('compares a talk routine and counts it', () => {
    const talk: Entry = { columns: [11], rows: [4], facing: [0] };
    const shadow = drive(0, talk, 'atat', scripts());
    expect(shadow.found).toEqual([]);
    expect(shadow.errors).toBe(0);
    expect(shadow.routines).toBeGreaterThan(0);
    expect(shadow.reasons['routine event']).toBeUndefined();
  });

  it('settles a routine that waits for an answer over several keys', () => {
    const stairs: Entry = { columns: [19], rows: [18], facing: [4] };
    const answered = drive(3, stairs, 'a2n', scripts());
    expect(answered.found).toEqual([]);
    expect(answered.errors).toBe(0);
    expect(answered.routines).toBe(1);
    expect(answered.waiting).toBe(false);
    expect(answered.reasons['routine waits for keys']).toBeGreaterThan(0);
    const unanswered = drive(3, stairs, 'a2', scripts());
    expect(unanswered.waiting).toBe(true);
    expect(unanswered.routines).toBe(0);
    expect(unanswered.found).toEqual([]);
    const left = drive(3, stairs, 'a2y', scripts());
    expect(left.routines).toBe(0);
    expect(left.reasons['fight, camp or stairs']).toBeGreaterThan(0);
  });

  it('reports a routine without a script as skipped, with its name', () => {
    const talk: Entry = { columns: [11], rows: [4], facing: [0] };
    const empty: RoutineScripts = { script: { entries: {}, functions: {} }, failures: {} };
    const shadow = drive(0, talk, 'atat', empty);
    const reasons = Object.keys(shadow.reasons).filter((reason) => /^routine A\d+ not lifted$/.test(reason));
    expect(reasons.length).toBe(1);
    expect(shadow.routines).toBe(0);
    expect(shadow.found).toEqual([]);
    expect(shadow.skips()).toContain('not lifted');
  });

  it('reports missing scripts and missing helpers as skipped', () => {
    const talk: Entry = { columns: [11], rows: [4], facing: [0] };
    const none = drive(0, talk, 'atat', undefined);
    expect(none.reasons['routine scripts unavailable']).toBeGreaterThan(0);
    const label = Object.keys(drive(0, talk, 'atat', { script: { entries: {}, functions: {} }, failures: {} }).reasons)
      .map((reason) => /^routine (A\d+) not lifted$/.exec(reason)?.[1])
      .find((name) => name !== undefined)!;
    const crippled: Script = {
      entries: { [label]: 'f' },
      functions: { f: { params: 2, body: [{ k: 'call', t: 0, fn: 'lib_zzzz', args: [] }] } },
    };
    const lacking = drive(0, talk, 'atat', { script: crippled, failures: {} });
    expect(lacking.reasons[`routine ${label} needs lib_zzzz`]).toBeGreaterThan(0);
    expect(lacking.found).toEqual([]);
  });

  it('reports a changed routine as a difference', () => {
    const talk: Entry = { columns: [11], rows: [4], facing: [0] };
    const real = scripts();
    const label = Object.keys(drive(0, talk, 'atat', { script: { entries: {}, functions: {} }, failures: {} }).reasons)
      .map((reason) => /^routine (A\d+) not lifted$/.exec(reason)?.[1])
      .find((name) => name !== undefined)!;
    const name = real.script.entries[label];
    const changed: Script = {
      entries: real.script.entries,
      functions: {
        ...real.script.functions,
        [name]: {
          ...real.script.functions[name],
          body: [{ k: 'store', w: 1, at: { k: 'n', v: 0x6000 }, v: { k: 'n', v: 0x55 } }, ...real.script.functions[name].body],
        },
      },
    };
    const shadow = drive(0, talk, 'atat', { script: changed, failures: real.failures });
    expect(shadow.found.some((difference) => difference.what.startsWith('routine memory at 0x6000'))).toBe(true);
  });
});
