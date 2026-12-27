import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop, type LoopSnapshot } from '../src/game/dungeonLoop.ts';
import { FACING_BYTE, type AlterDialog } from '../src/game/dungeon/movement.ts';
import type { DungeonExtras } from '../src/game/model.ts';
import {
  Shadow,
  compare,
  covers,
  describe as line,
  frameOf,
  programTexts,
  replay,
  stateOf,
  tidy,
  type Frame,
} from '../src/ui/dungeonShadow.ts';

const images = findImages();
const dos = images.dos;
const data = dos ? loadGameData(images) : undefined;
const NO_EXTRAS: DungeonExtras = { layers: [], records: new Uint8Array(0) };

function record(column: number, row: number, facing: number): Uint8Array {
  const bytes = new Uint8Array(160);
  bytes[79] = column;
  bytes[80] = row;
  bytes[81] = facing;
  bytes[0x19] = 20;
  bytes[0x1f] = 1;
  return bytes;
}

function frame(): Frame {
  return {
    active: 0,
    clock: [1, 2, 3, 4],
    tiles: new Uint8Array(900),
    settings: new Uint8Array(200),
    records: [record(3, 4, 0)],
    trail: new Uint8Array(900).fill(8),
    light: { word: 0, foxfire: false, unknown: [0, 0, 0, 0, 0, 0, 0, 0] },
    lead: 0,
    poison: [0],
    poisonLife: [0],
    poisonWounds: [0],
  };
}

function snapshot(texts: string[], extra: Partial<LoopSnapshot> = {}): LoopSnapshot {
  return {
    column: 0,
    row: 0,
    facing: 0,
    leader: 0,
    selector: 1,
    dungeon: 0,
    events: texts.map((text) => ({ kind: 'text' as const, text })),
    drawn: 0,
    ...extra,
  };
}

describe('the engine check helpers', () => {
  it('covers the keys the engine knows and nothing else', () => {
    for (const key of ['8', '2', '<', '>', ',', '.', 'w', 'N', 'a']) expect(covers(key.charCodeAt(0), true, undefined)).toBe(true);
    for (const key of ['e', 'c', 's', 'f', 't', 'o', '?', '/', '\r']) expect(covers(key.charCodeAt(0), true, undefined)).toBe(true);
    for (const key of ['m', '\u001b', 'b', 'x', 'i']) expect(covers(key.charCodeAt(0), true, undefined)).toBe(false);
    expect(covers(13, true, undefined, false)).toBe(false);
    expect(covers('8'.charCodeAt(0), false, undefined)).toBe(false);
  });

  it('takes every key in a dialog except Escape', () => {
    const dialog: AlterDialog = { step: 'who' };
    expect(covers('x'.charCodeAt(0), false, dialog)).toBe(true);
    expect(covers(27, false, dialog)).toBe(false);
  });

  it('replays the recorded draws in order, reduced to the range asked, and notes what was asked', () => {
    const replayed = replay([
      { most: 99, value: 40 },
      { most: 1, value: 1 },
    ]);
    expect(replayed.random(99)).toBe(40);
    expect(replayed.random(1)).toBe(1);
    expect(replayed.random(5)).toBe(0);
    expect(replayed.asked).toEqual([99, 1, 5]);
    expect(replay([{ most: 120, value: 100 }]).random(10)).toBe(100 % 11);
  });

  it('compares texts without regard to whitespace or control characters', () => {
    expect(tidy(['  a\u0001  b ', '', '\u0002'])).toEqual(['a b']);
    expect(programTexts(snapshot(['x\u0001 ', '  ', 'y  z']))).toEqual(['x', 'y z']);
  });

  it('reports every kind of difference with the engine and program values', () => {
    const before = frame();
    const after = frame();
    const state = stateOf(before, 0, NO_EXTRAS, undefined);
    expect(compare(0x38, state, before, after)).toEqual([]);
    state.records[0][FACING_BYTE] = 2;
    state.active = 1;
    state.world.tiles[31] = 5;
    state.trail[7] = 1;
    after.clock = [1, 2, 3, 5];
    after.light.foxfire = true;
    after.light.word = 4;
    after.lead = 10;
    const found = compare(0x38, state, before, after).map((d) => d.what);
    expect(found).toEqual([
      'active character',
      'character 1 (column, row, facing, life, status, in use, bytes 0x20 and 0x30)',
      'map flags at column 1, row 1',
      'follower buffer at 7',
      'clock',
      'light',
      'foxfire',
      'passage lead byte',
    ]);
    expect(line({ key: 0x38, what: 'x', engine: '1', program: '2' })).toBe('8: x: engine 1, program 2');
  });

  it('skips keys it does not cover and takes the order prompt from the texts', () => {
    let captured = 0;
    const shadow = new Shadow({
      capture: () => {
        captured++;
        return frame();
      },
      extras: () => NO_EXTRAS,
      dungeon: 0,
    });
    shadow.begin(0x65);
    shadow.finish(snapshot(['Searching', 'Type order (<,>, ? for help)']));
    expect(shadow.compared).toBe(0);
    expect(shadow.skipped).toBe(1);
    expect(shadow.differences).toBe(0);
    expect(captured).toBeGreaterThan(0);
  });

  it('records a failure as a shadow error and stops after three', () => {
    const shadow = new Shadow({
      capture: () => {
        throw new Error('broken');
      },
      extras: () => NO_EXTRAS,
      dungeon: 0,
    });
    for (let k = 0; k < 5; k++) {
      shadow.begin(0x38);
      shadow.finish(snapshot([]));
    }
    expect(shadow.errors).toBe(3);
    expect(shadow.enabled).toBe(false);
    expect(shadow.found[0].what).toBe('shadow error');
    expect(shadow.found[0].program).toBe('broken');
    expect(shadow.summary()).toContain('stopped after errors');
  });
});

function build(
  party: number,
  seed: number,
  watch: (most: number, value: number) => void,
  entry?: Entry,
  casting = false,
  inline = false,
): DungeonLoop {
  const files = dos!;
  const start = data!.startParty.dos!;
  let state = seed;
  return new DungeonLoop({
    exe: files.read('wc.exe'),
    letter: 0,
    map: files.read('dmapa.src').slice(0, 900),
    extras: files.read('hardataa.src'),
    settings: files.read('ddata.src'),
    records: start.characters.slice(0, party).map((c) => {
      const bytes = c.record.slice();
      if (casting) {
        bytes[0x20] = 9;
        bytes[0x4c] = 80;
      }
      return bytes;
    }),
    header: start.header,
    random: (most) => {
      state = (state * 1103515245 + 12345) & 0x7fffffff;
      const value = Math.floor(state / 65536) % (most + 1);
      watch(most, value);
      return value;
    },
    files,
    entry: entry ?? data!.dungeonEntries.dos!.A[0],
    inline,
  });
}

type Entry = { columns: number[]; rows: number[]; facing: number[] };

function drive(
  party: number,
  keys: string,
  tamper?: (taken: Frame) => void,
  entry?: Entry,
  casting = false,
  camp?: 'hook' | 'menu',
): Shadow {
  const loops: { loop?: DungeonLoop } = {};
  const shadow: { value?: Shadow } = {};
  const loop = build(party, 7, (most, value) => shadow.value?.record(most, value), entry, casting, camp === 'menu');
  loops.loop = loop;
  let calls = 0;
  shadow.value = new Shadow({
    capture: () => {
      const taken = frameOf(loop, party);
      calls++;
      if (tamper && calls % 2 === 1 && calls > 2) tamper(taken);
      return taken;
    },
    extras: (dungeon) => data!.dungeons[dungeon].extras.dos,
    dungeon: 0,
    ...(camp ? { camp } : {}),
  });
  loop.start();
  loop.snapshot();
  for (const key of keys) {
    const code = key.charCodeAt(0);
    shadow.value.begin(code);
    loop.press(code);
    shadow.value.finish(loop.snapshot());
  }
  return shadow.value;
}

const SCRIPT = 'a8826<<>>8w8nn82<8>8wa8x8a8f8ap8i8';

describe.skipIf(!dos)('the engine check against the DOS program', () => {
  for (const party of [1, 3, 8]) {
    it(`finds no difference over scripted keys with ${party} character${party === 1 ? '' : 's'}`, () => {
      const shadow = drive(party, SCRIPT);
      expect(shadow.found).toEqual([]);
      expect(shadow.differences).toBe(0);
      expect(shadow.compared).toBeGreaterThan(10);
      expect(shadow.errors).toBe(0);
    });
  }

  const DOOR: Entry = { columns: [13], rows: [16], facing: [2] };
  const TALK: Entry = { columns: [11], rows: [4], facing: [0] };
  const SEQUENCES: [string, string, Entry | undefined, boolean?][] = [
    ['search, help pages and Return', 'a8e<e>e?\r\r\r8e/\r', undefined],
    ['party list and leaving it', 'acxcax', undefined],
    ['spell dialog', 'asxsfsnsxsfsnsx', undefined, true],
    ['talking where nobody answers', 'a8t<t>t', undefined],
    ['talking in front of a talk square', 'atat', TALK],
    ['opening a door with answers', 'aoyoyonoyoy', DOOR],
    ['opening a door, ordering in between', 'aoy8o<oynoy', DOOR],
  ];
  for (const party of [1, 3, 8]) {
    for (const [name, keys, entry, casting] of SEQUENCES) {
      it(`finds no difference for ${name} with ${party} character${party === 1 ? '' : 's'}`, () => {
        const shadow = drive(party, keys, undefined, entry, casting);
        expect(shadow.found).toEqual([]);
        expect(shadow.differences).toBe(0);
        expect(shadow.errors).toBe(0);
        expect(shadow.compared).toBeGreaterThan(1);
      });
    }
  }

  it('counts what it skips by reason', () => {
    const shadow = drive(3, 'atat', undefined, { columns: [11], rows: [4], facing: [0] });
    expect(shadow.reasons['first key']).toBe(1);
    expect(shadow.reasons['routine event']).toBeGreaterThan(0);
    expect(shadow.skips()).toContain('routine event');
    const sheet = drive(3, 'acx');
    expect(sheet.reasons['handover']).toBeUndefined();
    const hand = drive(3, 'aca');
    expect(hand.reasons['handover']).toBe(1);
    expect(hand.skipped).toBe(Object.values(hand.reasons).reduce((sum, count) => sum + count, 0));
  });

  const KINDS: [string, string, Entry | undefined, (taken: Frame) => void, string, string][] = [
    ['search', 'ae8e', undefined, (taken) => (taken.lead = 7), 'passage lead byte', 'e'],
    ['help', 'a?\r', undefined, (taken) => (taken.lead = 7), 'passage lead byte', '\r'],
    ['party list', 'acx', undefined, (taken) => (taken.records[0][0x20] ^= 1), 'bytes 0x20 and 0x30', 'x'],
    ['spell', 'asfs', undefined, (taken) => (taken.light.foxfire = !taken.light.foxfire), 'foxfire', 'f'],
    ['talk', 'at', { columns: [3], rows: [3], facing: [0] }, (taken) => (taken.clock[0] ^= 1), 'clock', 't'],
    ['door', 'aon', { columns: [13], rows: [16], facing: [2] }, (taken) => (taken.light.word ^= 1), 'light', 'o'],
  ];
  for (const [name, keys, entry, tamper, what, last] of KINDS) {
    it(`reports a corrupted engine state in a ${name} command`, () => {
      expect(drive(3, keys, undefined, entry, true).differences).toBe(0);
      const bad = drive(3, keys, tamper, entry, true);
      expect(bad.found.some((d) => d.key === last.charCodeAt(0) && d.what.includes(what))).toBe(true);
    });
  }

  it('walks through the keys it does not cover and carries on comparing', () => {
    const shadow = drive(3, 'a88e\u001b8?8o\u001b82<');
    expect(shadow.differences).toBe(0);
    expect(shadow.skipped).toBeGreaterThan(0);
    expect(shadow.compared).toBeGreaterThan(3);
  });

  it('reports a corrupted engine state as a difference', () => {
    const shadow = drive(1, 'a<<>><>8');
    expect(shadow.differences).toBe(0);
    const bad = drive(1, 'a<<>><>8', (taken) => (taken.records[0][FACING_BYTE] = (taken.records[0][FACING_BYTE] + 2) & 7));
    expect(bad.differences).toBeGreaterThan(0);
    expect(bad.found[0].what).toContain('character 1');
    expect(bad.summary()).toMatch(/Engine check: \d+ keys compared, \d+ differences/);
  });
});

describe.skipIf(!dos)('the engine check of the camp and Escape against the DOS program', () => {
  const HOOK = ['amxxaa', 'amzaa8', 'a?\u001b8?\r\u001b8'];
  const MENU = ['amxnxnxyaa', 'amttzttxnxyaa8', 'amvvxnxyb8', 'amzxyx8c8', 'amxyxzb<8', 'amhzqxxyaa', 'amhXpxuxxyaa', 'amczxcXxyaa'];
  for (const party of [1, 3, 8]) {
    for (const keys of HOOK) {
      it(`compares the camp hook and Escape in ${JSON.stringify(keys)} with ${party} character${party === 1 ? '' : 's'}`, () => {
        const shadow = drive(party, keys, undefined, undefined, false, 'hook');
        expect(shadow.found).toEqual([]);
        expect(shadow.differences).toBe(0);
        expect(shadow.errors).toBe(0);
        expect(shadow.reasons['fight, camp or stairs']).toBeUndefined();
        expect(shadow.reasons['uncovered key']).toBeUndefined();
        expect(shadow.compared).toBeGreaterThan(3);
      });
    }
    for (const keys of MENU) {
      it(`compares the program's camp menu in ${JSON.stringify(keys)} with ${party} character${party === 1 ? '' : 's'}`, () => {
        const shadow = drive(party, keys, undefined, undefined, false, 'menu');
        expect(shadow.found).toEqual([]);
        expect(shadow.differences).toBe(0);
        expect(shadow.errors).toBe(0);
        expect(shadow.reasons['fight, camp or stairs']).toBeUndefined();
        expect(shadow.compared).toBeGreaterThan(3);
      });
    }
  }

  it('compares Escape inside the prompts of first aid, prayer and curing', () => {
    for (const keys of ['amh\u001bxxyaa8', 'amp\u001bxxyaa8', 'amu\u001bxxyaa8', 'amc\u001bxxyaa8']) {
      const shadow = drive(3, keys, undefined, undefined, false, 'menu');
      expect(shadow.differences).toBe(0);
      expect(shadow.reasons['uncovered key'], keys).toBeUndefined();
    }
  });

  it('hands the chosen character of first aid, prayer, curing and the camp check to the program', () => {
    for (const keys of ['amha', 'ampb', 'amuc', 'amca', 'ams']) {
      const shadow = drive(3, `${keys}aa8`, undefined, undefined, false, 'menu');
      expect(shadow.differences).toBe(0);
      expect(shadow.reasons['handover'], keys).toBeGreaterThan(0);
    }
  });

  it('hands the camp screens it does not port to the program and resumes at the order prompt', () => {
    const shadow = drive(3, 'amsxyaa8', undefined, undefined, false, 'menu');
    expect(shadow.differences).toBe(0);
    expect(shadow.reasons['handover']).toBe(1);
    expect(shadow.compared).toBeGreaterThan(0);
  });

  it('skips Escape at the order prompt as an uncovered key when the camp is not wired', () => {
    const shadow = drive(3, 'a8\u001b8');
    expect(shadow.reasons['uncovered key']).toBe(1);
  });

  it('reports a corrupted engine state in the camp keys', () => {
    expect(drive(3, 'amxxa', undefined, undefined, false, 'hook').differences).toBe(0);
    const bad = drive(3, 'amxxa', (taken) => (taken.records[0][0x30] ^= 1), undefined, false, 'hook');
    expect(bad.differences).toBeGreaterThan(0);
    const menu = drive(3, 'amxy', (taken) => (taken.records[1][0x20] ^= 1), undefined, false, 'menu');
    expect(menu.differences).toBeGreaterThan(0);
    const poisoned = drive(3, 'amxn', (taken) => (taken.poison[0] = 3), undefined, false, 'menu');
    expect(poisoned.differences).toBeGreaterThan(0);
    expect(poisoned.lines().some((line) => line.includes('poison rounds'))).toBe(true);
  });
});
