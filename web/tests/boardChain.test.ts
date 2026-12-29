import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import type { Event } from '../src/game/dungeonMachine.ts';
import { FIGHT_LOOP } from '../src/game/dungeon/boardFight.ts';
import { fightSetup, finishBoardSetup, SETUP_BOARD_CALL, SETUP_ENTRY, type SetupEnvironment } from '../src/game/dungeon/fightSetup.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import {
  DS_BASE,
  KEY_Y,
  STEP_LIMIT,
  VIDEO_BASE,
  dataView,
  differs,
  fightPlaces,
  playFight,
  sparingDifference,
  tweakLoopEntry,
  type Fight,
  type Snap,
} from './harness/boardFights.ts';

const FULL = Boolean(process.env.WC_PARITY_FULL);
const FIGHTS = FULL ? 160 : 24;
const MALLOC = 0x21736;
const SECOND_ENTRY = 0x13008;
const LOADERS = [0x18e4e, 0x18f4d];
const PREPARATION = { segment: 0x12ae, offset: 0x454 };
const SECOND = { segment: 0x12ae, offset: 0x528 };
const PREPARATION_ARGUMENT = 0x82cf;
const SECOND_ARGUMENT = 0x82cb;
const DOS_INTERRUPT = 0x21;
const DOS_OPEN = 0x3d;
const STACK_WINDOW = 0x800;
const DUNGEONS = 12;

interface Mark extends Snap {
  bp: number;
  ret: [number, number];
  handle: number;
  allocations: number;
}

interface Trace {
  setup?: Mark;
  group: number;
  positions: number;
  preparation?: Mark;
  preparationExit?: Mark;
  second?: Mark;
  secondExit?: Mark;
  allocations: number[];
}

describe.skipIf(!findImages().dos)('the board preparation and the chain from the setup to the loop against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const files = { read: (name: string): Uint8Array => dos!.read(name) };
  const open = (name: string): Uint8Array | undefined => {
    try {
      return files.read(name);
    } catch {
      return undefined;
    }
  };
  const lifted = dos
    ? extractFunctions(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
        { preparation: PREPARATION, second: SECOND, loop: FIGHT_LOOP },
        LOADERS,
      )
    : undefined;

  const places = (letter: number): [number, number][] => fightPlaces(data!, dos!, letter);
  const letters = Array.from({ length: DUNGEONS }, (_, letter) => letter).filter(
    (letter) => letter === 0 || (dos && places(letter).length > 0),
  );

  const trace = (seed: number, letter: number): { fight: Fight; seen: Trace } => {
    const seen: Trace = { group: 0, positions: 0, allocations: [] };
    const fight = playFight(
      { dos: dos!, start: start!, exe: exe!, places },
      seed,
      true,
      ({ cpu, snap }) => {
        let handle = 4;
        const inner = cpu.interrupt;
        cpu.interrupt = (c, number) => {
          const call = c.r[0] >> 8;
          inner?.(c, number);
          if (number === DOS_INTERRUPT && call === DOS_OPEN && (c.flags & 1) === 0) handle = c.r[0];
        };
        const original = cpu.hooks.get(MALLOC);
        cpu.hooks.set(MALLOC, (c) => {
          original?.(c);
          seen.allocations.push(c.r[0]);
        });
        const mark = (): Mark => {
          const sp = cpu.r[4];
          const ss = cpu.s[2];
          return {
            ...snap(sp),
            bp: cpu.r[5],
            ret: [cpu.read16(ss, sp), cpu.read16(ss, sp + 2)],
            handle,
            allocations: seen.allocations.length,
          };
        };
        cpu.landings.set(SETUP_ENTRY.segment * 16 + SETUP_ENTRY.offset, (c) => {
          seen.setup = mark();
          seen.group = c.read16(c.s[2], c.r[4] + 4);
          seen.positions = c.read16(c.s[2], c.r[4] + 6);
        });
        cpu.landings.set(SETUP_BOARD_CALL, (c) => {
          seen.preparation = mark();
          const [ip, segment] = seen.preparation.ret;
          c.landings.set(segment * 16 + ip, () => {
            seen.preparationExit = mark();
          });
        });
        cpu.landings.set(SECOND_ENTRY, (c) => {
          seen.second = mark();
          const [ip, segment] = seen.second.ret;
          c.landings.set(segment * 16 + ip, () => {
            seen.secondExit = mark();
          });
        });
      },
      letter,
    );
    return { fight, seen };
  };

  it('lifts the preparation, the second function and the loop together', () => {
    expect(lifted!.failures).toEqual({});
    expect(Object.keys(lifted!.script.entries).sort()).toEqual(['loop', 'preparation', 'second']);
  }, 600_000);

  interface Tally {
    fights: number;
    traced: number;
    prepared: number;
    seconds: number;
    chained: number;
    declined: number;
    parties: Set<number>;
    letters: Set<number>;
    outcomes: Map<string, number>;
    reasons: Map<string, number>;
    draws: number;
    keys: number;
    opens: number;
    mismatches: string[];
  }

  const newTally = (): Tally => ({
    fights: 0,
    traced: 0,
    prepared: 0,
    seconds: 0,
    chained: 0,
    declined: 0,
    parties: new Set<number>(),
    letters: new Set<number>(),
    outcomes: new Map<string, number>(),
    reasons: new Map<string, number>(),
    draws: 0,
    keys: 0,
    opens: 0,
    mismatches: [],
  });

  const count = (map: Map<string, number>, key: string): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const isolated = (seed: number, fight: Fight, seen: Trace, tally: Tally): void => {
    const { mismatches } = tally;
    const pairs = [
      ['preparation', seen.preparation, seen.preparationExit, PREPARATION_ARGUMENT],
      ['second', seen.second, seen.secondExit, SECOND_ARGUMENT],
    ] as const;
    for (const [which, entry, exit, argument] of pairs) {
      if (!entry || !exit) continue;
      const copy = entry.memory.slice();
      const log: Event[] = [];
      const taken = fight.draws.slice(entry.draws, exit.draws);
      const keys = fight.keys.slice(entry.keys, exit.keys);
      let drawn = 0;
      let pressed = 0;
      const dosFiles = new DosFiles(files, entry.handle + 1);
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase: entry.stack,
        stepLimit: STEP_LIMIT,
        events: log,
        random: (most) => {
          const [asked, value] = taken[drawn++] ?? [-1, 0];
          if (asked !== most) mismatches.push(`seed ${seed} ${which}: draw ${drawn} asked for ${most} against ${asked}`);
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
        dos: dosFiles,
      };
      try {
        new Runner(lifted!.script, host).run(which, [argument], entry.sp, entry.bp, entry.ret);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        tally.declined++;
        count(tally.reasons, `${which}: ${error.message}`);
        continue;
      }
      if (which === 'preparation') tally.prepared++;
      else tally.seconds++;
      const where = sparingDifference(exit.memory, copy, exit.sp + exit.stack, STACK_WINDOW);
      if (where >= 0)
        mismatches.push(
          `seed ${seed} ${which}: memory differs at 0x${where.toString(16)} (program ${exit.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
        );
      const expected = fight.events.slice(entry.events, exit.events).filter((_, k) => !fight.waits.has(entry.events + k));
      if (JSON.stringify(log) !== JSON.stringify(expected))
        mismatches.push(`seed ${seed} ${which}: events differ (${log.length} against ${expected.length})`);
      if (drawn !== taken.length) mismatches.push(`seed ${seed} ${which}: ${drawn} draws against ${taken.length}`);
      if (pressed !== keys.length) mismatches.push(`seed ${seed} ${which}: ${pressed} keys against ${keys.length}`);
      tally.draws += taken.length;
      tally.keys += keys.length;
    }
  };

  const chain = (seed: number, fight: Fight, seen: Trace, tally: Tally): void => {
    const { mismatches } = tally;
    const { setup, preparation, preparationExit, second, secondExit, group, positions } = seen;
    const sample = fight.sample;
    if (!setup || !preparation || !preparationExit || !second || !secondExit || !sample || !sample.exit) return;
    const { entry, exit } = sample;
    tally.traced++;
    const copy = setup.memory.slice();
    const log: Event[] = [];
    const taken = fight.draws.slice(setup.draws, exit.draws);
    const keys = fight.keys.slice(preparation.keys, exit.keys);
    let drawn = 0;
    let pressed = 0;
    let allocated = setup.allocations;
    const dosFiles = new DosFiles(files, preparation.handle);
    const random = (most: number): number => {
      const [asked, value] = taken[drawn++] ?? [-1, 0];
      if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
      return value;
    };
    const setupKeys = fight.keys.slice(setup.keys, preparation.keys - 1);
    let setupPressed = 0;
    const env: SetupEnvironment = Object.assign(dataView(copy), {
      emit: (event: Event) => {
        log.push(event);
      },
      key: () => setupKeys[setupPressed++] ?? 0,
      random,
      ask: () => false,
      allocate: () => seen.allocations[allocated++] ?? 0,
      files: {
        open: (name: string) => {
          dosFiles.reserve();
          return open(name);
        },
      },
    });
    const host: Host = {
      memory: copy,
      base: DS_BASE,
      stackBase: setup.stack,
      stepLimit: STEP_LIMIT,
      events: log,
      random,
      ask: () => {
        const key = keys[pressed++] ?? 0;
        return key === KEY_Y || key === (KEY_Y & ~0x20);
      },
      key: () => keys[pressed++] ?? 0,
      paint: (offset, value) => {
        copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
      },
      dos: dosFiles,
    };
    const runner = new Runner(lifted!.script, host);
    const check = (label: string, mark: Snap): boolean => {
      const where = sparingDifference(mark.memory, copy, mark.sp + mark.stack, STACK_WINDOW);
      if (where < 0) return true;
      mismatches.push(
        `seed ${seed} ${label}: memory differs at 0x${where.toString(16)} (entry ${preparation.memory[DS_BASE + where]}, program ${mark.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
      );
      return false;
    };
    try {
      const done = fightSetup(env, group, positions);
      if (!done.board) {
        mismatches.push(`seed ${seed}: the setup did not reach the board`);
        return;
      }
      pressed = 0;
      setupPressed = 0;
      void setupPressed;
      if (!check('after the setup', preparation)) return;
      runner.run('preparation', [PREPARATION_ARGUMENT], preparation.sp, preparation.bp, preparation.ret);
      if (!check('after the preparation', preparationExit)) return;
      runner.run('second', [SECOND_ARGUMENT], second.sp, second.bp, second.ret);
      if (!check('after the second function', secondExit)) return;
      finishBoardSetup(env);
      tweakLoopEntry(copy, fight.plan);
      const where = differs(entry.memory, copy, entry.sp + entry.stack);
      if (where >= 0) {
        mismatches.push(
          `seed ${seed} at the loop entry: memory differs at 0x${where.toString(16)} (program ${entry.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
        );
        return;
      }
      runner.run('loop', [], entry.sp, sample.bp, sample.ret);
    } catch (error) {
      if (!(error instanceof ScriptError)) throw error;
      tally.declined++;
      count(tally.reasons, error.message);
      return;
    }
    tally.chained++;
    tally.parties.add(fight.characters);
    count(tally.outcomes, fight.outcome);
    const where = differs(exit.memory, copy, exit.sp + exit.stack);
    if (where >= 0)
      mismatches.push(
        `seed ${seed} at the loop return: memory differs at 0x${where.toString(16)} (program ${exit.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
      );
    const expected = fight.events.slice(setup.events, exit.events).filter((_, k) => !fight.waits.has(setup.events + k));
    if (JSON.stringify(log) !== JSON.stringify(expected)) {
      let at = 0;
      while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
      mismatches.push(
        `seed ${seed}: events differ (${log.length} against ${expected.length}) from ${at}: engine ${JSON.stringify(log[at])?.slice(0, 150)} program ${JSON.stringify(expected[at])?.slice(0, 150)}`,
      );
    }
    if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
    if (pressed < keys.length - 1 && fight.keys.length > 0) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
    tally.draws += taken.length;
    tally.keys += keys.length;
  };

  it('prepares like the program from real snapshots, and chains the setup, the preparation and the loop', () => {
    const tally = newTally();
    for (let seed = 1; seed <= FIGHTS && tally.mismatches.length < 8; seed++) {
      const letter = letters[seed % letters.length];
      const { fight, seen } = trace(seed, letter);
      tally.fights++;
      if (!seen.setup || !seen.preparation) continue;
      tally.letters.add(letter);
      isolated(seed, fight, seen, tally);
      chain(seed, fight, seen, tally);
    }
    console.log(
      `board chain: ${tally.fights} fights, ${tally.traced} traced to the loop return, preparation ${tally.prepared}, second ${tally.seconds}, chained ${tally.chained}, declined ${tally.declined}, parties ${[...tally.parties].sort().join(',')}, dungeons ${[...tally.letters].sort((a, b) => a - b).join(',')}, ${tally.draws} draws, ${tally.keys} keys, outcomes ${JSON.stringify([...tally.outcomes])}, reasons ${JSON.stringify([...tally.reasons])}`,
    );
    expect(tally.mismatches).toEqual([]);
    expect(tally.prepared).toBeGreaterThan(0);
    expect(tally.chained).toBeGreaterThan(0);
  }, 3_600_000);
});
