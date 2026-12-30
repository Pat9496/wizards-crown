import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import type { Event } from '../src/game/dungeonMachine.ts';
import { FIGHT_LOOP } from '../src/game/dungeon/boardFight.ts';
import { CAMP_ENTRIES, runCamp, type CampScripts } from '../src/game/dungeon/fightCamp.ts';
import { fightSetup, finishBoardSetup, SETUP_BOARD_CALL, SETUP_ENTRY, type SetupEnvironment } from '../src/game/dungeon/fightSetup.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { NeedKeys, Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import {
  DS_BASE,
  FULL,
  IN_DUNGEON,
  KEY_A,
  KEY_N,
  KEY_X,
  KEY_Y,
  STEP_LIMIT,
  VIDEO_BASE,
  dataView,
  differs,
  fightPlaces,
  playFight,
  sequence,
  sparingDifference,
  tweakLoopEntry,
  type Fight,
} from './harness/boardFights.ts';

const FIGHTS = FULL ? 160 : 24;
const BOARD_KEYS = 4000;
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
const FATAL = 'Fatal error';
const DUNGEONS = 12;
const LOSS_FLAG = 0x6df3;
const CAMP_ENTRY = 0x15ce6;
const GLUE_FLAG = 0x6df1;
const GLUE_DONE = 0x8bba;
const GLUE_LOST = 0x7311;
const CASE_BIT = 0x20;
const KEY_RETURN = 0x0d;
const KEY_ESCAPE = 0x1b;
const KEY_ONE = 0x31;
const CAMP_KEYS = [
  KEY_X,
  KEY_X,
  KEY_Y,
  KEY_Y,
  KEY_N,
  0x73,
  0x63,
  0x68,
  0x70,
  0x75,
  0x6d,
  0x74,
  0x76,
  KEY_RETURN,
  0x1b,
  0x31,
  0x32,
  0x33,
  0x34,
  0x35,
  0x36,
];
const POST_STEPS = [
  ['rename', 0x18cdc],
  ['reload', 0x189bd],
  ['party', 0x18d49],
  ['leader', 0x10355],
] as const;
const POST_TARGETS = {
  rename: { segment: 0x1893, offset: 0x18cdc - 0x18930 },
  reload: { segment: 0x1893, offset: 0x189bd - 0x18930 },
  party: { segment: 0x1893, offset: 0x18d49 - 0x18930 },
};

interface Mark {
  memory: Uint8Array;
  sp: number;
  bp: number;
  stack: number;
  ret: [number, number];
  events: number;
  draws: number;
  keys: number;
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
  camp?: Mark;
  exit?: Mark;
  post: Record<string, { entry: Mark; exit?: Mark }>;
  allocations: number[];
  crashed: boolean;
}

describe.skipIf(!findImages().dos)('the chain from the setup through the board fight to the camp function against the DOS program', () => {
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
        { preparation: PREPARATION, second: SECOND, loop: FIGHT_LOOP, camp: CAMP_ENTRIES.camp, ...POST_TARGETS },
        [...POST_STEPS.slice(0, 2).map(([, address]) => address), ...LOADERS],
      )
    : undefined;

  const places = (letter: number): [number, number][] => fightPlaces(data!, dos!, letter);
  const letters = Array.from({ length: DUNGEONS }, (_, letter) => letter).filter(
    (letter) => letter === 0 || (dos && places(letter).length > 0),
  );

  const campKeys = (seed: number): number[] => {
    const next = sequence(seed * 131 + 9);
    const keys: number[] = [];
    for (let k = 0; k < 60; k++) keys.push(next() % 9 === 0 ? next() & 0xff : CAMP_KEYS[next() % CAMP_KEYS.length]);
    return keys;
  };

  const trace = (seed: number, letter: number): { fight: Fight; seen: Trace } => {
    const seen: Trace = { group: 0, positions: 0, allocations: [], post: {}, crashed: false };
    const fight = playFight(
      { dos: dos!, start: start!, exe: exe!, places, keys: BOARD_KEYS },
      seed,
      true,
      ({ cpu, loop, draws, plan }) => {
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
            memory: cpu.memory.slice(),
            sp,
            bp: cpu.r[5],
            stack: ss * 16,
            ret: [cpu.read16(ss, sp), cpu.read16(ss, sp + 2)],
            events: loop.machine.events.length,
            draws: draws.length,
            keys: loop.keyLog!.length,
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
        cpu.landings.set(CAMP_ENTRY, (c) => {
          if (seen.camp) return;
          if (plan.fleeing && seed % 2 === 0) c.memory[DS_BASE + IN_DUNGEON] = 1;
          seen.camp = mark();
          const [ip, segment] = seen.camp.ret;
          c.landings.set(segment * 16 + ip, () => {
            seen.exit = mark();
          });
        });
        for (const [name, address] of POST_STEPS) {
          cpu.landings.set(address, (c) => {
            if (seen.exit === undefined || seen.post[name]) return;
            const record = { entry: mark() } as { entry: Mark; exit?: Mark };
            seen.post[name] = record;
            const [ip, segment] = record.entry.ret;
            c.landings.set(segment * 16 + ip, () => {
              record.exit = mark();
            });
          });
        }
      },
      letter,
    );
    if (seen.camp) {
      const { loop } = fight;
      const cpu = loop.machine.cpu;
      try {
        const leaving = [
          ...Array.from({ length: 6 }, () => [KEY_ESCAPE, KEY_X, KEY_Y, KEY_RETURN]).flat(),
          ...Array.from({ length: 6 }, () => [KEY_A, KEY_ONE, KEY_X, KEY_Y, KEY_RETURN]).flat(),
        ];
        const stream = [...campKeys(seed), ...leaving];
        for (let k = 0; k < stream.length && seen.exit === undefined && cpu.read8(0x2225, LOSS_FLAG) !== 0xff; k++) loop.press(stream[k]);
        const after = campKeys(seed + 500).map((key, k) => (k % 3 === 0 ? KEY_A + (key % 8) : key));
        for (let k = 0; k < after.length && seen.exit !== undefined && cpu.read8(0x2225, LOSS_FLAG) === 0 && !seen.post.party?.exit; k++)
          loop.press(after[k]);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        seen.crashed = true;
      }
    }
    return { fight, seen };
  };

  it('lifts the preparation, the loop, the camp function and the post-camp glue together', () => {
    expect(lifted!.failures).toEqual({});
    expect(Object.keys(lifted!.script.entries).sort()).toEqual(['camp', 'loop', 'party', 'preparation', 'reload', 'rename', 'second']);
  }, 600_000);

  const count = (map: Map<string, number>, key: string): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  it('runs the setup, the board fight, the camp function and the glue as one chain like the program', () => {
    const mismatches: string[] = [];
    const tally = {
      fights: 0,
      reachedCamp: 0,
      chained: 0,
      returned: 0,
      waiting: 0,
      outcomes: new Map<string, number>(),
      flags: new Map<string, number>(),
      glued: new Map<string, number>(),
      declined: new Map<string, number>(),
      fatal: new Map<string, number>(),
      unfinished: new Map<string, number>(),
      dungeons: new Map<string, number>(),
      parties: new Set<number>(),
      draws: 0,
      keys: 0,
    };
    const scripts: CampScripts = { script: lifted!.script, failures: {} };
    for (let seed = 1; seed <= FIGHTS && mismatches.length < 8; seed++) {
      const letter = letters[seed % letters.length];
      const { fight, seen } = trace(seed, letter);
      tally.fights++;
      const { setup, preparation, preparationExit, second, secondExit, camp, exit, post, group, positions } = seen;
      const sample = fight.sample;
      if (!setup || !preparation || !preparationExit || !second || !secondExit || !sample || !sample.exit) {
        count(tally.unfinished, setup ? `${fight.mode}, ${fight.pressed} keys` : 'no setup');
        continue;
      }
      count(tally.outcomes, `${fight.outcome}${camp ? '' : ' without the camp'}`);
      if (seen.crashed) count(tally.unfinished, 'the program stopped in the camp');
      if (!camp || seen.crashed) continue;
      tally.reachedCamp++;
      const cpu = fight.loop.machine.cpu;
      const waits = new Set(fight.loop.waitLog);
      const flagAtEnd = cpu.read8(0x2225, LOSS_FLAG);
      const { entry, exit: loopExit } = sample;
      const final = exit && exit.memory[DS_BASE + LOSS_FLAG] === 0 ? post.party?.exit : (post.leader?.entry ?? exit);
      const finish = final ?? {
        memory: cpu.memory,
        events: fight.events.length,
        draws: fight.draws.length,
        keys: fight.keys.length,
        sp: cpu.r[4],
        stack: cpu.s[2] * 16,
      };
      const copy = setup.memory.slice();
      const log: Event[] = [];
      const taken = fight.draws.slice(setup.draws, finish.draws);
      const keys = fight.keys.slice(preparation.keys, finish.keys);
      let drawn = 0;
      let pressed = 0;
      let allocated = setup.allocations;
      const dosFiles = new DosFiles(files, preparation.handle);
      const random = (most: number): number => {
        const [asked, value] = taken[drawn++] ?? [-1, 0];
        if (asked !== most && mismatches.length < 12) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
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
          if (pressed >= keys.length) throw new NeedKeys();
          return (keys[pressed++] | CASE_BIT) === KEY_Y;
        },
        key: () => {
          if (pressed >= keys.length) throw new NeedKeys();
          return keys[pressed++];
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
        dos: dosFiles,
        allocate: () => seen.allocations[allocated++] ?? 0,
      };
      const runner = new Runner(lifted!.script, host);
      const check = (label: string, mark: Mark): boolean => {
        const where = sparingDifference(mark.memory, copy, mark.sp + mark.stack, STACK_WINDOW);
        if (where < 0) return true;
        mismatches.push(
          `seed ${seed} ${label}: memory differs at 0x${where.toString(16)} (program ${mark.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
        );
        return false;
      };
      let state: 'returned' | 'waiting' = 'returned';
      let stage = 'setup';
      try {
        const done = fightSetup(env, group, positions);
        if (!done.board) {
          mismatches.push(`seed ${seed}: the setup did not reach the board`);
          continue;
        }
        pressed = 0;
        if (!check('after the setup', preparation)) continue;
        stage = 'preparation';
        runner.run('preparation', [PREPARATION_ARGUMENT], preparation.sp, preparation.bp, preparation.ret);
        if (!check('after the preparation', preparationExit)) continue;
        stage = 'second';
        runner.run('second', [SECOND_ARGUMENT], second.sp, second.bp, second.ret);
        if (!check('after the second function', secondExit)) continue;
        finishBoardSetup(env);
        tweakLoopEntry(copy, fight.plan);
        const atEntry = differs(entry.memory, copy, entry.sp + entry.stack);
        if (atEntry >= 0) {
          mismatches.push(`seed ${seed} at the loop entry: memory differs at 0x${atEntry.toString(16)}`);
          continue;
        }
        stage = 'loop';
        runner.run('loop', [], entry.sp, sample.bp, sample.ret);
        const atReturn = differs(loopExit.memory, copy, loopExit.sp + loopExit.stack);
        if (atReturn >= 0) {
          mismatches.push(
            `seed ${seed} at the loop return: memory differs at 0x${atReturn.toString(16)} (program ${loopExit.memory[DS_BASE + atReturn]}, engine ${copy[DS_BASE + atReturn]})`,
          );
          continue;
        }
        if (fight.plan.fleeing && seed % 2 === 0) copy[DS_BASE + IN_DUNGEON] = 1;
        const atCamp = differs(camp.memory, copy, camp.sp + camp.stack);
        if (atCamp >= 0) {
          mismatches.push(
            `seed ${seed} at the camp entry: memory differs at 0x${atCamp.toString(16)} (program ${camp.memory[DS_BASE + atCamp]}, engine ${copy[DS_BASE + atCamp]})`,
          );
          continue;
        }
        copy.set(camp.memory.subarray(VIDEO_BASE, VIDEO_BASE + 0x10000), VIDEO_BASE);
        stage = 'camp';
        runCamp(scripts, host, camp.sp, camp.bp, camp.ret);
        if (exit !== undefined) {
          const sofar = fight.events.slice(setup.events, exit.events).filter((_, k) => !waits.has(setup.events + k));
          if (JSON.stringify(log) !== JSON.stringify(sofar))
            mismatches.push(
              `seed ${seed} after the camp: ${log.length} events against ${sofar.length}, keys ${pressed} against ${exit.keys - preparation.keys}, draws ${drawn} against ${exit.draws - setup.draws}`,
            );
          const atExit = differs(exit.memory, copy, exit.sp + exit.stack);
          if (atExit >= 0)
            mismatches.push(
              `seed ${seed} after the camp: memory differs at 0x${atExit.toString(16)} (program ${exit.memory[DS_BASE + atExit]}, engine ${copy[DS_BASE + atExit]}, camp entry ${camp.memory[DS_BASE + atExit]})`,
            );
        }
        if (exit !== undefined && copy[DS_BASE + LOSS_FLAG] !== 0xff) {
          copy[DS_BASE + GLUE_DONE] = 1;
          copy[DS_BASE + GLUE_FLAG] = 0xfe;
          const won = copy[DS_BASE + LOSS_FLAG] === 0;
          if (!won) copy[DS_BASE + GLUE_LOST] = 0;
          if (!won) log.push({ kind: 'save' });
          const steps = won ? ['rename', 'reload', 'party'] : [];
          for (const step of steps) {
            stage = step;
            const at = post[step];
            if (!at) {
              mismatches.push(`seed ${seed}: the program never reached ${step}`);
              break;
            }
            const before = differs(at.entry.memory, copy, at.entry.sp + at.entry.stack);
            if (before >= 0)
              mismatches.push(
                `seed ${seed}: before ${step} memory differs at 0x${before.toString(16)} (program ${at.entry.memory[DS_BASE + before]}, engine ${copy[DS_BASE + before]}, loop return ${loopExit.memory[DS_BASE + before]}, camp exit ${exit.memory[DS_BASE + before]})`,
              );
            runner.run(step, [], at.entry.sp, at.entry.bp, at.entry.ret);
          }
          if (!won && post.leader) {
            stage = 'leader';
            const before = differs(post.leader.entry.memory, copy, post.leader.entry.sp + post.leader.entry.stack);
            if (before >= 0) mismatches.push(`seed ${seed}: before the leader choice memory differs at 0x${before.toString(16)}`);
          }
          count(tally.glued, `${won ? 'won' : 'lost'} ${fight.outcome}`);
        }
      } catch (error) {
        if (error instanceof NeedKeys) state = 'waiting';
        else if (error instanceof ScriptError && error.message === FATAL && post[stage] && post[stage].exit === undefined) {
          const expected = fight.events.slice(setup.events).filter((_, k) => !waits.has(setup.events + k));
          if (JSON.stringify(log) !== JSON.stringify(expected.slice(0, log.length)))
            mismatches.push(`seed ${seed}: events before the fatal error in ${stage} differ`);
          count(tally.fatal, `${fight.outcome}: ${stage}`);
          continue;
        } else if (error instanceof ScriptError) {
          count(tally.declined, `${stage}: ${error.message}`);
          continue;
        } else throw error;
      }
      tally.chained++;
      tally[state]++;
      tally.parties.add(fight.characters);
      tally.draws += taken.length;
      tally.keys += keys.length;
      count(tally.flags, `${fight.outcome}/${flagAtEnd}/${exit ? 'left the camp' : 'stayed in the camp'}/${state}`);
      count(tally.dungeons, `d${letter}/${fight.outcome}`);
      if (final === undefined && state === 'returned') mismatches.push(`seed ${seed}: the program did not return and the engine did`);
      if (final !== undefined && state !== 'returned') mismatches.push(`seed ${seed}: the program returned and the engine waited`);
      const expected = fight.events.slice(setup.events, finish.events).filter((_, k) => !waits.has(setup.events + k));
      if (final) {
        const where = differs(finish.memory, copy, final.sp + final.stack);
        if (where >= 0)
          mismatches.push(
            `seed ${seed}: memory differs at 0x${where.toString(16)} (${state}; program ${finish.memory[DS_BASE + where]}, engine ${copy[DS_BASE + where]})`,
          );
        for (let k = 0; k < 0x10000; k++)
          if (finish.memory[VIDEO_BASE + k] !== copy[VIDEO_BASE + k]) {
            mismatches.push(`seed ${seed}: screen differs at 0x${k.toString(16)} (${state})`);
            break;
          }
      }
      if (JSON.stringify(log) !== JSON.stringify(expected)) {
        let at = 0;
        while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
        mismatches.push(
          `seed ${seed}: events differ (${state}) at ${at}: engine ${JSON.stringify(log.slice(Math.max(0, at - 1), at + 2)).slice(0, 300)} against program ${JSON.stringify(expected.slice(Math.max(0, at - 1), at + 2)).slice(0, 300)} (${log.length} against ${expected.length})`,
        );
      }
      if (state === 'returned' && drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
      if (state === 'returned' && pressed < keys.length - 1) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
    }
    console.log(
      `board camp chain: ${tally.fights} fights, ${tally.reachedCamp} reached the camp, ${tally.chained} chained, ${tally.returned} returned, ${tally.waiting} waiting, outcomes ${JSON.stringify([...tally.outcomes])}, loss flags ${JSON.stringify([...tally.flags])}, glue ${JSON.stringify([...tally.glued])}, dungeons ${JSON.stringify([...tally.dungeons])}, parties ${[...tally.parties].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, not finished ${JSON.stringify([...tally.unfinished])}, fatal like the program ${JSON.stringify([...tally.fatal])}, declined ${JSON.stringify([...tally.declined])}`,
    );
    expect(mismatches.slice(0, 8)).toEqual([]);
    expect([...tally.declined]).toEqual([]);
    expect(tally.chained).toBeGreaterThan(0);
  }, 3_600_000);
});
