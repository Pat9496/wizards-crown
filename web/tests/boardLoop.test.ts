import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import type { Event } from '../src/game/dungeonMachine.ts';
import { liftBoardLoop, runBoardLoop, type BoardLoopScripts } from '../src/game/dungeon/boardFight.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';
import {
  DS_BASE,
  FIGHT_CASES,
  FORCING,
  FULL,
  KEY_Y,
  NATURAL_FIGHTS,
  STEP_LIMIT,
  VIDEO_BASE,
  differs,
  playFight,
  type Fight,
} from './harness/boardFights.ts';

describe.skipIf(!findImages().dos)('the whole board fight loop against the DOS program, inside the dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const lifted: BoardLoopScripts | undefined = dos
    ? liftBoardLoop(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;
  const context = { dos: dos!, start: start!, exe: exe! };
  const fight = (seed: number, natural = false) => playFight(context, seed, natural);

  it('lifts the fight loop', () => {
    expect(lifted!.failures).toEqual({});
  }, 600_000);

  interface Tally {
    fights: number;
    started: number;
    finished: number;
    returned: number;
    declined: number;
    parties: Set<number>;
    draws: number;
    keys: number;
    texts: number;
    keysPressed: number;
    outcomes: Map<string, number>;
    reasons: Map<string, number>;
    started_by: Map<string, number>;
    visits: Map<string, number>;
    exits: Map<string, number>;
    modes: Map<string, number>;
    mismatches: string[];
  }

  const newTally = (): Tally => ({
    fights: 0,
    started: 0,
    finished: 0,
    returned: 0,
    declined: 0,
    parties: new Set<number>(),
    draws: 0,
    keys: 0,
    texts: 0,
    keysPressed: 0,
    outcomes: new Map<string, number>(),
    reasons: new Map<string, number>(),
    started_by: new Map<string, number>(),
    visits: new Map<string, number>(),
    exits: new Map<string, number>(),
    modes: new Map<string, number>(),
    mismatches: [],
  });

  const count = (map: Map<string, number>, key: string): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const compare = (seed: number, result: Fight, tally: Tally): void => {
    const { mismatches } = tally;
    tally.fights++;
    if (result.natural) count(tally.modes, `${result.mode}: ${result.outcome}`);
    if (!result.sample) return;
    tally.started++;
    for (const [name, times] of Object.entries(result.visits)) tally.visits.set(name, (tally.visits.get(name) ?? 0) + times);
    count(tally.started_by, result.natural ? 'natural' : FORCING[result.forced]);
    const { entry, exit } = result.sample;
    if (exit === undefined) return;
    tally.finished++;
    count(tally.exits, `${result.outcome}: ${result.exitPath}`);
    const copy = entry.memory.slice();
    const log: Event[] = [];
    const taken = result.draws.slice(entry.draws, exit.draws);
    const keys = result.keys.slice(entry.keys, exit.keys);
    let drawn = 0;
    let pressed = 0;
    const host: Host = {
      memory: copy,
      base: DS_BASE,
      stackBase: entry.stack,
      stepLimit: STEP_LIMIT,
      events: log,
      random: (most) => {
        const [asked, value] = taken[drawn++] ?? [-1, 0];
        if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
        return value;
      },
      ask: () => {
        const key = keys[pressed++] ?? 0;
        return key === KEY_Y || key === (KEY_Y & ~0x20);
      },
      key: () => keys[pressed++] ?? 0,
      paint: (offset, value) => {
        copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
      },
      randomItem: () => {
        throw new ScriptError('A random item is left to the host');
      },
    };
    try {
      runBoardLoop(lifted!, host, entry.sp, result.sample.bp, result.sample.ret);
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      tally.declined++;
      count(tally.reasons, error.message);
      return;
    }
    tally.returned++;
    tally.parties.add(result.characters);
    tally.draws += taken.length;
    tally.keys += keys.length;
    count(tally.outcomes, result.natural ? result.outcome : `${FORCING[result.forced]}, ${keys.length > 0 ? 'with keys' : 'no keys read'}`);
    const expected = result.events.slice(entry.events, exit.events).filter((_, k) => !result.waits.has(entry.events + k));
    const where = differs(exit.memory, copy, exit.sp + exit.stack);
    if (where >= 0)
      mismatches.push(
        `seed ${seed}: memory differs at 0x${where.toString(16)} (program ${exit.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
      );
    if (JSON.stringify(log) !== JSON.stringify(expected)) {
      let at = 0;
      while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
      mismatches.push(
        `seed ${seed}: events differ at ${at} of ${log.length}/${expected.length}: engine ${JSON.stringify(log[at])} program ${JSON.stringify(expected[at])}`,
      );
    }
    if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
    if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
    tally.texts += log.filter((event) => event.kind === 'text').length;
  };

  const report = (label: string, tally: Tally): void => {
    console.log(
      `${label}: ${tally.fights} played, ${tally.started} reached the loop, ${tally.finished} finished, ${tally.returned} returned in the engine, ${tally.declined} declined, parties ${[...tally.parties].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, reached the loop by mode ${JSON.stringify([...tally.started_by])}, finished by outcome ${JSON.stringify([...tally.outcomes])}, visits ${JSON.stringify([...tally.visits])}, exits ${JSON.stringify([...tally.exits])}, modes ${JSON.stringify([...tally.modes].sort())}, reasons ${JSON.stringify([...tally.reasons])}`,
    );
  };

  it('plays whole board fights like the engine, from the state at the loop entry to its return', () => {
    const tally = newTally();
    for (let seed = 1; seed <= FIGHT_CASES && tally.mismatches.length < 8; seed++) compare(seed, fight(seed), tally);
    report('board fights, random keys', tally);
    expect(tally.mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
  }, 3_600_000);

  it('plays natural board fights to a win or a loss like the engine', () => {
    const tally = newTally();
    for (let seed = 1; seed <= NATURAL_FIGHTS && tally.mismatches.length < 8; seed++) compare(seed, fight(seed, true), tally);
    report('natural board fights', tally);
    expect(tally.mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
    expect(tally.declined).toBe(0);
    if (FULL) for (const outcome of ['won', 'lost', 'fled']) expect(tally.outcomes.get(outcome) ?? 0).toBeGreaterThanOrEqual(10);
  }, 3_600_000);
});
