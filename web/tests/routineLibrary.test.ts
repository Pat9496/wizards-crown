import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { callFar } from '../src/game/dosMachine.ts';
import {
  centerView,
  describeSquare,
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

const DS = 0x2225;
const DS_BASE = DS * 16;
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
  };
}

function firstDifference(a: Uint8Array, b: Uint8Array): number {
  for (let k = 0; k < SEGMENT_SIZE; k++) if (a[DS_BASE + k] !== b[DS_BASE + k]) return k;
  return -1;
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
      const copy = base.cpu.memory.slice();
      const expected = callFar(base.cpu, segment, address, args());
      const actual = run(view(copy));
      const differs = firstDifference(base.cpu.memory, copy);
      if (differs >= 0) mismatches.push(`${name} trial ${trial}: memory differs at 0x${differs.toString(16)}`);
      else if (actual !== expected) mismatches.push(`${name} trial ${trial}: returned ${actual} against ${expected}`);
      if (mismatches.length >= 5) break;
    }
    return mismatches;
  };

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

  it('draws sprites without touching the data segment', () => {
    if (!dos) return;
    const machine = build(0);
    machine.placeParty();
    const snapshot = machine.cpu.memory.slice();
    for (let trial = 0; trial < 50; trial++) {
      const next = sequence(trial + 5);
      machine.cpu.memory.set(snapshot);
      callFar(machine.cpu, 0, 0x1276, [next() % 20, next() % 20, next() % 16]);
      expect(firstDifference(machine.cpu.memory, snapshot)).toBe(-1);
    }
  });
});
