import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { answerDoor, beginOpen, type DoorEvent, type DoorState, type DoorWorld } from '../src/game/dungeon/doors.ts';
import {
  DEFAULT_SCENARIO,
  doorSites,
  runOracle,
  scenarioRecord,
  scriptedRandom,
  type DoorSite,
  type Scenario,
  type Transcript,
} from './harness/dungeonOracle.ts';

const images = findImages();
const dos = images.dos;
const SCREEN = /^(Visibility:|Type order|good$|poor$|[A-Z][A-Z' ]+ OF [A-Z ]+$)/;

interface Outcome {
  texts: string[][];
  asked: number[];
  points: number;
  clock: number[];
  routines: number[];
}

function cut(texts: string[]): string[] {
  const at = texts.findIndex((text) => SCREEN.test(text));
  return at < 0 ? texts : texts.slice(0, at);
}

function oracleOutcome(transcript: Transcript): Outcome {
  return {
    texts: transcript.steps.map((step) => cut(step.texts)),
    asked: transcript.asked,
    points: transcript.points,
    clock: transcript.clock,
    routines: transcript.routines,
  };
}

function engineOutcome(
  data: ReturnType<typeof loadGameData>,
  world: DoorWorld,
  site: DoorSite,
  scenario: Scenario,
  canon: number[],
): Outcome {
  const start = data.startParty.dos!;
  const record = scenarioRecord(start.characters[0].record, scenario);
  const asked: number[] = [];
  const random = scriptedRandom(scenario.draws, asked);
  const dataSlots = new Uint8Array(0x52 + 80);
  if (scenario.dataCrowbar)
    for (let slot = 0; slot < 10; slot++) dataSlots.set([11, 0xff, 0xff, 0xff, 0xff, 0xff, 1, 128], 0x52 + 8 * slot);
  let step = beginOpen(
    world,
    {
      records: [record],
      active: 0,
      leader: 0,
      clock: { minutes: start.header[2], hours: start.header[3], day: start.header[4], epoch: start.header[5] },
      light: { word: scenario.light, foxfire: scenario.foxfire, unknown: scenario.unknown },
      dataSlots,
    },
    site.column,
    site.row,
  )!;
  const texts: string[][] = [];
  const routines: number[] = [];
  const take = (events: DoorEvent[]) => {
    texts.push(events.flatMap((event) => (event.kind === 'text' ? [event.text.replace(/\s+/g, ' ').trim()] : [])));
    for (const event of events) if (event.kind === 'routine') routines.push(canon[event.routine]);
  };
  take(step.events);
  let state: DoorState = step.state;
  for (let k = 0; k < 12 && state.asking; k++) {
    step = answerDoor(state, scenario.answers[state.asking], random);
    state = step.state;
    take(step.events);
  }
  const clock = state.clock;
  return { texts, asked, points: state.records[0][0x20], clock: [clock.minutes, clock.hours, clock.day, clock.epoch], routines };
}

function normalise(texts: string[][]): string[][] {
  return texts.map((step) => step.map((text) => text.replace(/\s+/g, ' ').trim()));
}

function compare(oracle: Outcome, engine: Outcome): string | undefined {
  const o = normalise(oracle.texts);
  const e = normalise(engine.texts);
  if (JSON.stringify(o.slice(0, e.length)) !== JSON.stringify(e)) return `texts oracle ${JSON.stringify(o)} engine ${JSON.stringify(e)}`;
  if (JSON.stringify(oracle.asked) !== JSON.stringify(engine.asked))
    return `asked oracle ${JSON.stringify(oracle.asked)} engine ${JSON.stringify(engine.asked)}`;
  if (oracle.points !== engine.points) return `points oracle ${oracle.points} engine ${engine.points}`;
  if (JSON.stringify(oracle.clock) !== JSON.stringify(engine.clock))
    return `clock oracle ${JSON.stringify(oracle.clock)} engine ${JSON.stringify(engine.clock)}`;
  if (JSON.stringify(oracle.routines) !== JSON.stringify(engine.routines))
    return `routines oracle ${JSON.stringify(oracle.routines)} engine ${JSON.stringify(engine.routines)}`;
  return undefined;
}

function scenarios(site: DoorSite): [string, Partial<Scenario>][] {
  const d = site.difficulty;
  const cases: [string, Partial<Scenario>][] = [['plain', {}]];
  if (site.kind !== 6 || d === 0) return cases;
  const pick = { lockpicks: true, pickSkill: 201, answers: { spell: false, pick: true, force: false } };
  const spell = { points: 3, castSkill: 255, answers: { spell: true, pick: false, force: false } };
  cases.push(
    ['force fails', { draws: [d - 1] }],
    ['force opens', { draws: [d] }],
    ['pick lit fails', { ...pick, draws: [d - 1] }],
    ['pick lit opens', { ...pick, draws: [d] }],
    ['pick dark fails', { ...pick, light: 0, draws: [d - 1] }],
    ['pick dark opens', { ...pick, light: 0, draws: [d] }],
    ['spell opens', { ...spell, draws: [d - 1] }],
    ['spell fails then asks again', { ...spell, draws: [Math.max(d - 2, 0)] }],
  );
  return cases;
}

const EXTRAS: [string, Partial<Scenario>][] = [
  [
    'spell then pick then force chain',
    { points: 1, castSkill: 1, pickSkill: 50, lockpicks: true, answers: { spell: true, pick: true, force: true }, draws: [0, 0, 1] },
  ],
  ['declines all', { points: 2, castSkill: 100, pickSkill: 50, lockpicks: true, answers: { spell: false, pick: false, force: false } }],
  ['pick without picks', { pickSkill: 90, answers: { spell: false, pick: true, force: true }, draws: [1] }],
  [
    'skip spell take pick',
    { points: 2, castSkill: 100, pickSkill: 90, lockpicks: true, answers: { spell: false, pick: true, force: true }, draws: [5] },
  ],
  ['strength zero', { strength: 0, answers: { spell: false, pick: false, force: true } }],
  ['crowbar', { strength: 60, dataCrowbar: true, draws: [200] }],
  ['no crowbar', { strength: 60, draws: [200] }],
  ['spell skill zero', { points: 2, castSkill: 0, answers: { spell: true, pick: false, force: true }, draws: [0, 0] }],
  ['pick skill one dark', { pickSkill: 1, lockpicks: true, light: 0, answers: { spell: false, pick: true, force: true }, draws: [0, 3] }],
  [
    'dark night vision',
    { pickSkill: 200, lockpicks: true, light: 0, nightVision: true, answers: { spell: false, pick: true, force: true }, draws: [60] },
  ],
  [
    'dark foxfire',
    { pickSkill: 200, lockpicks: true, light: 0, foxfire: true, answers: { spell: false, pick: true, force: true }, draws: [60] },
  ],
  [
    'dark unknown byte',
    {
      pickSkill: 200,
      lockpicks: true,
      light: 0,
      unknown: [0, 0, 0, 3, 0, 0, 0, 0],
      answers: { spell: false, pick: true, force: true },
      draws: [60],
    },
  ],
  ['dark odd skill', { pickSkill: 201, lockpicks: true, light: 0, answers: { spell: false, pick: true, force: true }, draws: [100] }],
  ['fight lit low', { light: 1, draws: [0, 0] }],
  ['fight lit edge below', { light: 1, draws: [0, 9] }],
  ['fight lit edge', { light: 1, draws: [0, 10] }],
  ['fight dark edge below', { light: 0, draws: [0, 19] }],
  ['fight dark edge', { light: 0, draws: [0, 20] }],
];

function fuzz(seed: number): Partial<Scenario> {
  const next = scriptedRandom([], []);
  for (let k = 0; k < seed; k++) next(255);
  const bool = () => next(1) === 1;
  return {
    strength: next(255),
    points: next(3),
    castSkill: next(255),
    pickSkill: next(255),
    lockpicks: bool(),
    light: next(1),
    foxfire: next(3) === 0,
    nightVision: next(3) === 0,
    answers: { spell: bool(), pick: bool(), force: bool() },
    draws: [next(255), next(255), next(255), next(255), next(255)],
  };
}

describe.skipIf(!dos)('door parity against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);
  const sites = doorSites(data, files);
  const worlds = new Map<string, DoorWorld>();
  const world = (letter: string): DoorWorld => {
    let found = worlds.get(letter);
    if (!found) {
      const index = letter.charCodeAt(0) - 65;
      found = {
        dungeon: index,
        tiles: files.read(`dmap${letter.toLowerCase()}.src`),
        extras: data.dungeons[index].extras.dos!,
        settings: data.dungeons[index].settings.dos!,
      };
      worlds.set(letter, found);
    }
    return found;
  };
  const run = (site: DoorSite, name: string, partial: Partial<Scenario>): string | undefined => {
    const scenario = { ...DEFAULT_SCENARIO, ...partial };
    const transcript = runOracle(data, files, site, scenario);
    const mismatch = compare(oracleOutcome(transcript), engineOutcome(data, world(site.letter), site, scenario, transcript.canon));
    return mismatch ? `${site.letter} ${site.column},${site.row} d=${site.difficulty} ${name}: ${mismatch}` : undefined;
  };

  it('finds every door of the twelve dungeons', () => {
    expect(sites.length).toBe(141);
  });

  it('matches the DOS program on every door and lock case', () => {
    const failures: string[] = [];
    let count = 0;
    for (const site of sites)
      for (const [name, partial] of scenarios(site)) {
        count++;
        const failure = run(site, name, partial);
        if (failure) failures.push(failure);
      }
    console.log(`door cases ${count}, mismatches ${failures.length}`);
    expect(failures).toEqual([]);
  }, 1_800_000);

  it('matches the DOS program on edge cases and the failure fight', () => {
    const failures: string[] = [];
    let count = 0;
    const locked = sites.filter((site) => site.kind === 6 && site.difficulty > 1);
    const perDungeon = new Map<string, DoorSite>();
    for (const site of locked) if (!perDungeon.has(site.letter)) perDungeon.set(site.letter, site);
    for (const site of perDungeon.values())
      for (const [name, partial] of EXTRAS) {
        count++;
        const failure = run(site, name, partial);
        if (failure) failures.push(failure);
      }
    console.log(`edge cases ${count}, mismatches ${failures.length}`);
    expect(failures).toEqual([]);
  }, 1_800_000);

  it('matches the DOS program on seeded random parties', () => {
    const failures: string[] = [];
    let count = 0;
    for (const site of sites)
      for (let seed = 1; seed <= 3; seed++) {
        count++;
        const failure = run(site, `fuzz ${seed}`, fuzz(site.column * 31 + site.row * 7 + seed));
        if (failure) failures.push(failure);
      }
    console.log(`random cases ${count}, mismatches ${failures.length}`);
    expect(failures).toEqual([]);
  }, 1_800_000);
});
