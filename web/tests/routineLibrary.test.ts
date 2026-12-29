import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { callFar, callNear } from '../src/game/dosMachine.ts';
import {
  centerView,
  describeSquare,
  drawGlyph,
  fillBytes,
  giveItem,
  heapFree,
  payAmount,
  paintSquare,
  placeObject,
  rebuildOccupants,
  removeObject,
  stepCursor,
  type DataSegment,
} from '../src/game/dungeon/routines/library.ts';
import {
  callVideo,
  chooseLeader,
  chooseMember,
  clearWindow,
  fightResult,
  listParty,
  reloadLevel,
  renameLevelFiles,
  setVideoMode,
  ScriptError,
  type Environment,
} from '../src/game/dungeon/routines/screens.ts';
import { canSee, listSeen, SIGHT_LIBRARY } from '../src/game/dungeon/routines/sight.ts';
import type { Event } from '../src/game/dungeonMachine.ts';

const DS = 0x2225;
const DS_BASE = DS * 16;
const VIDEO_BASE = 0xb8000;
const SEGMENT_SIZE = 0x10000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const CURSOR_X = 0x78e4;
const CURSOR_Y = 0x78e6;
const VIEW_X = 0x78ee;
const VIEW_Y = 0x78f0;
const GROUP = 0x7b24;
const MEMBER = 0x7b68;
const STEP = 0x7afa;
const GROUP_COUNT = 0x20e6;
const GROUP_SIZES = 0x226e;
const OBJECT_TABLE = 0x7b7e;
const HIDDEN = 0x20de;
const SHADED_DRAWING = 0x7afe;
const HIDDEN_DRAWING = 0x7b6c;
const PLAYER_GROUP = 0x7b3e;
const RECORD_SIZE = 162;
const PARTY_BASE = 0x6df7;
const HEAP_HEAD = 0x6cf4;
const HEAP_AREA = 0xc000;
const ITEM_SOURCE = 0x9000;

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

function scribble(memory: Uint8Array, next: () => number): void {
  for (let k = 0; k < SEGMENT_SIZE; k++) memory[VIDEO_BASE + k] = next() & 0xff;
}

function screenDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
  return -1;
}

function firstDifference(a: Uint8Array, b: Uint8Array, ignore: readonly number[] = []): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (!ignore.includes(k) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
}

const READ_KEY = 0x6724;
const VIDEO_MODE = 0x20d8;
const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const PARTY_MODE = 0x6df2;
const DUNGEON_SELECTOR = 0x7311;
const SQUARE_FLAGS = 0x7c83;
const DOS_FLAGS = 0x6d0b;
const LETTERS = 'abcdefghABCDEFGHxXpPz1239 '.split('').map((c) => c.charCodeAt(0));
const TAIL_KEYS = 40;

function keyStream(seed: number, tail: readonly number[]): () => number {
  const next = sequence(seed * 31 + 7);
  let count = 0;
  return () => {
    const at = count++;
    return at < TAIL_KEYS ? LETTERS[next() % LETTERS.length] : tail[(at - TAIL_KEYS) % tail.length];
  };
}

function environment(memory: Uint8Array, events: Event[], keys: () => number): Environment {
  return Object.assign(view(memory), {
    emit: (event: Event) => {
      events.push(event);
    },
    key: () => keys() & 0xff,
  });
}

describe('square routine library against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');

  const build = (letter: number): DungeonMachine => {
    const name = String.fromCharCode(97 + letter);
    const records = start!.characters.map((c) => c.record);
    return new DungeonMachine({
      exe: exe!,
      letter,
      map: dos!.read(`dmap${name}.src`),
      extras: dos!.read(`hardata${name}.src`),
      settings: dos!.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
      records,
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
  };

  const scatter = (machine: DungeonMachine, next: () => number, crowded: boolean): void => {
    const ds = view(machine.cpu.memory);
    const groups = ds.read(GROUP_COUNT, 2);
    const table = ds.read(OBJECT_TABLE, 2);
    let total = 0;
    for (let g = 0; g < groups; g++) total += ds.read(GROUP_SIZES + g, 1);
    const span = crowded ? 3 : 30;
    for (let k = 0; k < total; k++) {
      const roll = next();
      if (roll % 11 === 0) {
        ds.write(table + 4 * k, 1, 0xff);
        ds.write(table + 4 * k + 1, 1, 0xff);
      } else {
        ds.write(table + 4 * k, 1, 4 + (roll % span));
        ds.write(table + 4 * k + 1, 1, 4 + ((roll >> 8) % span));
      }
      ds.write(table + 4 * k + 2, 1, next() & 0x7f);
      ds.write(table + 4 * k + 3, 1, next() & 0xff);
    }
    const map = ds.read(0x7b82, 2);
    for (let k = 0; k < 900; k++) ds.write(map + k, 1, next() & 0xff);
    ds.write(HIDDEN, 2, next() % 3 === 0 ? 1 : 0);
    ds.write(SHADED_DRAWING, 2, next() % 3 === 0 ? 1 : 0);
    ds.write(HIDDEN_DRAWING, 2, next() % 7 === 0 ? 1 : 0);
    ds.write(PLAYER_GROUP, 2, next() % (groups + 1));
  };

  const aim = (machine: DungeonMachine, next: () => number): void => {
    const ds = view(machine.cpu.memory);
    const groups = ds.read(GROUP_COUNT, 2);
    const table = ds.read(OBJECT_TABLE, 2);
    const group = next() % (groups + (next() % 5 === 0 ? 2 : 0));
    const size = group < groups ? ds.read(GROUP_SIZES + group, 1) : 3;
    const member = next() % (size + (next() % 5 === 0 ? 2 : 0) || 1);
    let before = 0;
    for (let g = 0; g < Math.min(group, groups); g++) before += ds.read(GROUP_SIZES + g, 1);
    const at = table + 4 * (before + member);
    ds.write(GROUP, 2, group);
    ds.write(MEMBER, 2, member);
    if (next() % 4 !== 0) {
      ds.write(CURSOR_X, 2, ds.read(at & 0xffff, 1));
      ds.write(CURSOR_Y, 2, ds.read((at + 1) & 0xffff, 1));
    } else {
      ds.write(CURSOR_X, 2, next() % 34);
      ds.write(CURSOR_Y, 2, next() % 34);
    }
    const x = ds.read(CURSOR_X, 2);
    const y = ds.read(CURSOR_Y, 2);
    ds.write(VIEW_X, 2, Math.max(0, x - (next() % 22)));
    ds.write(VIEW_Y, 2, Math.max(0, y - (next() % 12)));
    ds.write(STEP, 2, next() % 8);
  };

  const check = (
    name: string,
    segment: number,
    address: number,
    args: () => number[],
    run: (ds: DataSegment) => number,
    prepare: (m: DungeonMachine, n: () => number) => void,
  ) => {
    const mismatches: string[] = [];
    const base = build(0);
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      prepare(base, next);
      scribble(base.cpu.memory, next);
      const copy = base.cpu.memory.slice();
      const expected = callFar(base.cpu, segment, address, args());
      const actual = run(view(copy));
      const differs = firstDifference(base.cpu.memory, copy);
      const painted = screenDifference(base.cpu.memory, copy);
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (actual !== expected) mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return mismatches;
  };

  const arrangeParty = (m: DungeonMachine, next: () => number): void => {
    const ds = view(m.cpu.memory);
    for (let c = 0; c < 8; c++) {
      const roll = next();
      ds.write(PARTY_BASE + c * RECORD_SIZE + 0x1f, 1, [0, 1, 1, 2, 3, 5][roll % 6]);
      ds.write(PARTY_BASE + c * RECORD_SIZE + 0x2c, 1, (roll >> 8) % 4);
      ds.write(SQUARE_FLAGS + c * 0x32, 1, (roll >> 12) % 3);
    }
    ds.write(PARTY_MODE, 1, 2 + (next() % 3));
    ds.write(DUNGEON_SELECTOR, 1, next() % 3);
    ds.write(VIDEO_MODE, 2, [0xffff, 0x48, 0x81, 1, 2, 3, 4, 0x84][next() % 8]);
    ds.write(WINDOW_ROW, 2, next() % 30);
    ds.write(WINDOW_COLUMN, 2, 0x20 + (next() % 12));
    ds.write(DOS_FLAGS, 1, next() & 0xfd);
  };

  const checkScreen = (
    name: string,
    segment: number,
    address: number,
    args: () => number[],
    run: (env: Environment) => number,
    prepare: (m: DungeonMachine, n: () => number) => void,
    tail: readonly number[],
    ignore: readonly number[] = [],
    compareResult = true,
    compareScreen = true,
  ) => {
    const mismatches: string[] = [];
    const base = build(0);
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      base.events.length = 0;
      arrangeParty(base, next);
      prepare(base, next);
      scribble(base.cpu.memory, next);
      const interpreted = keyStream(trial + 1, tail);
      base.cpu.hooks.set(READ_KEY, (c) => {
        c.r[0] = interpreted() & 0xff;
      });
      const copy = base.cpu.memory.slice();
      const expected = callFar(base.cpu, segment, address, args());
      const events: Event[] = [];
      const actual = run(environment(copy, events, keyStream(trial + 1, tail)));
      const differs = firstDifference(base.cpu.memory, copy, ignore);
      const painted = compareScreen ? screenDifference(base.cpu.memory, copy) : -1;
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (painted >= 0) mismatches.push(`${name} trial ${trial}: screen differs at 0x${painted.toString(16)}`);
      else if (compareResult && actual !== expected) mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      else if (JSON.stringify(events) !== JSON.stringify(base.events)) mismatches.push(`${name} trial ${trial}: events differ`);
      if (mismatches.length >= 5) break;
    }
    return mismatches;
  };

  it('lists the party and chooses a character like the program', () => {
    if (!dos) return;
    let skip = 0;
    let flag = 0;
    let who = 0;
    let text = 0;
    let wanted = 0;
    const listed = checkScreen(
      'list',
      0x3a8,
      0x469,
      () => [skip, flag],
      (env) => listParty(env, skip, flag),
      (_m, next) => {
        skip = next() % 10;
        flag = [0, 1, 1, 2, 3, 5][next() % 6];
      },
      [0x78],
      [],
      true,
      false,
    );
    const chosen = checkScreen(
      'choose',
      0x3a8,
      0x384,
      () => [who, text, wanted],
      (env) => chooseMember(env, who, text, wanted),
      (_m, next) => {
        who = [8, 0, 3, 7, 0x0f, 0xff, 12][next() % 7];
        text = next() % 2 === 0 ? 0 : 0x36b6;
        wanted = [0, 1, 1, 2, 3, 5][next() % 6];
      },
      [0x78],
      [],
      true,
      false,
    );
    expect([...listed, ...chosen]).toEqual([]);
  }, 300_000);

  it('runs the leader screen like the program, apart from the stale window argument', () => {
    if (!dos) return;
    const mismatches = checkScreen(
      'leader',
      0x0fb6,
      0x07f5,
      () => [],
      chooseLeader,
      (m, next) => {
        const ds = view(m.cpu.memory);
        const one = next() % 8;
        ds.write(PARTY_BASE + one * RECORD_SIZE + 0x1f, 1, 1);
        ds.write(0x6dea, 1, next() & 0xff);
        ds.write(0x6deb, 1, next() & 0xff);
      },
      [0x61, 0x35, 0x62, 0x37, 0x63, 0x31, 0x64, 0x39, 0x65, 0x32, 0x66, 0x33, 0x67, 0x34, 0x68, 0x36],
      [VIDEO_MODE, VIDEO_MODE + 1],
      true,
      false,
    );
    expect(mismatches).toEqual([]);
  }, 300_000);

  it('clears the window, sets the mode and calls the video interrupt like the program', () => {
    if (!dos) return;
    let value = 0;
    let more = 0;
    const cleared = checkScreen(
      'window',
      0x0594,
      0x0824,
      () => [value],
      (env) => clearWindow(env, value),
      (_m, next) => {
        value = next() % 0x600;
      },
      [0x78],
    );
    const moded = checkScreen(
      'mode',
      0x0594,
      0x0856,
      () => [value],
      (env) => setVideoMode(env, value),
      (_m, next) => {
        value = [0, 1, 2, 3, 4, 5, 0x81, 0x82, 0x83, 0x84, 0x48, 0xffff, next() % 0x600][next() % 13];
      },
      [0x78],
    );
    const called = checkScreen(
      'video',
      0x066e,
      0x000c,
      () => [value, more, 0, 0],
      (env) => callVideo(env, value),
      (_m, next) => {
        value = next() % 0x10000;
        more = next() % 0x10000;
      },
      [0x78],
    );
    expect([...cleared, ...moded, ...called]).toEqual([]);
  }, 300_000);

  it('renames the level files and reports no fight result like the program, whatever it leaves in ax', () => {
    if (!dos) return;
    let pointer = 0;
    const renamed = checkScreen(
      'rename',
      0x1893,
      0x03ac,
      () => [],
      renameLevelFiles,
      () => undefined,
      [0x78],
    );
    const none = checkScreen(
      'result',
      0x0177,
      0x04c0,
      () => [pointer],
      (env) => fightResult(env, pointer),
      (m, next) => {
        pointer = 0x9000 + (next() % 0x100);
        view(m.cpu.memory).write(pointer, 1, 0);
      },
      [0x78],
      [],
      false,
    );
    expect([...renamed, ...none]).toEqual([]);
  }, 300_000);

  it('leaves fight results and level reloads to the host', () => {
    const events: Event[] = [];
    const memory = new Uint8Array(DS_BASE + SEGMENT_SIZE);
    const env = environment(memory, events, () => 0);
    memory[DS_BASE + 0x9000] = 2;
    expect(() => fightResult(env, 0x9000)).toThrow(ScriptError);
    expect(() => reloadLevel()).toThrow(ScriptError);
    expect(events).toEqual([]);
  });

  it('removes objects like the program', () => {
    if (!dos) return;
    expect(
      check(
        'remove',
        0,
        0x790,
        () => [],
        removeObject,
        (m, next) => {
          scatter(m, next, next() % 2 === 0);
          aim(m, next);
        },
      ),
    ).toEqual([]);
  }, 300_000);

  it('places objects like the program', () => {
    if (!dos) return;
    expect(
      check(
        'place',
        0,
        0x743,
        () => [],
        placeObject,
        (m, next) => {
          scatter(m, next, next() % 2 === 0);
          aim(m, next);
          const ds = view(m.cpu.memory);
          const groups = ds.read(GROUP_COUNT, 2);
          const group = ds.read(GROUP, 2);
          const member = ds.read(MEMBER, 2);
          if (group < groups && next() % 3 !== 0) {
            let before = 0;
            for (let g = 0; g < group; g++) before += ds.read(GROUP_SIZES + g, 1);
            const at = ds.read(OBJECT_TABLE, 2) + 4 * (before + member);
            ds.write(at, 1, 0xff);
            ds.write(at + 1, 1, next() % 5 === 0 ? 0 : 0xff);
          }
        },
      ),
    ).toEqual([]);
  }, 300_000);

  it('steps the cursor like the program', () => {
    if (!dos) return;
    expect(
      check(
        'step',
        0,
        0x9d1,
        () => [],
        stepCursor,
        (m, next) => {
          const ds = view(m.cpu.memory);
          ds.write(CURSOR_X, 2, next() % 31);
          ds.write(CURSOR_Y, 2, next() % 31);
          ds.write(STEP, 2, next() % 8);
          ds.write(0x7b62, 2, next() % 3);
        },
      ),
    ).toEqual([]);
  }, 300_000);

  it('gives items like the program', () => {
    if (!dos) return;
    const mismatches: string[] = [];
    for (let who = -1; who <= 8; who++) {
      let source = 0;
      const local = check(
        `give ${who}`,
        0,
        0x5568,
        () => [ITEM_SOURCE, who & 0xffff],
        (ds) => giveItem(ds, source, who & 0xffff),
        (m, next) => {
          const ds = view(m.cpu.memory);
          source = ITEM_SOURCE;
          for (let k = 0; k < 8; k++) ds.write(ITEM_SOURCE + k, 1, k === 0 ? next() % 0x40 : next() & 0xff);
          for (let c = 0; c < 8; c++)
            for (let slot = 0; slot < 10; slot++) {
              const roll = next();
              ds.write(PARTY_BASE + c * RECORD_SIZE + 0x52 + slot * 8, 1, roll % 3 === 0 ? 0xff : roll % 0x40);
              ds.write(PARTY_BASE + c * RECORD_SIZE + 0x52 + slot * 8 + 7, 1, (roll >> 8) & 0xff);
            }
          for (let slot = 0; slot < 18; slot++) {
            const roll = next();
            ds.write(0x7319 + slot * 8, 1, roll % 4 === 0 ? 0xff : roll % 0x40);
          }
        },
      );
      mismatches.push(...local);
    }
    expect(mismatches).toEqual([]);
  }, 300_000);

  it('frees blocks like the program', () => {
    if (!dos) return;
    let pointer = 0;
    let size = 0;
    const mismatches = check(
      'free',
      0x21ba,
      0xc,
      () => [pointer, size],
      (ds) => heapFree(ds, pointer, size),
      (m, next) => {
        const ds = view(m.cpu.memory);
        let at = HEAP_AREA + 0x20 * (next() % 4);
        let previous = HEAP_HEAD;
        const nodes = 1 + (next() % 5);
        let total = 0;
        for (let k = 0; k < nodes; k++) {
          const length = 4 + 2 * (next() % 30);
          ds.write(previous, 2, at);
          ds.write(at, 2, 0);
          ds.write(at + 2, 2, length);
          total += length;
          previous = at;
          at += length + (next() % 3 === 0 ? 0 : 2 * (next() % 20));
        }
        ds.write(HEAP_HEAD + 2, 2, total);
        pointer = HEAP_AREA + (next() % 0x180);
        size = 2 * (next() % 40) + (next() % 5 === 0 ? 1 : 0);
      },
    );
    expect(mismatches).toEqual([]);
  }, 300_000);

  it('describes, paints and rebuilds squares like the program', () => {
    if (!dos) return;
    const setup = (m: DungeonMachine, next: () => number) => {
      scatter(m, next, next() % 2 === 0);
      aim(m, next);
      view(m.cpu.memory).write(GROUP, 2, next() % 256);
    };
    expect([
      ...check('describe', 0, 0x8dd, () => [], describeSquare, setup),
      ...check('paint', 0, 0x8c9, () => [], paintSquare, setup),
      ...check('rebuild', 0, 0x83f, () => [], rebuildOccupants, setup),
    ]).toEqual([]);
  }, 300_000);

  it('fills memory and recentres the view like the program', () => {
    if (!dos) return;
    let destination = 0;
    let value = 0;
    let count = 0;
    const filled = check(
      'fill',
      0,
      0x1410,
      () => [destination, value, count],
      (ds) => fillBytes(ds, destination, value, count),
      (m, next) => {
        destination = 0x9000 + (next() % 0x400);
        value = next() % 0x300;
        count = next() % 90;
        if (next() % 50 === 0) destination = 0xffe0 + (next() % 0x20);
        void m;
      },
    );
    const centred = check(
      'centre',
      0,
      0x1154,
      () => [],
      centerView,
      (m, next) => {
        scatter(m, next, next() % 2 === 0);
        aim(m, next);
        view(m.cpu.memory).write(0x7b00, 2, next() % 40);
      },
    );
    expect([...filled, ...centred]).toEqual([]);
  }, 300_000);

  it('pays amounts like the program', () => {
    if (!dos) return;
    let who = 0;
    let top = 0;
    let amount = 0;
    const mismatches = check(
      'pay',
      0x1939,
      0x5c,
      () => [who, top, amount],
      (ds) => payAmount(ds, who, top, amount),
      (m, next) => {
        const ds = view(m.cpu.memory);
        who = next() % 8;
        top = next() % 4;
        amount = next() % 60;
        for (let k = 0; k < 4; k++) ds.write(PARTY_BASE + who * RECORD_SIZE + 0x25 + k, 1, next() % 3 === 0 ? 0 : next() & 0xff);
      },
    );
    expect(mismatches).toEqual([]);
  }, 300_000);

  const arrangeSight = (m: DungeonMachine, next: () => number): void => {
    const ds = view(m.cpu.memory);
    scatter(m, next, next() % 3 === 0);
    const groups = ds.read(GROUP_COUNT, 2);
    const sizeOf = (g: number): number => ds.read(GROUP_SIZES + g, 1);
    const observerGroup = next() % groups;
    const targetGroup = next() % groups;
    ds.write(0x7b14, 2, observerGroup);
    ds.write(0x7b10, 2, next() % 7 === 0 ? 0xff : next() % (sizeOf(observerGroup) || 1));
    ds.write(0x7b16, 2, targetGroup);
    ds.write(0x7b12, 2, next() % (sizeOf(targetGroup) || 1));
    ds.write(CURSOR_X, 2, 4 + (next() % 30));
    ds.write(CURSOR_Y, 2, 4 + (next() % 30));
    ds.write(0x78d8, 2, next() % 4);
    ds.write(0x7b4e, 2, [1, 2, 3, 5, 8, 0x10, 0x20, 0x7f, 0x80, 0x90][next() % 10]);
    ds.write(0x7b26, 2, next() % 0x100);
    ds.write(0x7b46, 2, next() % 8 === 0 ? next() % 0x200 : next() % 8);
    ds.write(0x7b48, 2, [0, 1, 2, 0x40, 0x7e, 0x7f, 0x80][next() % 7]);
    ds.write(0x7b92, 2, next() % 0x100);
    for (let k = 0; k < 8; k++) ds.write(0x220e + k, 1, next() % 3 === 0 ? 0 : next() & 0x3f);
    for (let k = 0x19; k < 0x40; k++) ds.write(0x2272 + k, 1, next() % 3 === 0 ? 1 : 0);
    const tiles = ds.read(0x7b7a, 2);
    for (let k = 0; k < 0x80; k++) {
      ds.write(tiles + 4 * k + 1, 1, next() % 0x30);
      ds.write(tiles + 4 * k + 2, 1, next() % 0x20);
    }
  };

  const checkSight = (
    name: string,
    address: number,
    run: (ds: DataSegment) => number,
    compareResult: boolean,
  ): { mismatches: string[]; faults: number; found: number; blocked: number; clear: number } => {
    const mismatches: string[] = [];
    let faults = 0;
    let found = 0;
    let blocked = 0;
    let clear = 0;
    const base = build(0);
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      arrangeSight(base, next);
      const copy = base.cpu.memory.slice();
      base.cpu.s[0] = DS;
      base.cpu.flags &= ~0x400;
      let expected = 0;
      let interpreted = true;
      let reason = '';
      try {
        expected = callFar(base.cpu, 0, address, [], 200_000_000);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        interpreted = false;
        reason = error.message;
      }
      let actual = 0;
      let threw = false;
      try {
        actual = run(view(copy));
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        threw = true;
      }
      if (!interpreted || threw) {
        faults++;
        if (interpreted !== !threw)
          mismatches.push(
            `${name} trial ${trial}: fault in only one of them, program ${interpreted ? 'ran' : `faulted (${reason})`}, engine ${threw ? 'faulted' : 'ran'}`,
          );
        continue;
      }
      const differs = firstDifference(base.cpu.memory, copy);
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (compareResult && actual !== expected) mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      const ds = view(copy);
      found += ds.read(0x7b22, 2) > 0 ? 1 : 0;
      if (ds.read(0x7b2e, 2) === 0) clear++;
      else blocked++;
      if (mismatches.length >= 5) break;
    }
    return { mismatches, faults, found, blocked, clear };
  };

  type Registers = Partial<Record<'ax' | 'cx' | 'dx' | 'bx' | 'si' | 'di', number>>;
  const REGISTER_SLOT = { ax: 0, cx: 1, dx: 2, bx: 3, si: 6, di: 7 } as const;

  const checkRegisters = (
    name: string,
    address: number,
    near: boolean,
    registers: (n: () => number) => Registers,
    args: (n: () => number) => number[],
    run: (ds: DataSegment, regs: Registers, given: number[]) => number,
    compareResult: boolean,
    compareScreen: boolean,
    prepare: (m: DungeonMachine, n: () => number) => void,
    screenRead = false,
  ): { mismatches: string[]; faults: number; compared: number } => {
    const mismatches: string[] = [];
    let faults = 0;
    let compared = 0;
    const base = build(0);
    base.placeParty();
    const snapshot = base.cpu.memory.slice();
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 1);
      base.cpu.memory.set(snapshot);
      prepare(base, next);
      scribble(base.cpu.memory, next);
      const copy = base.cpu.memory.slice();
      base.cpu.s[0] = DS;
      base.cpu.flags &= ~0x400;
      const regs = registers(next);
      for (const [key, value] of Object.entries(regs)) base.cpu.r[REGISTER_SLOT[key as keyof typeof REGISTER_SLOT]] = value & 0xffff;
      const given = args(next);
      let expected = 0;
      let interpreted = true;
      let reason = '';
      try {
        expected = (near ? callNear : callFar)(base.cpu, 0, address, given, 20_000_000);
      } catch (error) {
        if (!(error instanceof CpuError)) throw error;
        interpreted = false;
        reason = error.message;
      }
      let actual = 0;
      let threw = false;
      try {
        const segment = view(copy);
        actual = run(
          screenRead ? { ...segment, peek: (at, offset) => copy[((at << 4) + (offset & 0xffff)) & 0xfffff] } : segment,
          regs,
          given,
        );
      } catch (error) {
        if (!(error instanceof ScriptError)) throw error;
        threw = true;
      }
      if (!interpreted || threw) {
        faults++;
        if (interpreted !== !threw) mismatches.push(`${name} trial ${trial}: fault in only one of them (${reason})`);
        continue;
      }
      const differs = firstDifference(base.cpu.memory, copy);
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (compareScreen && screenDifference(base.cpu.memory, copy) >= 0) mismatches.push(`${name} trial ${trial}: screen differs`);
      else if (compareResult && actual !== (expected & 0xffff))
        mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected & 0xffff}`);
      else compared++;
      if (mismatches.length >= 5) break;
    }
    return { mismatches, faults, compared };
  };

  it('runs the helpers of the board loop like the program', () => {
    if (!dos) return;
    const sight = (name: string): ((ds: DataSegment, args: readonly number[]) => number) => SIGHT_LIBRARY[name];
    const results = {
      advance: checkRegisters(
        'advance',
        0xb2e,
        true,
        (n) => ({ bx: n() % 5 === 0 ? n() % 4 : n() % 2, ax: n() & 0xffff }),
        () => [],
        (ds, regs) => sight('lib_00b2e')(ds, [regs.bx ?? 0, regs.ax ?? 0]),
        true,
        false,
        (m, n) => {
          arrangeSight(m, n);
          const ds = view(m.cpu.memory);
          for (const at of [0x7b08, 0x7b0a, 0x7b0c]) for (let k = 0; k < 4; k++) ds.write(at + k, 1, n() % 5 === 0 ? 0xff : n() & 0xff);
          for (let k = 0; k < 4; k++) ds.write(0x7b0e + k, 1, n() % 2);
        },
      ),
      slope: checkRegisters(
        'slope',
        0x1091,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_01091')(ds, []),
        true,
        false,
        (m, n) => {
          arrangeSight(m, n);
          const ds = view(m.cpu.memory);
          ds.write(0x7b72, 2, n() % 0x90);
          ds.write(0x7b76, 2, n() % 0x90);
        },
      ),
      occupants: checkRegisters(
        'occupants',
        0x11f0,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_011f0')(ds, []),
        true,
        false,
        arrangeSight,
      ),
      port: checkRegisters(
        'port',
        0x1575,
        false,
        () => ({}),
        (n) => [n() & 0xffff],
        (ds, _regs, given) => sight('lib_01575')(ds, given),
        true,
        false,
        arrangeSight,
      ),
      copy: checkRegisters(
        'copy',
        0x1540,
        false,
        () => ({}),
        (n) => [n() % 3 === 0 ? 0xb800 : DS, 0x8000 + (n() % 0x300), 0x8000 + (n() % 0x300), n() % 96],
        (ds, _regs, given) => sight('lib_01540')(ds, given),
        false,
        true,
        arrangeSight,
      ),
      column: checkRegisters(
        'column',
        0x6ef,
        true,
        (n) => ({ bx: n() % 20 }),
        () => [],
        (ds, regs) => sight('lib_006ef')(ds, [regs.bx ?? 0]),
        true,
        true,
        (m, n) => {
          scatter(m, n, n() % 2 === 0);
          aim(m, n);
          const ds = view(m.cpu.memory);
          ds.write(0x78ee, 2, n() % 40);
          ds.write(0x78f0, 2, n() % 40);
        },
      ),
    };
    for (const [name, result] of Object.entries(results)) expect({ name, mismatches: result.mismatches }).toEqual({ name, mismatches: [] });
    expect(Object.fromEntries(Object.entries(results).map(([n, r]) => [n, [r.compared > TRIALS / 2, r.faults < TRIALS / 4]]))).toEqual({
      advance: [true, true],
      slope: [true, true],
      occupants: [true, true],
      port: [true, true],
      copy: [true, true],
      column: [true, true],
    });
  }, 600_000);

  it('scrolls and shifts the screen like the program, screen memory included', () => {
    if (!dos) return;
    const sight = (name: string): ((ds: DataSegment, args: readonly number[]) => number) => SIGHT_LIBRARY[name];
    const sizes = (m: DungeonMachine, n: () => number): void => {
      const ds = view(m.cpu.memory);
      const wide = n() % 200 === 0;
      ds.write(0x7b62, 2, wide ? n() & 0xffff : n() % 24);
    };
    const results = {
      scrollDown: checkRegisters(
        'scroll down',
        0x540,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_00540')(ds, []),
        true,
        true,
        sizes,
        true,
      ),
      scrollUp: checkRegisters(
        'scroll up',
        0x570,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_00570')(ds, []),
        true,
        true,
        sizes,
        true,
      ),
      shiftDown: checkRegisters(
        'shift down',
        0x507,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_00507')(ds, []),
        true,
        true,
        sizes,
        true,
      ),
      shiftUp: checkRegisters(
        'shift up',
        0x524,
        true,
        () => ({}),
        () => [],
        (ds) => sight('lib_00524')(ds, []),
        true,
        true,
        sizes,
        true,
      ),
    };
    for (const [name, result] of Object.entries(results)) expect({ name, mismatches: result.mismatches }).toEqual({ name, mismatches: [] });
    console.log(
      `screen helper trials ${TRIALS}: ${Object.entries(results)
        .map(([name, r]) => `${name} compared ${r.compared} faults ${r.faults}`)
        .join(', ')}`,
    );
    for (const result of Object.values(results)) expect(result.compared).toBeGreaterThan(TRIALS / 2);
  }, 1_800_000);

  it('lists what can be seen from a square like the program', () => {
    if (!dos) return;
    const listed = checkSight('seen', 0xf0d, listSeen, true);
    const single = checkSight(
      'sight',
      0xc55,
      (ds) => {
        canSee(ds);
        return 0;
      },
      false,
    );
    console.log(
      `sight trials ${TRIALS}: lists with entries ${listed.found}, faults ${listed.faults}; single checks clear ${single.clear}, blocked ${single.blocked}, faults ${single.faults}`,
    );
    expect([...listed.mismatches, ...single.mismatches]).toEqual([]);
    expect(listed.found).toBeGreaterThan(0);
    expect(single.clear).toBeGreaterThan(0);
    expect(single.blocked).toBeGreaterThan(0);
  }, 300_000);

  it('draws glyphs on the screen like the program and leaves the data segment alone', () => {
    if (!dos) return;
    const machine = build(0);
    machine.placeParty();
    const snapshot = machine.cpu.memory.slice();
    let changed = 0;
    for (let trial = 0; trial < TRIALS; trial++) {
      const next = sequence(trial + 5);
      machine.cpu.memory.set(snapshot);
      scribble(machine.cpu.memory, next);
      const copy = machine.cpu.memory.slice();
      const wide = trial % 7 === 0;
      const row = wide ? next() & 0xffff : next() % 25;
      const column = wide ? next() & 0xffff : next() % 40;
      const glyph = next() & (trial % 5 === 0 ? 0xffff : 0xff);
      callFar(machine.cpu, 0, 0x1276, [row, column, glyph]);
      drawGlyph(view(copy), row, column, glyph);
      expect(firstDifference(machine.cpu.memory, snapshot, [])).toBe(firstDifference(copy, snapshot, []));
      expect(firstDifference(machine.cpu.memory, copy)).toBe(-1);
      expect(screenDifference(machine.cpu.memory, copy)).toBe(-1);
      if (screenDifference(machine.cpu.memory, snapshot) >= 0) changed++;
    }
    expect(changed).toBeGreaterThan(TRIALS / 2);
  }, 300_000);
});
