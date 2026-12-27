import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { DungeonMachine, HOOK_ADDRESSES, type Event } from '../src/game/dungeonMachine.ts';
import { adjustStatus, dropItem, partyLost, robCharacter, type Loss, type LossEnvironment } from '../src/game/dungeon/fightEnd.ts';
import { fightResult, pressAnyKey } from '../src/game/dungeon/routines/screens.ts';
import type { DataSegment } from '../src/game/dungeon/routines/library.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const LOOP_CASES = process.env.WC_PARITY_FULL ? 24 : 6;
const RECORD_SIZE = 162;
const PARTY_BASE = 0x6df7;
const LOSS_FLAG = 0x6df3;
const COUNTER_INDEX = 0x6de9;
const COUNTER_SOURCE = 0x6df6;
const VIDEO_MODE = 0x20d8;
const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const DOS_FLAGS = 0x6d0b;
const READ_KEY = 0x6724;
const STEP_LIMIT = 200_000;
const STACK_FLOOR = 0xe800;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_A = 0x61;
const COIN_BYTE = 0x25;
const GEAR_BYTE = 0x23;
const SLOT_BYTE = 0x52;

type Draw = [number, number];

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

function view(memory: Uint8Array): DataSegment {
  return {
    read(offset, width) {
      const at = DS_BASE + (offset & 0xffff);
      return width === 1 ? memory[at] : memory[at] | (memory[DS_BASE + ((offset + 1) & 0xffff)] << 8);
    },
    write(offset, width, value) {
      memory[DS_BASE + (offset & 0xffff)] = value & 0xff;
      if (width === 2) memory[DS_BASE + ((offset + 1) & 0xffff)] = (value >> 8) & 0xff;
    },
    paint(offset, value) {
      memory[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
    },
  };
}

function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function stackSparingDifference(a: Uint8Array, b: Uint8Array, stack: number): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= stack) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

function randomSource(seed: number): (most: number) => number {
  const next = sequence(seed * 17 + 3);
  return (most) => {
    const roll = next();
    return roll % 16 === 0 ? roll & 0xffff : roll % (most + 1);
  };
}

function keySource(seed: number): () => number {
  const next = sequence(seed * 31 + 7);
  return () => next() & 0xff;
}

function lossEnvironment(memory: Uint8Array, events: Event[], keys: () => number, random: (most: number) => number): LossEnvironment {
  return Object.assign(view(memory), {
    emit: (event: Event) => {
      events.push(event);
    },
    key: () => keys() & 0xff,
    random,
  });
}

const FLAG_CHOICES = [1, 1, 1, 0, 0, 255, 2, 0x80, 0x81, 7];
const ITEM_CHOICES = [0xff, 0xff, 0x19, 0x1a, 0x25, 0x30, 0x31, 0x32, 0x33, 0x36, 0x39, 0x3a, 0x0b, 0x40, 0x02];

describe.skipIf(!findImages().dos)('the loss path after a fight against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');

  const build = (): DungeonMachine => {
    const records = start!.characters.map((c) => c.record);
    return new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records,
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
  };

  const arrange = (m: DungeonMachine, next: () => number): void => {
    const ds = view(m.cpu.memory);
    for (let c = 0; c < 8; c++) {
      const base = PARTY_BASE + c * RECORD_SIZE;
      ds.write(base + 0x1f, 1, [0, 1, 1, 2, 3, 5][next() % 6]);
      ds.write(base + GEAR_BYTE, 1, next() & 0xff);
      for (let k = 0; k < 4; k++) ds.write(base + COIN_BYTE + k, 1, next() % 4 === 0 ? 0 : next() & 0xff);
      for (let slot = 0; slot < 10; slot++) {
        const at = base + SLOT_BYTE + slot * 8;
        const roll = next();
        ds.write(at, 1, ITEM_CHOICES[roll % ITEM_CHOICES.length]);
        for (let k = 1; k < 8; k++) ds.write(at + k, 1, next() & 0xff);
        ds.write(at + 6, 1, [0, 1, 2, 3, 4, 5, 1, 2][(roll >> 8) % 8]);
        ds.write(at + 7, 1, (roll >> 12) % 2 === 0 ? 0x80 | (next() & 0x7f) : next() & 0x7f);
      }
    }
    ds.write(LOSS_FLAG, 1, next() % 5 === 0 ? next() & 0xff : FLAG_CHOICES[next() % FLAG_CHOICES.length]);
    ds.write(COUNTER_INDEX, 1, next() & 0xff);
    ds.write(COUNTER_SOURCE, 1, next() & 0xff);
    ds.write(VIDEO_MODE, 2, [0xffff, 0x48, 0x81, 1, 2, 3, 4, 0x84][next() % 8]);
    ds.write(WINDOW_ROW, 2, next() % 30);
    ds.write(WINDOW_COLUMN, 2, 0x20 + (next() % 12));
    ds.write(DOS_FLAGS, 1, next() & 0xfd);
    for (let k = 0; k < SEGMENT_SIZE; k++) m.cpu.memory[VIDEO_BASE + k] = next() & 0xff;
  };

  interface Tally {
    trials: number;
    draws: number;
    keys: number;
    ended: number;
    texts: number;
  }

  const check = (
    name: string,
    segment: number,
    address: number,
    args: () => number[],
    run: (env: LossEnvironment) => number | Loss,
    prepare: (m: DungeonMachine, n: () => number) => void,
    compareResult = true,
  ): { mismatches: string[]; tally: Tally } => {
    const mismatches: string[] = [];
    const tally: Tally = { trials: 0, draws: 0, keys: 0, ended: 0, texts: 0 };
    const base = build();
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    const sp = base.cpu.r[4];
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.cpu.r[4] = sp;
      base.cpu.halted = false;
      base.events.length = 0;
      arrange(base, next);
      prepare(base, next);
      const interpretedDraws: Draw[] = [];
      const interpretedKeys: number[] = [];
      const interpretedRandom = randomSource(trial + 1);
      const interpretedKey = keySource(trial + 1);
      base.cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
        const most = c.argument(0);
        const value = interpretedRandom(most);
        interpretedDraws.push([most, value]);
        c.r[0] = value;
      });
      base.cpu.hooks.set(READ_KEY, (c) => {
        const key = interpretedKey();
        interpretedKeys.push(key);
        c.r[0] = key & 0xff;
      });
      const copy = base.cpu.memory.slice();
      let stopped = false;
      let expected = 0;
      try {
        expected = callFar(base.cpu, segment, address, args(), STEP_LIMIT);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        stopped = true;
      }
      if (base.cpu.halted) stopped = true;
      base.cpu.r[4] = sp;
      const events: Event[] = [];
      const engineDraws: Draw[] = [];
      const engineKeys: number[] = [];
      const engineRandom = randomSource(trial + 1);
      const engineKey = keySource(trial + 1);
      const outcome = run(
        lossEnvironment(
          copy,
          events,
          () => {
            const key = engineKey();
            engineKeys.push(key);
            return key;
          },
          (most) => {
            const value = engineRandom(most);
            engineDraws.push([most, value]);
            return value;
          },
        ),
      );
      const actual = typeof outcome === 'number' ? outcome : outcome.ax;
      const over = typeof outcome === 'number' ? false : outcome.over;
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      tally.trials++;
      tally.draws += engineDraws.length;
      tally.keys += engineKeys.length;
      tally.ended += over ? 1 : 0;
      tally.texts += events.filter((event) => event.kind === 'text').length;
      if (stopped !== over)
        mismatches.push(
          `${name} trial ${trial}: the program ${stopped ? 'stopped' : 'went on'} and the engine ${over ? 'stopped' : 'went on'}`,
        );
      else if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      else if (JSON.stringify(engineDraws) !== JSON.stringify(interpretedDraws)) mismatches.push(`${name} trial ${trial}: draws differ`);
      else if (JSON.stringify(engineKeys) !== JSON.stringify(interpretedKeys)) mismatches.push(`${name} trial ${trial}: keys differ`);
      else if (compareResult && !stopped && actual !== expected)
        mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return { mismatches, tally };
  };

  it('adjusts the two status bits of a character like the program', () => {
    let pointer = 0;
    let operator = 0;
    let amount = 0;
    const classes = new Set<string>();
    const { mismatches } = check(
      'adjust',
      0x03a8,
      0x17ac,
      () => [pointer, operator, amount],
      (env) => {
        const returned = adjustStatus(env, pointer, operator, amount);
        classes.add(returned === 1 ? `one ${operator}` : returned === 0xffff ? 'refused' : 'other');
        return returned;
      },
      (_m, next) => {
        pointer = PARTY_BASE + (next() % 8) * RECORD_SIZE + GEAR_BYTE;
        operator = [0x2d, 0x2d, 0x2b, 0x2b, 0, next() & 0xff][next() % 6];
        amount = next() % 3 === 0 ? next() & 0xffff : next() % 7;
      },
    );
    expect(mismatches).toEqual([]);
    expect(classes.has('refused')).toBe(true);
    expect(classes.has('other')).toBe(true);
    expect(classes.has('one 45')).toBe(true);
    expect(classes.has('one 43')).toBe(true);
  }, 300_000);

  it('drops an item and undoes what it did to the gear bits like the program', () => {
    let who = 0;
    let slot = 0;
    const cases = new Set<string>();
    const { mismatches } = check(
      'drop',
      0x0fb6,
      0x0d2b,
      () => [who, slot],
      (env) => {
        const item = env.read(slot, 1);
        const equipped = (env.read(slot + 7, 1) & 0x80) !== 0;
        cases.add(
          item === 0xff
            ? 'empty'
            : !equipped
              ? 'carried'
              : item >= 0x1a && item <= 0x30
                ? 'armour'
                : item >= 0x33 && item <= 0x39
                  ? 'shield'
                  : 'worn',
        );
        return dropItem(env, who, slot);
      },
      (_m, next) => {
        who = next() % 9;
        slot = PARTY_BASE + (next() % 8) * RECORD_SIZE + SLOT_BYTE + (next() % 10) * 8;
        if (next() % 3 === 0) slot = PARTY_BASE + who * RECORD_SIZE + SLOT_BYTE + (next() % 10) * 8;
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect([...cases].sort()).toEqual(['armour', 'carried', 'empty', 'shield', 'worn']);
  }, 300_000);

  it('robs a character of coins and carried items like the program, draw for draw', () => {
    let who = 0;
    const { mismatches, tally } = check(
      'rob',
      0x1000,
      0x6133,
      () => [who],
      (env) => robCharacter(env, who),
      (_m, next) => {
        who = next() % 9;
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect(tally.draws).toBeGreaterThan(tally.trials * 8);
  }, 300_000);

  it('waits for a key after the message like the program', () => {
    const { mismatches, tally } = check(
      'press',
      0x03a8,
      0x1e9e,
      () => [],
      (env) => pressAnyKey(env),
      () => undefined,
    );
    expect(mismatches).toEqual([]);
    expect(tally.keys).toBe(tally.trials);
  }, 300_000);

  it('handles a fight result that is not a fight like the program', () => {
    let pointer = 0;
    const { mismatches, tally } = check(
      'result',
      0x0177,
      0x04c0,
      () => [pointer],
      (env) => fightResult(env, pointer),
      (m, next) => {
        pointer = 0x9000 + (next() % 0x100);
        const kind = [0, 1, 3, 4, 6, 7, 8, 255, 0x80, 9, next() & 0xff][next() % 11];
        view(m.cpu.memory).write(pointer, 1, kind === 2 || kind === 5 ? 1 : kind);
      },
      false,
    );
    expect(mismatches).toEqual([]);
    expect(tally.keys).toBeGreaterThan(0);
  }, 300_000);

  it('takes the loss path of the party like the program for every outcome flag', () => {
    const { mismatches, tally } = check(
      'lost',
      0x1000,
      0x6cfa,
      () => [],
      partyLost,
      () => undefined,
    );
    expect(mismatches).toEqual([]);
    expect(tally.ended).toBeGreaterThan(0);
    expect(tally.draws).toBeGreaterThan(0);
    expect(tally.texts).toBeGreaterThan(tally.trials / 2);
  }, 600_000);

  describe('inside the dungeon loop', () => {
    const data = dos ? loadGameData(images) : undefined;

    const lostFight = (seed: number, flag: number | undefined) => {
      const files = dos!;
      const characters = data!.startParty.dos!.characters;
      const next = sequence(seed * 97 + 5);
      const draws: Draw[] = [];
      const random = randomSource(seed + 1000);
      const loop = new DungeonLoop({
        exe: files.read('wc.exe'),
        letter: 0,
        map: files.read('dmapa.src').slice(0, 900),
        extras: files.read('hardataa.src'),
        settings: files.read('ddata.src'),
        records: characters.map((c) => {
          const record = c.record.slice();
          record[24] = 1;
          record[25] = 1;
          for (let k = 0; k < 4; k++) record[COIN_BYTE + k] = next() % 3 === 0 ? 0 : next() & 0xff;
          for (let slot = 0; slot < 10; slot++) {
            const at = SLOT_BYTE + slot * 8;
            record[at] = ITEM_CHOICES[next() % ITEM_CHOICES.length];
            record[at + 6] = next() % 5;
            record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
          }
          return record;
        }),
        header: data!.startParty.dos!.header,
        random: (most) => {
          const value = random(most);
          draws.push([most, value]);
          return value;
        },
        files,
        entry: { columns: characters.map(() => 11), rows: characters.map(() => 4), facing: characters.map(() => 0) },
        inline: true,
      });
      loop.keyLog = [];
      loop.start();
      loop.snapshot();
      loop.press(KEY_A);
      const cpu = loop.machine.cpu;
      interface Mark {
        memory: Uint8Array;
        events: number;
        draws: number;
        keys: number;
        ax: number;
        sp: number;
      }
      let entry: Mark | undefined;
      let exit: Mark | undefined;
      const mark = (): Mark => ({
        memory: cpu.memory.slice(),
        events: loop.machine.events.length,
        draws: draws.length,
        keys: loop.keyLog!.length,
        ax: cpu.r[0],
        sp: cpu.r[4],
      });
      cpu.landings.set(0x16cfa, (c) => {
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
      for (let k = 0; k < 6 && entry === undefined; k++) loop.press(0x0d);
      if (entry !== undefined) for (let k = 0; k < 3 && exit === undefined && cpu.read8(DS, LOSS_FLAG) !== 0xff; k++) loop.press(0x0d);
      return { loop, entry, exit, draws, events: loop.machine.events };
    };

    it('runs the loss path of a lost fight in the loop like the engine, from the state the program had on entry', () => {
      const mismatches: string[] = [];
      let entered = 0;
      const flags = new Set<number>();
      let returned = 0;
      let ended = 0;
      for (let seed = 1; seed <= LOOP_CASES; seed++) {
        const flag = [undefined, 0, 255, 2, 0x81, 1][seed % 6];
        let fight = lostFight(seed, flag);
        for (let attempt = 1; attempt < 12 && fight.entry === undefined; attempt++) fight = lostFight(seed + 1000 * attempt, flag);
        const { loop, entry, exit, draws, events } = fight;
        if (entry === undefined) continue;
        entered++;
        flags.add(flag ?? 1);
        const cpu = loop.machine.cpu;
        const finish = exit ?? {
          memory: cpu.memory,
          events: events.length,
          draws: draws.length,
          keys: loop.keyLog!.length,
          ax: 0,
          sp: cpu.r[4],
        };
        const copy = entry.memory.slice();
        const log: Event[] = [];
        const taken = draws.slice(entry.draws, finish.draws);
        const keys = loop.keyLog!.slice(entry.keys, finish.keys);
        let drawn = 0;
        let pressed = 0;
        const outcome = partyLost(
          lossEnvironment(
            copy,
            log,
            () => keys[pressed++] ?? 0,
            (most) => {
              const [asked, value] = taken[drawn++] ?? [-1, 0];
              if (asked !== most) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
              return value;
            },
          ),
        );
        if (outcome.over) ended++;
        else returned++;
        const differs = stackSparingDifference(finish.memory, copy, entry.sp);
        if (differs >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${differs.toString(16)}`);
        if (JSON.stringify(log) !== JSON.stringify(events.slice(entry.events, finish.events)))
          mismatches.push(`seed ${seed}: events differ`);
        if (drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
        if (pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
        if (exit !== undefined && outcome.ax !== exit.ax) mismatches.push(`seed ${seed}: returned ${outcome.ax} against ${exit.ax}`);
        if (exit === undefined && !outcome.over) mismatches.push(`seed ${seed}: the program did not return and the engine did`);
      }
      expect(mismatches).toEqual([]);
      expect(entered).toBe(LOOP_CASES);
      expect(flags.size).toBe(5);
      expect(returned).toBeGreaterThan(0);
      expect(ended).toBeGreaterThan(0);
    }, 600_000);
  });
});
