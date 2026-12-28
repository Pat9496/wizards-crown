import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { DISPATCH_ENTRY, dispatchFight, liftQuickStack, type QuickScripts } from '../src/game/dungeon/quickCombat.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';
import type { Host } from '../src/game/dungeon/routines/runner.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const MEMORY_SIZE = 0x100000;
const STACK_FLOOR = 0xe800;
const LOOP_CASES = process.env.WC_PARITY_FULL ? 40 : 10;
const RECORD_SLOT = 0x52;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_RETURN = 0x0d;
const PARTY_SIZES = [1, 2, 3, 5, 8, 4, 6, 7];
const POSITIONS: [number, number][] = [
  [11, 4],
  [6, 5],
  [26, 7],
  [25, 8],
  [27, 8],
  [9, 9],
  [12, 12],
  [4, 14],
  [7, 14],
  [11, 15],
  [4, 16],
  [8, 17],
  [11, 18],
  [7, 21],
  [13, 21],
  [4, 22],
  [7, 24],
  [9, 24],
  [12, 25],
  [4, 26],
  [6, 26],
  [8, 26],
  [12, 26],
  [10, 28],
];
const ITEMS = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];
const FIGHTERS = 0x7c58;
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const MONSTER_POINTER = 0x7c56;
const MONSTER_SIZE = 56;
const READ_KEY = 0x6724;
const PAUSE = 0xfef4;
const VARIANTS = process.env.WC_PARITY_FULL ? 60 : 12;
const VARIANT_LIMIT = 30_000_000;
const FIGHTER_SIZE = 50;

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function inRange(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => next() % (most + 1);
}

interface Snap {
  memory: Uint8Array;
  sp: number;
  stack: number;
  events: number;
  draws: number;
  keys: number;
  argument: number;
}

interface Fight {
  entry: Snap;
  exit: Snap | undefined;
  draws: Draw[];
  keys: number[];
  events: Event[];
  waits: Set<number>;
  characters: number;
  monsters: number;
}

describe.skipIf(!findImages().dos)('the whole quick combat against the DOS program, inside the dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const stacked: QuickScripts | undefined = dos
    ? liftQuickStack(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;

  const dispatcher = DISPATCH_ENTRY.segment * 16 + DISPATCH_ENTRY.offset;

  const fight = (seed: number): Fight | undefined => {
    const next = sequence(seed * 97 + 5);
    const size = PARTY_SIZES[seed % PARTY_SIZES.length];
    const [column, row] = POSITIONS[(seed * 7) % POSITIONS.length];
    const characters = start!.characters.slice(0, size);
    const header = start!.header.slice();
    header[0] = size;
    const random = inRange(seed + 1000);
    const draws: Draw[] = [];
    const loop = new DungeonLoop({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src').slice(0, 900),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: characters.map((c) => {
        const record = c.record.slice();
        record[24] = 255;
        record[25] = 255;
        for (let slot = 0; slot < 10; slot++) {
          const at = RECORD_SLOT + slot * 8;
          record[at] = ITEMS[next() % ITEMS.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
        return record;
      }),
      header,
      random: (most) => {
        const value = random(most);
        draws.push([most, value]);
        return value;
      },
      files: dos!,
      entry: { columns: characters.map(() => column), rows: characters.map(() => row), facing: characters.map(() => 0) },
      inline: true,
    });
    loop.keyLog = [];
    loop.waitLog = [];
    loop.start();
    loop.snapshot();
    loop.press(KEY_A);
    const cpu = loop.machine.cpu;
    cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
      const most = c.farArgument(0);
      const value = random(most);
      draws.push([most, value]);
      c.r[0] = value;
    });
    let entry: Snap | undefined;
    let exit: Snap | undefined;
    let monsters = 0;
    const snap = (argument: number, sp: number): Snap => ({
      memory: cpu.memory.slice(),
      sp,
      stack: cpu.s[2] * 16,
      events: loop.machine.events.length,
      draws: draws.length,
      keys: loop.keyLog!.length,
      argument,
    });
    cpu.landings.set(dispatcher, (c) => {
      const sp = c.r[4];
      entry = snap(c.read16(c.s[2], sp + 4), sp);
      for (let k = 8; k < 32; k++) if (c.memory[DS_BASE + FIGHTERS + k * FIGHTER_SIZE + 3] === 3) monsters++;
      const back = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
      c.landings.set(back, () => {
        exit = snap(entry!.argument, sp);
      });
    });
    loop.press(KEY_F);
    loop.press(KEY_Y);
    for (let k = 0; k < 40 && exit === undefined; k++) loop.press(KEY_RETURN);
    if (entry === undefined) return undefined;
    return {
      entry,
      exit,
      draws,
      keys: loop.keyLog,
      events: loop.machine.events,
      waits: new Set(loop.waitLog),
      characters: size,
      monsters,
    };
  };

  const differs = (a: Uint8Array, b: Uint8Array, stack: number): number => {
    const low = (stack - DS_BASE) & 0xffff;
    for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= low + 0x40) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
    return -1;
  };

  it('plays the quick combat of real fights like the engine, from the state at the dispatcher to its return', () => {
    expect(stacked!.failures).toEqual({});
    const mismatches: string[] = [];
    const tally = { entered: 0, returned: 0, characters: new Set<number>(), monsterCounts: new Set<number>(), draws: 0, keys: 0, texts: 0 };
    for (let seed = 1; seed <= LOOP_CASES; seed++) {
      const result = fight(seed);
      if (result === undefined || result.exit === undefined) continue;
      tally.entered++;
      const { entry, exit } = result;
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
        stepLimit: 200_000_000,
        events: log,
        random: (most) => {
          const [asked, value] = taken[drawn++] ?? [-1, 0];
          if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
          return value;
        },
        ask: () => true,
        key: () => keys[pressed++] ?? 0,
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
        randomItem: () => {
          throw new ScriptError('A random item is left to the host');
        },
      };
      try {
        dispatchFight(stacked!, host, entry.argument, entry.sp);
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        mismatches.push(`seed ${seed}: the engine stopped: ${error.message}`);
        continue;
      }
      tally.returned++;
      tally.characters.add(result.characters);
      tally.monsterCounts.add(result.monsters);
      tally.draws += taken.length;
      tally.keys += keys.length;
      const expected = result.events.slice(entry.events, exit.events).filter((_, k) => !result.waits.has(entry.events + k));
      const where = differs(exit.memory, copy, exit.sp + exit.stack);
      if (where >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${where.toString(16)}`);
      for (let k = 0; k < SEGMENT_SIZE; k++)
        if (exit.memory[VIDEO_BASE + k] !== copy[VIDEO_BASE + k]) {
          mismatches.push(`seed ${seed}: screen differs at 0x${k.toString(16)}`);
          break;
        }
      if (JSON.stringify(log) !== JSON.stringify(expected)) mismatches.push(`seed ${seed}: events differ`);
      if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
      if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
      tally.texts += log.filter((event) => event.kind === 'text').length;
    }
    console.log(
      `quick fights: ${tally.entered} reached the dispatcher, ${tally.returned} returned, parties ${[...tally.characters].sort().join(',')}, monsters ${[...tally.monsterCounts].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, memory ${MEMORY_SIZE}`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.returned).toBeGreaterThan(0);
  }, 1_800_000);
  it('plays the quick combat of varied fighters, taken from real fights, like the program', () => {
    const files = dos!;
    const base = new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: files.read('dmapa.src'),
      extras: files.read('hardataa.src'),
      settings: files.read('ddata.src'),
      records: start!.characters.map((c) => c.record),
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
    base.placeParty();
    const cpu = base.cpu;
    const sp = cpu.r[4];
    const tally = { trials: 0, compared: 0, unfinished: 0, stopped: 0, draws: 0, keys: 0, texts: 0 };
    const mismatches: string[] = [];
    const states: Snap[] = [];
    for (let seed = 1; states.length < 6 && seed < 60; seed++) {
      const result = fight(seed);
      if (result !== undefined) states.push(result.entry);
    }
    expect(states.length).toBeGreaterThan(0);
    for (let trial = 0; trial < VARIANTS * states.length; trial++) {
      const state = states[trial % states.length];
      const next = sequence(trial * 131 + 17);
      const image = state.memory.slice();
      const put = (offset: number, value: number): void => {
        image[DS_BASE + (offset & 0xffff)] = value & 0xff;
      };
      const monsterTable = image[DS_BASE + MONSTER_POINTER] | (image[DS_BASE + MONSTER_POINTER + 1] << 8);
      if (trial >= states.length) {
        for (let who = 0; who < 8; who++)
          for (let k = 0x0f; k < 0x2a; k++) if (next() % 4 === 0) put(PARTY_BASE + who * RECORD_SIZE + k, next());
        for (let kind = 0; kind < 8; kind++)
          for (let k = 0; k < 0x34; k++) if (next() % 6 === 0) put(monsterTable + kind * MONSTER_SIZE + k, next());
        for (let slot = 0; slot < 32; slot++)
          for (let k = 4; k < 0x2e; k++) if (next() % 12 === 0) put(FIGHTERS + slot * FIGHTER_SIZE + k, next());
      }
      cpu.memory.set(image);
      cpu.r[4] = sp;
      cpu.halted = false;
      base.events.length = 0;
      const interpretedDraws: Draw[] = [];
      const interpretedKeys: number[] = [];
      const random = inRange(trial + 1);
      const keySource = sequence(trial * 31 + 7);
      cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = c.farArgument(0);
        const value = random(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      cpu.hooks.set(READ_KEY, (c) => {
        const key = keySource() & 0xff;
        interpretedKeys.push(key);
        c.r[0] = key;
      });
      cpu.hooks.set(PAUSE, () => undefined);
      cpu.hooks.set(HOOK_ADDRESSES.interrupt, (c) => {
        const number = c.argument(0) & 0xff;
        const at = c.argument(1);
        const regs = Array.from({ length: 6 }, (_, k) => c.read16(0x2225, at + 2 * k));
        if (number === 0x16 && regs[0] >> 8 === 0) {
          const key = keySource() & 0xff;
          interpretedKeys.push(key);
          regs[0] = (key << 8) | key;
        }
        regs.forEach((value, k) => c.write16(0x2225, at + 2 * k, value));
        base.events.push({ kind: 'interrupt', number });
        c.r[0] = 0x0242;
      });
      const copy = cpu.memory.slice();
      const entry = (sp - 2 - 4) & 0xffff;
      let stopped = false;
      tally.trials++;
      try {
        callFar(cpu, DISPATCH_ENTRY.segment, DISPATCH_ENTRY.offset, [state.argument], VARIANT_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        if (/did not finish/.test(error.message)) {
          tally.unfinished++;
          continue;
        }
        stopped = true;
      }
      cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineKeys: number[] = [];
      const engineRandom = inRange(trial + 1);
      const engineKeySource = sequence(trial * 31 + 7);
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase: cpu.s[2] * 16,
        stepLimit: VARIANT_LIMIT * 8,
        events,
        random: (most) => {
          const value = engineRandom(most);
          engineDraws.push([most, value]);
          return value;
        },
        ask: () => true,
        key: () => {
          const key = engineKeySource() & 0xff;
          engineKeys.push(key);
          return key;
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
        randomItem: () => {
          throw new ScriptError('A random item is left to the host');
        },
      };
      let over: boolean;
      let reason = '';
      try {
        over = dispatchFight(stacked!, host, state.argument, entry).halted;
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        over = true;
        reason = error.message;
      }
      if (stopped !== over) {
        mismatches.push(`variant ${trial}: the program ${stopped ? 'stopped' : 'went on'} ${reason}`);
        continue;
      }
      if (stopped) {
        tally.stopped++;
        continue;
      }
      tally.compared++;
      tally.draws += engineDraws.length;
      tally.keys += engineKeys.length;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      const where = differs(cpu.memory, copy, sp + cpu.s[2] * 16);
      if (where >= 0) mismatches.push(`variant ${trial}: memory differs at 0x${where.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`variant ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`variant ${trial}: draws differ`);
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`variant ${trial}: keys differ`);
      else
        for (let k = 0; k < SEGMENT_SIZE; k++)
          if (cpu.memory[VIDEO_BASE + k] !== copy[VIDEO_BASE + k]) {
            mismatches.push(`variant ${trial}: screen differs at 0x${k.toString(16)}`);
            break;
          }
      if (mismatches.length >= 5) break;
    }
    console.log(
      `varied quick fights: ${tally.trials} trials, ${tally.compared} compared, ${tally.unfinished} unfinished, ${tally.stopped} stopped, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.compared).toBeGreaterThan(tally.trials / 2);
  }, 1_800_000);
});
