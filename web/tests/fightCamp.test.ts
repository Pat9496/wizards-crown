import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { CpuError, type Cpu } from '../src/game/cpu86.ts';
import { HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { liftCamp, runCamp, type CampScripts } from '../src/game/dungeon/fightCamp.ts';
import { NeedKeys, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const STACK_FLOOR = 0xe800;
const CASES = process.env.WC_PARITY_FULL ? 48 : 8;
const KEYS_PER_CAMP = 80;
const LOSS_FLAG = 0x6df3;
const COIN_BYTE = 0x25;
const SLOT_BYTE = 0x52;
const CAMP_ENTRY = 0x15ce6;
const PARTY_SIZES = [8, 1, 3, 2, 5, 4, 6, 7];
const POSITIONS: [number, number][] = [
  [11, 4],
  [6, 5],
  [26, 7],
  [9, 9],
  [12, 12],
  [4, 14],
  [11, 18],
  [7, 24],
  [4, 26],
  [10, 28],
];
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const KEY_X = 0x78;
const MONEY_KEY = 0x6d;
const CASE_BIT = 0x20;
const ITEM_CHOICES = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];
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
  MONEY_KEY,
  0x74,
  0x76,
  0x0d,
  0x1b,
  0x31,
  0x32,
  0x33,
  0x34,
  0x35,
  0x36,
  0x37,
  0x38,
  0x58,
  0x59,
];

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function randomSource(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => {
    const roll = next();
    return roll % 16 === 0 ? roll & 0xffff : roll % (most + 1);
  };
}

function difference(a: Uint8Array, b: Uint8Array, base: number, from: number, to: number): number {
  for (let k = from; k < to; k++) if (a[base + k] !== b[base + k]) return k;
  return -1;
}

function dataDifference(a: Uint8Array, b: Uint8Array, stack: number): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= stack) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

const calledNear = (c: Cpu): boolean => c.read8(c.s[1], (c.ip - 4) & 0xffff) === 0x0e && c.read16(c.s[2], c.r[4]) === c.s[1];

describe.skipIf(!findImages().dos)('the camp function after a fight against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const lifted: CampScripts | undefined = dos
    ? liftCamp(
        dos.read('wc.exe'),
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;

  interface Mark {
    memory: Uint8Array;
    events: number;
    draws: number;
    keys: number;
    sp: number;
    bp: number;
    stack: number;
    ret: readonly [number, number];
  }

  const fight = (seed: number, life: number, flag: number | undefined, keyStream: number[]) => {
    const files = dos!;
    const size = PARTY_SIZES[seed % PARTY_SIZES.length];
    const [column, row] = POSITIONS[(seed * 7) % POSITIONS.length];
    const characters = data!.startParty.dos!.characters.slice(0, size);
    const header = data!.startParty.dos!.header.slice();
    header[0] = size;
    const next = sequence(seed * 97 + 5);
    const draws: Draw[] = [];
    const random = randomSource(seed + 1000);
    const take = (most: number): number => {
      const value = random(most);
      draws.push([most, value]);
      return value;
    };
    const loop = new DungeonLoop({
      exe: files.read('wc.exe'),
      letter: 0,
      map: files.read('dmapa.src').slice(0, 900),
      extras: files.read('hardataa.src'),
      settings: files.read('ddata.src'),
      records: characters.map((c) => {
        const record = c.record.slice();
        record[24] = life;
        record[25] = life;
        for (let k = 0; k < 4; k++) record[COIN_BYTE + k] = next() % 3 === 0 ? 0 : next() & 0xff;
        for (let slot = 0; slot < 10; slot++) {
          const at = SLOT_BYTE + slot * 8;
          record[at] = ITEM_CHOICES[next() % ITEM_CHOICES.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
        return record;
      }),
      header,
      random: take,
      files,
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
      const near = calledNear(c);
      const most = near ? c.argument(1) : c.argument(0);
      if (near) c.r[4] = (c.r[4] + 2) & 0xffff;
      c.r[0] = take(most);
    });
    let entry: Mark | undefined;
    let exit: Mark | undefined;
    const mark = (): Mark => ({
      memory: cpu.memory.slice(),
      events: loop.machine.events.length,
      draws: draws.length,
      keys: loop.keyLog!.length,
      sp: cpu.r[4],
      bp: cpu.r[5],
      stack: cpu.s[2] * 16,
      ret: [cpu.read16(cpu.s[2], cpu.r[4]), cpu.read16(cpu.s[2], cpu.r[4] + 2)],
    });
    cpu.landings.set(CAMP_ENTRY, (c) => {
      entry = mark();
      const sp = c.r[4];
      const target = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
      c.landings.set(target, () => {
        exit = mark();
      });
    });
    loop.press(KEY_F);
    if (flag !== undefined) cpu.write8(DS, LOSS_FLAG, flag);
    loop.press(KEY_Y);
    for (let k = 0; k < 8 && entry === undefined; k++) loop.press(0x0d);
    const used: number[] = [];
    let crashed = false;
    if (entry !== undefined) {
      try {
        for (let k = 0; k < keyStream.length && exit === undefined && cpu.read8(DS, LOSS_FLAG) !== 0xff; k++) {
          loop.press(keyStream[k]);
          used.push(keyStream[k]);
        }
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        crashed = true;
      }
    }
    return { loop, entry, exit, draws, events: loop.machine.events, crashed };
  };

  const keyStream = (seed: number): number[] => {
    const next = sequence(seed * 131 + 9);
    const keys: number[] = [];
    for (let k = 0; k < KEYS_PER_CAMP; k++) {
      const key = next() % 9 === 0 ? next() & 0xff : CAMP_KEYS[next() % CAMP_KEYS.length];
      keys.push(key);
    }
    return keys;
  };

  it('runs the whole camp function of real fights like the engine, from the state the program had on entry', () => {
    const mismatches: string[] = [];
    const tally = {
      entered: 0,
      returned: 0,
      waiting: 0,
      ended: 0,
      crashed: 0,
      moneyKeys: 0,
      keys: 0,
      draws: 0,
      texts: 0,
      flags: new Map<number, number>(),
      videoDiffs: 0,
    };
    for (let seed = 1; seed <= CASES; seed++) {
      const life = [255, 1, 255, 200, 30, 1][seed % 6];
      const flag = [undefined, 0, 1, 1, 0, undefined][(seed + 1) % 6];
      let result = fight(seed, life, flag, keyStream(seed));
      for (let attempt = 1; attempt < 12 && result.entry === undefined; attempt++)
        result = fight(seed + 1000 * attempt, life, flag, keyStream(seed));
      const { loop, entry, exit, draws, events, crashed } = result;
      if (entry === undefined) continue;
      tally.entered++;
      if (crashed) {
        tally.crashed++;
        continue;
      }
      const cpu = loop.machine.cpu;
      const finish = exit ?? { memory: cpu.memory, events: events.length, draws: draws.length, keys: loop.keyLog!.length, sp: cpu.r[4] };
      const copy = entry.memory.slice();
      const log: Event[] = [];
      const taken = draws.slice(entry.draws, finish.draws);
      const keys = loop.keyLog!.slice(entry.keys, finish.keys);
      let drawn = 0;
      let pressed = 0;
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase: entry.stack,
        events: log,
        random: (most) => {
          const [asked, value] = taken[drawn++] ?? [-1, 0];
          if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
          return value;
        },
        ask: () => {
          if (pressed >= keys.length) throw new NeedKeys();
          const key = keys[pressed++];
          const folded = key | CASE_BIT;
          if (folded !== KEY_Y && folded !== KEY_N) mismatches.push(`seed ${seed}: the answer key 0x${key.toString(16)} is not y or n`);
          return folded === KEY_Y;
        },
        key: () => {
          if (pressed >= keys.length) throw new NeedKeys();
          return keys[pressed++];
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
      };
      let state: 'returned' | 'waiting' | 'ended';
      try {
        const run = runCamp(lifted!, host, entry.sp, entry.bp, entry.ret);
        state = run.halted ? 'ended' : 'returned';
      } catch (error) {
        if (error instanceof NeedKeys) state = 'waiting';
        else if (error instanceof ScriptError) state = 'ended';
        else throw error;
      }
      tally[state]++;
      tally.keys += keys.length;
      tally.moneyKeys += keys.filter((k) => (k | CASE_BIT) === MONEY_KEY).length;
      tally.draws += taken.length;
      const flagValue = cpu.read8(DS, LOSS_FLAG);
      tally.flags.set(flagValue, (tally.flags.get(flagValue) ?? 0) + 1);
      if (exit === undefined && state === 'returned') mismatches.push(`seed ${seed}: the program did not return and the engine did`);
      if (exit !== undefined && state !== 'returned') mismatches.push(`seed ${seed}: the program returned and the engine ${state}`);
      const waitIndices = loop.waitLog!;
      const programEvents = events.slice(entry.events, finish.events).filter((_, k) => !waitIndices.includes(entry.events + k));
      if (state !== 'ended') {
        const differs = dataDifference(finish.memory, copy, exit ? entry.sp : SEGMENT_SIZE);
        if (differs >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${differs.toString(16)} (${state})`);
        const screen = difference(finish.memory, copy, VIDEO_BASE, 0, SEGMENT_SIZE);
        if (screen >= 0) {
          tally.videoDiffs++;
          mismatches.push(`seed ${seed}: screen differs at 0x${screen.toString(16)} (${state})`);
        }
        if (JSON.stringify(log) !== JSON.stringify(programEvents)) {
          let at = 0;
          while (at < log.length && at < programEvents.length && JSON.stringify(log[at]) === JSON.stringify(programEvents[at])) at++;
          mismatches.push(
            `seed ${seed}: events differ (${state}) at ${at}: engine ${JSON.stringify(log.slice(Math.max(0, at - 4), at + 3))} against program ${JSON.stringify(programEvents.slice(Math.max(0, at - 4), at + 3))} (${log.length} against ${programEvents.length})`,
          );
        }
        if (state === 'returned' && drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
        if (state === 'returned' && pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
      }
      tally.texts += log.filter((e) => e.kind === 'text').length;
    }
    console.log(
      `camp function: ${CASES} cases, ${tally.entered} entered, ${tally.returned} returned, ${tally.waiting} waiting, ${tally.ended} ended, ${tally.crashed} where the program itself stopped, ${tally.keys} keys (${tally.moneyKeys} of them the money key), ${tally.draws} draws, ${tally.texts} texts, loss flags ${JSON.stringify([...tally.flags])}`,
    );
    expect(mismatches.slice(0, 8)).toEqual([]);
    expect(tally.entered).toBeGreaterThan(0);
    expect(tally.returned + tally.waiting).toBeGreaterThan(tally.crashed);
  }, 3_600_000);
});
