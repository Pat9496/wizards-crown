import type { FileSource } from '../../src/game/dosEnvironment.ts';
import { DungeonLoop, type LoopSnapshot } from '../../src/game/dungeonLoop.ts';
import type { GameData } from '../../src/game/model.ts';
import { GRID_SIZE } from '../../src/game/model.ts';

export const SEGMENT = 0x2225;
export const KEY_A = 0x61;
export const KEY_O = 0x6f;
export const KEY_Y = 0x79;
export const KEY_N = 0x6e;
const BLOCKING = new Set([1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61, 62, 18]);
const FACING_FROM_STEP: Record<string, number> = { '0,-1': 0, '1,0': 2, '0,1': 4, '-1,0': 6 };
const CLOCK_AT = 0x6de2;
const ROUTINES = 34;

export interface DoorSite {
  letter: string;
  column: number;
  row: number;
  tile: number;
  kind: number;
  routine: number;
  difficulty: number;
  fromColumn: number;
  fromRow: number;
  facing: number;
}

export interface Scenario {
  strength: number;
  points: number;
  castSkill: number;
  pickSkill: number;
  lockpicks: boolean;
  light: number;
  foxfire: boolean;
  nightVision: boolean;
  unknown: number[];
  dataCrowbar: boolean;
  unstubbed?: boolean;
  draws: number[];
  answers: { spell: boolean; pick: boolean; force: boolean };
}

export interface Step {
  key: number;
  texts: string[];
  kinds: string[];
}

export interface Transcript {
  steps: Step[];
  tile: number;
  points: number;
  clock: number[];
  asked: number[];
  fight: boolean;
  routines: number[];
  canon: number[];
}

export const DEFAULT_SCENARIO: Scenario = {
  strength: 255,
  points: 0,
  castSkill: 0,
  pickSkill: 0,
  lockpicks: false,
  light: 1,
  foxfire: false,
  nightVision: false,
  unknown: [0, 0, 0, 0, 0, 0, 0, 0],
  dataCrowbar: false,
  draws: [],
  answers: { spell: false, pick: false, force: true },
};

export function doorSites(data: GameData, files: FileSource): DoorSite[] {
  const sites: DoorSite[] = [];
  for (let d = 0; d < 12; d++) {
    const letter = String.fromCharCode(65 + d);
    const dungeon = data.dungeons[d];
    const raw = files.read(`dmap${letter.toLowerCase()}.src`);
    const extras = dungeon.extras.dos!;
    const settings = dungeon.settings.dos!;
    for (let cell = 0; cell < GRID_SIZE * GRID_SIZE; cell++) {
      const tile = raw[cell] & 0x3f;
      if (tile !== 6 && tile !== 7 && tile !== 18) continue;
      const column = cell % GRID_SIZE;
      const row = Math.floor(cell / GRID_SIZE);
      const type = extras.layers[0][cell];
      const routine = settings[160 + type];
      const kind = extras.records[32 * 8 + routine];
      const standing = [
        [0, -1],
        [-1, 0],
        [1, 0],
        [0, 1],
      ]
        .map(([dx, dy]) => [column + dx, row + dy, dx, dy] as const)
        .filter(([x, y]) => x >= 0 && y >= 0 && x < GRID_SIZE && y < GRID_SIZE && !BLOCKING.has(raw[y * GRID_SIZE + x] & 0x3f))[0];
      if (!standing) continue;
      const [fromColumn, fromRow, dx, dy] = standing;
      sites.push({
        letter,
        column,
        row,
        tile,
        kind,
        routine,
        difficulty: settings[0x20 + type],
        fromColumn,
        fromRow,
        facing: FACING_FROM_STEP[`${-dx},${-dy}`],
      });
    }
  }
  return sites;
}

export function seeded(): (most: number) => number {
  let state = 12345;
  return (most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
}

export function scriptedRandom(draws: number[], asked: number[]): (most: number) => number {
  const rest = seeded();
  let next = 0;
  return (most) => {
    asked.push(most);
    return next < draws.length ? Math.min(draws[next++], most) : rest(most);
  };
}

export function clean(snapshot: LoopSnapshot): string[] {
  return snapshot.events
    .flatMap((event) => (event.kind === 'text' ? [event.text] : []))
    .map((text) =>
      [...text]
        .filter((c) => c.charCodeAt(0) > 2)
        .join('')
        .trim(),
    )
    .filter((text) => text !== '');
}

export function kindsOf(snapshot: LoopSnapshot): string[] {
  return snapshot.events.filter((event) => event.kind !== 'interrupt' && event.kind !== 'text').map((event) => event.kind);
}

export function answerKey(texts: string[], answers: Scenario['answers']): number | undefined {
  const asking = texts.filter((text) => text.endsWith('(y/n)?')).pop() ?? '';
  if (asking.includes('cast unlock')) return answers.spell ? KEY_Y : KEY_N;
  if (asking.includes('pick the lock')) return answers.pick ? KEY_Y : KEY_N;
  if (asking.includes('force the lock')) return answers.force ? KEY_Y : KEY_N;
  return undefined;
}

export const CROWBAR_SLOT = [11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128];
export const DATA_SLOTS_AT = 0x52;
export const DATA_SLOT_COUNT = 10;

export function scenarioRecord(base: Uint8Array, scenario: Scenario): Uint8Array {
  const record = base.slice();
  record[21] = scenario.strength;
  record[0x20] = scenario.points;
  record[0x4c] = scenario.castSkill;
  record[0x43] = scenario.pickSkill;
  record[0x30] = scenario.nightVision ? 1 : 0;
  if (scenario.lockpicks) record.set([9, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52);
  return record;
}

export function canonicalRoutines(loop: DungeonLoop): number[] {
  const cpu = loop.machine.cpu;
  const first = new Map<number, number>();
  const canon: number[] = [];
  for (let routine = 0; routine < ROUTINES; routine++) {
    const { segment, offset } = loop.machine.handler(routine);
    const at = cpu.physical(segment, offset);
    if (!first.has(at)) first.set(at, routine);
    canon.push(first.get(at)!);
  }
  return canon;
}

export function buildOracle(
  data: GameData,
  files: FileSource,
  site: DoorSite,
  scenario: Scenario,
  asked: number[],
  routines: number[] = [],
): DungeonLoop {
  const start = data.startParty.dos!;
  const lower = site.letter.toLowerCase();
  const index = site.letter.charCodeAt(0) - 65;
  const record = scenarioRecord(start.characters[0].record, scenario);
  const loop = new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: index,
    map: files.read(`dmap${lower}.src`).slice(0, 900),
    extras: files.read(`hardata${lower}.src`),
    settings: files.read(index === 0 ? 'ddata.src' : `ddat${lower}.src`),
    records: [record],
    header: start.header,
    random: scriptedRandom(scenario.draws, asked),
    files,
    entry: { columns: [site.fromColumn], rows: [site.fromRow], facing: [site.facing] },
  });
  const cpu = loop.machine.cpu;
  const entries = new Map<number, number>();
  for (let routine = 0; routine < ROUTINES; routine++) {
    const { segment, offset } = loop.machine.handler(routine);
    const at = cpu.physical(segment, offset);
    if (!entries.has(at)) entries.set(at, routine);
  }
  for (const [at, routine] of scenario.unstubbed ? [] : entries)
    cpu.hooks.set(at, () => {
      routines.push(routine);
    });
  loop.start();
  loop.snapshot();
  loop.press(KEY_A);
  loop.snapshot();
  cpu.write16(SEGMENT, 0x8bcc, scenario.light);
  cpu.write16(SEGMENT, 0x8bca, scenario.foxfire ? 1 : 0);
  scenario.unknown.forEach((value, k) => cpu.write8(SEGMENT, 0x8c54 + k, value));
  if (scenario.dataCrowbar)
    for (let slot = 0; slot < DATA_SLOT_COUNT; slot++)
      CROWBAR_SLOT.forEach((value, k) => cpu.write8(SEGMENT, DATA_SLOTS_AT + 8 * slot + k, value));
  routines.length = 0;
  return loop;
}

export function runOracle(data: GameData, files: FileSource, site: DoorSite, scenario: Scenario): Transcript {
  const asked: number[] = [];
  const routines: number[] = [];
  const loop = buildOracle(data, files, site, scenario, asked, routines);
  const steps: Step[] = [];
  let key: number | undefined = KEY_O;
  let fight = false;
  for (let k = 0; k < 12 && key !== undefined; k++) {
    loop.press(key);
    const snapshot = loop.snapshot();
    const texts = clean(snapshot);
    const kinds = kindsOf(snapshot);
    if (kinds.includes('battle')) fight = true;
    steps.push({ key, texts, kinds });
    key = answerKey(texts, scenario.answers);
  }
  const cpu = loop.machine.cpu;
  return {
    steps,
    tile: loop.machine.map()[site.row * GRID_SIZE + site.column] & 0x3f,
    points: loop.machine.record(0)[0x20],
    clock: [0, 1, 2, 3].map((k) => cpu.read8(SEGMENT, CLOCK_AT + k)),
    asked,
    fight,
    routines,
    canon: canonicalRoutines(loop),
  };
}
