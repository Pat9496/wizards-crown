import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CpuError } from '../src/game/cpu86.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { type Event } from '../src/game/dungeonMachine.ts';
import { CAMP_ENTRIES, runCamp, type CampScripts } from '../src/game/dungeon/fightCamp.ts';
import { QUICK_STACK, dispatchFight, type QuickScripts } from '../src/game/dungeon/quickCombat.ts';
import { SETUP_ENTRY } from '../src/game/dungeon/fightSetup.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { NeedKeys, Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const STACK_FLOOR = 0xe800;
const CASES = process.env.WC_PARITY_FULL ? 64 : 8;
const RECORD_SLOT = 0x52;
const LOSS_FLAG = 0x6df3;
const MALLOC = 0x21736;
const DOS_INTERRUPT = 0x21;
const DOS_OPEN = 0x3d;
const CASE_BIT = 0x20;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const KEY_X = 0x78;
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
const LIVES = [255, 200, 30, 1, 255, 255];
const FLAGS = [undefined, 0, 1, 1, 0, undefined];
const STRENGTHS = [0, 2, 1, 2, 0, 2, 2, 1];
const DUNGEONS = [0, 5, 6];
const PLACES: Record<number, [number, number][]> = {
  5: [
    [3, 17],
    [5, 17],
    [6, 21],
  ],
  6: [
    [12, 2],
    [13, 2],
    [14, 2],
    [15, 2],
  ],
};
const GLUE_FLAG = 0x6df1;
const GLUE_DONE = 0x8bba;
const GLUE_LOST = 0x7311;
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
  argument: number;
}

interface Played {
  loop: DungeonLoop;
  draws: Draw[];
  events: Event[];
  waits: Set<number>;
  setup?: Mark;
  group: number;
  positions: number;
  dispatch?: Mark;
  camp?: Mark;
  exit?: Mark;
  post: Record<string, { entry: Mark; exit?: Mark }>;
  allocations: number[];
  characters: number;
  crashed: boolean;
}

describe.skipIf(!findImages().dos)('the chain from the setup through the quick combat to the camp function against the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const files = { read: (name: string): Uint8Array => dos!.read(name) };
  const lifted = dos
    ? extractFunctions(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
        { setup: SETUP_ENTRY, camp: CAMP_ENTRIES.camp, ...QUICK_STACK, ...POST_TARGETS },
        [SETUP_ENTRY.segment * 16 + SETUP_ENTRY.offset, ...POST_STEPS.slice(0, 2).map(([, address]) => address), 0x18e4e, 0x18f4d],
      )
    : undefined;
  const dispatcher = 0x0177 * 16 + 0x04c0;
  const campEntry = 0x15ce6;

  const play = (seed: number, life: number, flag: number | undefined, camp: number[], strong = 0, dungeon = 0, shift = 0): Played => {
    const next = sequence(seed * 97 + 5);
    const size = PARTY_SIZES[seed % PARTY_SIZES.length];
    const [column, row] = (PLACES[dungeon] ?? POSITIONS)[(seed * 7 + shift) % (PLACES[dungeon] ?? POSITIONS).length];
    const characters = start!.characters.slice(0, size);
    const header = start!.header.slice();
    header[0] = size;
    const random = inRange(seed + 1000 + shift * 7919);
    const draws: Draw[] = [];
    const letters = String.fromCharCode(97 + dungeon);
    const loop = new DungeonLoop({
      exe: exe!,
      letter: dungeon,
      map: dos!.read(`dmap${letters}.src`).slice(0, 900),
      extras: dos!.read(`hardata${letters}.src`),
      settings: dos!.read(dungeon === 0 ? 'ddata.src' : `ddat${letters}.src`),
      records: characters.map((c) => {
        const record = c.record.slice();
        record[24] = life;
        record[25] = life;
        for (let slot = 0; slot < 10; slot++) {
          const at = RECORD_SLOT + slot * 8;
          record[at] = ITEMS[next() % ITEMS.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
        if (strong > 0) {
          for (let k = 21; k < 24; k++) record[k] = 255;
          for (let k = 49; k < 79; k++) record[k] = strong === 1 ? 99 : 255;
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
    let handle = 4;
    const inner = loop.machine.cpu.interrupt;
    loop.machine.cpu.interrupt = (c, number) => {
      const call = c.r[0] >> 8;
      inner?.(c, number);
      if (number === DOS_INTERRUPT && call === DOS_OPEN && (c.flags & 1) === 0) handle = c.r[0];
    };
    loop.start();
    loop.snapshot();
    loop.press(KEY_A);
    const cpu = loop.machine.cpu;
    const played: Played = {
      loop,
      draws,
      events: loop.machine.events,
      waits: new Set(),
      group: 0,
      positions: 0,
      allocations: [],
      post: {},
      characters: size,
      crashed: false,
    };
    const original = cpu.hooks.get(MALLOC);
    cpu.hooks.set(MALLOC, (c) => {
      original?.(c);
      played.allocations.push(c.r[0]);
    });
    const mark = (argument: number): Mark => {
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
        allocations: played.allocations.length,
        argument,
      };
    };
    cpu.landings.set(SETUP_ENTRY.segment * 16 + SETUP_ENTRY.offset, (c) => {
      played.group = c.read16(c.s[2], c.r[4] + 4);
      played.positions = c.read16(c.s[2], c.r[4] + 6);
      played.setup = mark(0);
    });
    cpu.landings.set(dispatcher, (c) => {
      played.dispatch = mark(c.read16(c.s[2], c.r[4] + 4));
    });
    cpu.landings.set(campEntry, (c) => {
      played.camp = mark(0);
      const sp = c.r[4];
      const target = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
      c.landings.set(target, () => {
        played.exit = mark(0);
      });
    });
    for (const [name, address] of POST_STEPS) {
      cpu.landings.set(address, (c) => {
        if (played.exit === undefined || played.post[name]) return;
        const record = { entry: mark(0) } as { entry: Mark; exit?: Mark };
        played.post[name] = record;
        const sp = c.r[4];
        const target = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
        c.landings.set(target, () => {
          record.exit = mark(0);
        });
      });
    }
    try {
      loop.press(KEY_F);
      if (flag !== undefined) cpu.write8(0x2225, LOSS_FLAG, flag);
      loop.press(KEY_Y);
      for (let k = 0; k < 40 && played.camp === undefined; k++) loop.press(KEY_RETURN);
      if (played.camp !== undefined) {
        const stream = [...camp, KEY_X, KEY_Y, KEY_Y, KEY_Y];
        for (let k = 0; k < stream.length && played.exit === undefined && cpu.read8(0x2225, LOSS_FLAG) !== 0xff; k++) loop.press(stream[k]);
        const after = campKeys(seed + 500).map((key, k) => (k % 3 === 0 ? KEY_A + (key % 8) : key));
        for (
          let k = 0;
          k < after.length && played.exit !== undefined && cpu.read8(0x2225, LOSS_FLAG) === 0 && !played.post.party?.exit;
          k++
        )
          loop.press(after[k]);
      }
    } catch (error) {
      if (!(error instanceof CpuError)) throw error;
      played.crashed = true;
    }
    played.waits = new Set(loop.waitLog);
    return played;
  };

  const campKeys = (seed: number): number[] => {
    const next = sequence(seed * 131 + 9);
    const keys: number[] = [];
    for (let k = 0; k < 60; k++) keys.push(next() % 9 === 0 ? next() & 0xff : CAMP_KEYS[next() % CAMP_KEYS.length]);
    return keys;
  };

  const differs = (a: Uint8Array, b: Uint8Array, stack: number): number => {
    const low = (stack - DS_BASE) & 0xffff;
    for (let k = 0; k < SEGMENT_SIZE; k++) if ((k < STACK_FLOOR || k >= low + 0x40) && a[DS_BASE + k] !== b[DS_BASE + k]) return k;
    return -1;
  };

  const screen = (a: Uint8Array, b: Uint8Array): number => {
    for (let k = 0; k < SEGMENT_SIZE; k++) if (a[VIDEO_BASE + k] !== b[VIDEO_BASE + k]) return k;
    return -1;
  };

  it('lifts the setup, the quick combat and the camp function together', () => {
    expect(lifted!.failures).toEqual({});
    expect(Object.keys(lifted!.script.entries)).toContain('setup');
    expect(Object.keys(lifted!.script.entries)).toContain('camp');
  }, 600_000);

  it('runs setup, quick combat and the camp function as one chain like the program', () => {
    const mismatches: string[] = [];
    const tally = {
      played: 0,
      chained: 0,
      returned: 0,
      waiting: 0,
      declined: new Map<string, number>(),
      parties: new Set<number>(),
      flags: new Map<number, number>(),
      glued: new Map<string, number>(),
      dungeons: new Map<number, number>(),
      sizes: new Map<string, number>(),
      draws: 0,
      keys: 0,
      texts: 0,
    };
    const script = lifted!.script;
    const scripts: QuickScripts & CampScripts = { script, failures: {} };
    for (let seed = 1; seed <= CASES; seed++) {
      const life = LIVES[seed % LIVES.length];
      const strength = STRENGTHS[seed % STRENGTHS.length];
      const dungeon = DUNGEONS[Math.floor(seed / 2) % DUNGEONS.length];
      const flag = strength > 0 ? undefined : FLAGS[(seed + 1) % FLAGS.length];
      let played = play(seed, life, flag, campKeys(seed), strength, dungeon);
      for (let shift = 1; shift < 12 && !played.camp; shift++) played = play(seed, life, flag, campKeys(seed), strength, dungeon, shift);
      const { setup, dispatch, camp, exit, loop } = played;
      if (!setup || !dispatch || !camp || played.crashed) continue;
      tally.played++;
      const cpu = loop.machine.cpu;
      const { post } = played;
      const final = exit && exit.memory[DS_BASE + LOSS_FLAG] === 0 ? post.party?.exit : (post.leader?.entry ?? exit);
      const finish = final ?? {
        memory: cpu.memory,
        events: played.events.length,
        draws: played.draws.length,
        keys: loop.keyLog!.length,
        sp: cpu.r[4],
      };
      const copy = setup.memory.slice();
      const log: Event[] = [];
      const taken = played.draws.slice(setup.draws, finish.draws);
      const keys = loop.keyLog!.slice(setup.keys, finish.keys);
      let drawn = 0;
      let pressed = 0;
      let allocated = setup.allocations;
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase: setup.stack,
        stepLimit: 400_000_000,
        events: log,
        random: (most) => {
          const [asked, value] = taken[drawn++] ?? [-1, 0];
          if (asked !== most && mismatches.length < 12) mismatches.push(`seed ${seed}: draw ${drawn} asked for ${most} against ${asked}`);
          return value;
        },
        ask: () => {
          if (pressed >= keys.length) throw new NeedKeys();
          const key = keys[pressed++];
          const folded = key | CASE_BIT;
          return folded === KEY_Y;
        },
        key: () => {
          if (pressed >= keys.length) throw new NeedKeys();
          return keys[pressed++];
        },
        paint: (offset, value) => {
          copy[VIDEO_BASE + (offset & 0xffff)] = value & 0xff;
        },
        dos: new DosFiles(files, setup.handle + 1),
        allocate: () => played.allocations[allocated++] ?? 0,
      };
      let state: 'returned' | 'waiting' | 'declined' = 'returned';
      let stage = 'setup';
      try {
        const at = new Runner(script, host).run('setup', [played.group, played.positions], setup.sp, setup.bp, setup.ret);
        dispatch.memory[DS_BASE + LOSS_FLAG] = copy[DS_BASE + LOSS_FLAG];
        const afterSetup = differs(dispatch.memory, copy, dispatch.sp + dispatch.stack);
        if (afterSetup >= 0) mismatches.push(`seed ${seed}: after the setup memory differs at 0x${afterSetup.toString(16)}`);
        if ((at & 0xffff) !== dispatch.argument) mismatches.push(`seed ${seed}: the setup returned ${at} against ${dispatch.argument}`);
        stage = 'dispatcher';
        dispatchFight(scripts, host, dispatch.argument, dispatch.sp);
        if (flag !== undefined) copy[DS_BASE + LOSS_FLAG] = flag;
        const afterFight = differs(camp.memory, copy, camp.sp + camp.stack);
        if (afterFight >= 0) mismatches.push(`seed ${seed}: after the fight memory differs at 0x${afterFight.toString(16)}`);
        stage = 'camp';
        runCamp(scripts, host, camp.sp, camp.bp, camp.ret);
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
            if (before >= 0) mismatches.push(`seed ${seed}: before ${step} memory differs at 0x${before.toString(16)}`);
            new Runner(script, host).run(step, [], at.entry.sp, at.entry.bp, at.entry.ret);
          }
          if (!won && post.leader) {
            stage = 'leader';
            const before = differs(post.leader.entry.memory, copy, post.leader.entry.sp + post.leader.entry.stack);
            if (before >= 0) mismatches.push(`seed ${seed}: before the leader choice memory differs at 0x${before.toString(16)}`);
          }
          tally.glued.set(won ? 'won' : 'lost', (tally.glued.get(won ? 'won' : 'lost') ?? 0) + 1);
        }
      } catch (error) {
        if (error instanceof NeedKeys) state = 'waiting';
        else if (error instanceof ScriptError) {
          state = 'declined';
          tally.declined.set(`${stage}: ${error.message}`, (tally.declined.get(`${stage}: ${error.message}`) ?? 0) + 1);
        } else throw error;
      }
      tally.chained++;
      tally.parties.add(played.characters);
      tally.draws += taken.length;
      tally.keys += keys.length;
      tally.texts += log.filter((e) => e.kind === 'text').length;
      const flagValue = cpu.read8(0x2225, LOSS_FLAG);
      tally.flags.set(flagValue, (tally.flags.get(flagValue) ?? 0) + 1);
      const outcome = flagValue === 0 ? 'won' : flagValue === 1 ? 'lost' : 'over';
      const bucket = `d${dungeon}/${outcome}`;
      tally.dungeons.set(dungeon, (tally.dungeons.get(dungeon) ?? 0) + 1);
      tally.sizes.set(`${played.characters}/${outcome}`, (tally.sizes.get(`${played.characters}/${outcome}`) ?? 0) + 1);
      tally.glued.set(bucket, (tally.glued.get(bucket) ?? 0) + 1);
      if (state === 'declined') continue;
      tally[state]++;
      if (final === undefined && state === 'returned') mismatches.push(`seed ${seed}: the program did not return and the engine did`);
      if (final !== undefined && state !== 'returned') mismatches.push(`seed ${seed}: the program returned and the engine waited`);
      const expected = played.events.slice(setup.events, finish.events).filter((_, k) => !played.waits.has(setup.events + k));
      const where = final ? differs(finish.memory, copy, final.sp + final.stack) : -1;
      if (where >= 0) mismatches.push(`seed ${seed}: memory differs at 0x${where.toString(16)} (${state})`);
      const painted = final ? screen(finish.memory, copy) : -1;
      if (painted >= 0) mismatches.push(`seed ${seed}: screen differs at 0x${painted.toString(16)} (${state})`);
      if (JSON.stringify(log) !== JSON.stringify(expected)) {
        let at = 0;
        while (at < log.length && at < expected.length && JSON.stringify(log[at]) === JSON.stringify(expected[at])) at++;
        mismatches.push(
          `seed ${seed}: events differ (${state}) at ${at}: engine ${JSON.stringify(log.slice(Math.max(0, at - 2), at + 3))} against program ${JSON.stringify(expected.slice(Math.max(0, at - 2), at + 3))} (${log.length} against ${expected.length})`,
        );
      }
      if (state === 'returned' && drawn !== taken.length) mismatches.push(`seed ${seed}: ${drawn} draws against ${taken.length}`);
      if (state === 'returned' && pressed !== keys.length) mismatches.push(`seed ${seed}: ${pressed} keys against ${keys.length}`);
    }
    console.log(
      `fight chain: ${CASES} cases, ${tally.played} played, ${tally.chained} chained, ${tally.returned} returned, ${tally.waiting} waiting, parties ${[...tally.parties].sort().join(',')}, ${tally.draws} draws, ${tally.keys} keys, ${tally.texts} texts, loss flags ${JSON.stringify([...tally.flags])}, glue ${JSON.stringify([...tally.glued])}, dungeons ${JSON.stringify([...tally.dungeons])}, sizes ${JSON.stringify([...tally.sizes].sort())}, declined ${JSON.stringify([...tally.declined])}`,
    );
    expect(mismatches.slice(0, 8)).toEqual([]);
    expect(tally.chained).toBeGreaterThan(0);
  }, 3_600_000);
});
