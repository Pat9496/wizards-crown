import type { Clock } from '../../src/game/clock.ts';
import type { GameData } from '../../src/game/model.ts';
import type { FileSource } from '../../src/game/dosEnvironment.ts';
import {
  COLUMN_BYTE,
  FACING_BYTE,
  IN_USE_BYTE,
  LIFE_BYTE,
  ROW_BYTE,
  STATUS_BYTE,
  MOVEMENT_TEXTS,
  press,
  type MovementEvent,
  type MovementState,
} from '../../src/game/dungeon/movement.ts';
import { buildWalk, SEGMENT, seeded, type WalkFrame, type WalkOracle, type WalkSetup } from './dungeonOracle.ts';

export interface Tally {
  cases: number;
  presses: number;
  mismatches: string[];
  covered: Record<string, number>;
}

export function fresh(): Tally {
  return { cases: 0, presses: 0, mismatches: [], covered: {} };
}

export function text(values: ArrayLike<number>): string {
  return Array.from(values).join(',');
}

export function same(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let k = 0; k < a.length; k++) if (a[k] !== b[k]) return false;
  return true;
}

export function draws(next: (most: number) => number): number[] {
  return [next(120), next(120), next(120), next(120)];
}

export function leadOf(oracle: WalkOracle): number {
  const cpu = oracle.loop.machine.cpu;
  return cpu.memory[cpu.physical(SEGMENT, 0x8b36)];
}

export function engineTexts(events: MovementEvent[]): string[] {
  return events.flatMap((event) => (event.kind === 'text' ? [event.text.trim()] : []));
}

export function clockOf(frame: WalkFrame): Clock {
  return { minutes: frame.clock[0], hours: frame.clock[1], day: frame.clock[2], epoch: frame.clock[3] };
}

export function worldOf(data: GameData, oracle: WalkOracle, letter: number, frame: WalkFrame): MovementState {
  return {
    world: {
      dungeon: letter,
      tiles: frame.tiles.slice(),
      extras: data.dungeons[letter].extras.dos!,
      settings: oracle.loop.settings().slice(),
    },
    records: frame.records.map((record) => record.slice()),
    active: frame.active,
    trail: frame.trail.slice(),
    light: { word: frame.light.word, foxfire: frame.light.foxfire, unknown: [...frame.light.unknown] },
    clock: clockOf(frame),
    dialog: undefined,
    passageLead: leadOf(oracle),
  };
}

export function check(
  oracle: WalkOracle,
  before: WalkFrame,
  state: MovementState,
  key: number,
  list: number[],
  tally: Tally,
  label: string,
  extra?: (step: { state: MovementState; events: MovementEvent[] }, after: WalkFrame, problems: string[]) => void,
): [WalkFrame, MovementState] {
  const asked: number[] = [];
  let next = 0;
  const step = press(state, key, (most) => {
    asked.push(most);
    return (list[next++] ?? 0) % (most + 1);
  });
  const after = oracle.press(key, list);
  tally.presses++;
  const problems: string[] = [];
  if (step.state.active !== after.active) problems.push(`active ${step.state.active} oracle ${after.active}`);
  step.state.records.forEach((record, k) => {
    const pick = (r: Uint8Array): number[] => [
      r[COLUMN_BYTE],
      r[ROW_BYTE],
      r[FACING_BYTE],
      r[LIFE_BYTE],
      r[STATUS_BYTE],
      r[IN_USE_BYTE],
      r[0x20],
      r[0x30],
    ];
    const got = pick(record);
    const want = pick(after.records[k]);
    if (!same(got, want)) problems.push(`character ${k} engine ${text(got)} oracle ${text(want)}`);
  });
  if (!same(step.state.world.tiles, after.tiles)) problems.push('map flags');
  if (!same(step.state.world.settings.slice(0, after.settings.length), after.settings)) problems.push('area bytes');
  if (!same(step.state.trail, after.trail)) {
    const at = after.trail.findIndex((value, k) => value !== step.state.trail[k]);
    problems.push(
      `trail at ${at} engine ${step.state.trail[at]} oracle ${after.trail[at]} before ${before.trail.slice(0, 6).join(',')} engine ${step.state.trail.slice(0, 6).join(',')} oracle ${after.trail.slice(0, 6).join(',')}`,
    );
  }
  const expected = step.state.clock
    ? [step.state.clock.minutes, step.state.clock.hours, step.state.clock.day, step.state.clock.epoch]
    : before.clock;
  if (!same(after.clock, expected)) problems.push(`clock engine ${text(expected)} oracle ${text(before.clock)} to ${text(after.clock)}`);
  if (step.state.light && step.state.light.word !== after.light.word)
    problems.push(`light engine ${step.state.light.word} oracle ${after.light.word}`);
  if (step.state.light && step.state.light.foxfire !== after.light.foxfire)
    problems.push(`foxfire engine ${step.state.light.foxfire} oracle ${after.light.foxfire}`);
  if ((step.state.passageLead ?? 0) !== leadOf(oracle))
    problems.push(`lead byte engine ${step.state.passageLead ?? 0} oracle ${leadOf(oracle)}`);
  const routines = step.events.flatMap((event) => (event.kind === 'routine' ? [oracle.canon[event.routine]] : []));
  if (!same(routines, after.routines)) problems.push(`routines engine ${text(routines)} oracle ${text(after.routines)}`);
  const mine = engineTexts(step.events);
  if (JSON.stringify(mine) !== JSON.stringify(after.texts))
    problems.push(`texts engine ${JSON.stringify(mine)} oracle ${JSON.stringify(after.texts)}`);
  if (!same(asked, after.asked)) problems.push(`draws engine ${text(asked)} oracle ${text(after.asked)}`);
  extra?.(step, after, problems);
  if (problems.length > 0 && tally.mismatches.length < 40) tally.mismatches.push(`${label} key ${key}: ${problems.join('; ')}`);
  else if (problems.length > 0) tally.mismatches.push('');
  return [
    after,
    {
      ...step.state,
      records: after.records.map((record) => record.slice()),
      active: after.active,
      trail: after.trail.slice(),
      light: { word: after.light.word, foxfire: after.light.foxfire, unknown: [...after.light.unknown] },
      clock: clockOf(after),
      passageLead: leadOf(oracle),
    },
  ];
}

const UNPORTED_KEY = 0x66;

export function sequence(data: GameData, files: FileSource, setup: WalkSetup, keys: number[], tally: Tally, label: string, seed = 1): void {
  const oracle = buildWalk(data, files, setup);
  const next = seeded();
  for (let k = 0; k < seed; k++) next(1);
  let before = oracle.frame();
  let state = worldOf(data, oracle, setup.letter, before);
  tally.cases++;
  keys.forEach((key, k) => {
    if (!state.dialog && (key | 0x20) === UNPORTED_KEY) {
      oracle.press(key, draws(next));
      before = oracle.frame();
      state = worldOf(data, oracle, setup.letter, before);
      tally.covered['unported key, state taken from the program'] = (tally.covered['unported key, state taken from the program'] ?? 0) + 1;
      return;
    }
    [before, state] = check(
      oracle,
      before,
      state,
      key,
      draws(next),
      tally,
      `${label} #${k} after ${String.fromCharCode(...keys.slice(Math.max(0, k - 14), k + 1))}`,
    );
  });
}

export { MOVEMENT_TEXTS };
