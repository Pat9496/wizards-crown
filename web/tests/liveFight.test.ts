import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES } from '../src/game/dungeonMachine.ts';
import { DISPATCHER, LiveFights } from '../src/game/dungeon/liveFights.ts';
import { liftQuickStack, type QuickScripts } from '../src/game/dungeon/quickCombat.ts';
import { Draws } from '../src/game/dungeon/routines/live.ts';
import { Shadow, frameOf } from '../src/ui/dungeonShadow.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const VIDEO_BASE = 0xb8000;
const STACK_FLOOR = 0xe800;
const LOSS_FLAG = 0x6df3;
const CASES = process.env.WC_PARITY_FULL ? 48 : 8;
const RECORD_SLOT = 0x52;
const KEY_A = 0x61;
const KEY_F = 0x66;
const KEY_Y = 0x79;
const KEY_N = 0x6e;
const KEY_RETURN = 0x0d;
const AFTER_KEYS = [0x65, 0x3f, KEY_RETURN, 0x63, KEY_RETURN, 0x3c, 0x3e, 0x65, KEY_RETURN];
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
const DUNGEONS = [0, 1, 2];
const SHADOW_PREFIX = [0x65, 0x65];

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

interface Side {
  loop: DungeonLoop;
  draws: Draw[];
  live: LiveFights | undefined;
}

interface Case {
  seed: number;
  size: number;
  weak: boolean;
  robbery: boolean;
  dungeon: number;
}

describe.skipIf(!findImages().dos)('the engine quick combat inside the live dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const scripts: QuickScripts | undefined = dos
    ? liftQuickStack(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;

  const build = (c: Case, mode: 'plain' | 'live' | 'off' | 'broken' | 'limited', watch?: () => Shadow | undefined): Side => {
    const next = sequence(c.seed * 97 + 5);
    const [column, row] = POSITIONS[(c.seed * 7) % POSITIONS.length];
    const characters = start!.characters.slice(0, c.size);
    const header = start!.header.slice();
    header[0] = c.size;
    const source = inRange(c.seed + 1000);
    const log: Draw[] = [];
    const logged = (most: number): number => {
      const value = source(most);
      log.push([most, value]);
      return value;
    };
    const draws = new Draws(logged);
    const letter = String.fromCharCode(65 + c.dungeon).toLowerCase();
    const loop = new DungeonLoop({
      exe: exe!,
      letter: c.dungeon,
      map: dos!.read(`dmap${letter}.src`).slice(0, 900),
      extras: dos!.read(`hardata${letter}.src`),
      settings: dos!.read(`ddat${letter}.src`),
      records: characters.map((ch) => {
        const record = ch.record.slice();
        record[24] = 255;
        record[25] = 255;
        for (let slot = 0; slot < 10; slot++) {
          const at = RECORD_SLOT + slot * 8;
          record[at] = ITEMS[next() % ITEMS.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
        if (c.weak) for (let k = 0x0f; k < 0x2a; k++) if (next() % 3 === 0) record[k] = next() % 4;
        return record;
      }),
      header,
      random:
        mode === 'plain'
          ? logged
          : (most) => {
              const value = draws.next(most);
              watch?.()?.record(most, value);
              return value;
            },
      files: dos!,
      entry: { columns: characters.map(() => column), rows: characters.map(() => row), facing: characters.map(() => 0) },
      inline: true,
    });
    loop.robbery = c.robbery;
    loop.keyLog = [];
    loop.waitLog = [];
    let live: LiveFights | undefined;
    if (mode !== 'plain') {
      const used: QuickScripts =
        mode === 'broken'
          ? { script: { ...scripts!.script, entries: { ...scripts!.script.entries, start: 'missing' } }, failures: {} }
          : scripts!;
      live = new LiveFights({
        loop,
        scripts: used,
        draws,
        ...(watch ? { record: (most: number, value: number) => watch()?.record(most, value) } : {}),
      });
      live.enabled = mode !== 'off';
      if (mode === 'limited') live.stepLimit = 3000;
    }
    loop.start();
    return { loop, draws: log, live };
  };

  const settled = (side: Side): boolean => !side.live?.pending;

  const diff = (a: Side, b: Side): string | undefined => {
    const ca = a.loop.machine.cpu;
    const cb = b.loop.machine.cpu;
    if (ca.r[4] !== cb.r[4]) return `stack pointers ${ca.r[4]} against ${cb.r[4]}`;
    const low = ca.r[4] + 0x40;
    for (let k = 0; k < SEGMENT_SIZE; k++)
      if ((k < STACK_FLOOR || k >= low) && ca.memory[DS_BASE + k] !== cb.memory[DS_BASE + k])
        return `data segment differs at 0x${k.toString(16)}`;
    for (let k = 0; k < SEGMENT_SIZE; k++)
      if (ca.memory[VIDEO_BASE + k] !== cb.memory[VIDEO_BASE + k]) return `screen differs at 0x${k.toString(16)}`;
    const events = (side: Side): string => JSON.stringify(side.loop.machine.events.filter((_, k) => !side.loop.waitLog!.includes(k)));
    if (events(a) !== events(b)) return 'events differ';
    if (JSON.stringify(a.draws) !== JSON.stringify(b.draws)) return `draws differ (${a.draws.length} against ${b.draws.length})`;
    if (JSON.stringify(a.loop.keyLog) !== JSON.stringify(b.loop.keyLog)) return 'keys used differ';
    if (a.loop.pendingKeys().length !== b.loop.pendingKeys().length) return 'keys left differ';
    if (a.loop.finished !== b.loop.finished) return 'the loops end differently';
    return undefined;
  };

  const drive = (c: Case, mode: 'live' | 'off' | 'broken' | 'limited', keys: number[], tally: Tally, mismatches: string[]): Side => {
    const plain = build(c, 'plain');
    const live = build(c, mode);
    keys.forEach((key, k) => {
      plain.loop.press(key);
      live.loop.press(key);
      tally.steps++;
      if (!settled(live)) {
        tally.waiting++;
        return;
      }
      tally.compared++;
      const found = diff(plain, live);
      if (found && mismatches.length < 6) mismatches.push(`seed ${c.seed} (${mode}) key ${k} (0x${key.toString(16)}): ${found}`);
    });
    return live;
  };

  interface Tally {
    steps: number;
    compared: number;
    waiting: number;
    ran: number;
    fights: number;
    declined: Record<string, number>;
    sizes: Set<number>;
    dungeons: Set<number>;
    flags: Set<number>;
    draws: number;
  }

  const fresh = (): Tally => ({
    steps: 0,
    compared: 0,
    waiting: 0,
    ran: 0,
    fights: 0,
    declined: {},
    sizes: new Set(),
    dungeons: new Set(),
    flags: new Set(),
    draws: 0,
  });

  const reaches = (c: Case, prefix: number[]): boolean => {
    const side = build(c, 'plain');
    let reached = false;
    side.loop.machine.cpu.landings.set(DISPATCHER, () => {
      reached = true;
    });
    for (const key of [...prefix, KEY_A, KEY_F, KEY_Y]) side.loop.press(key);
    return reached;
  };

  const cases = (count: number, answer = true, weak?: boolean, prefix: number[] = []): Case[] => {
    const found: Case[] = [];
    for (let seed = 1; found.length < count && seed < 600; seed++) {
      const c: Case = {
        seed,
        size: PARTY_SIZES[seed % PARTY_SIZES.length],
        weak: weak ?? seed % 3 === 0,
        robbery: seed % 2 === 1,
        dungeon: DUNGEONS[seed % DUNGEONS.length],
      };
      if (!answer || reaches(c, prefix)) found.push(c);
    }
    return found;
  };

  const quickKeys = (): number[] => [KEY_A, KEY_F, KEY_Y, ...Array<number>(40).fill(KEY_RETURN), ...AFTER_KEYS];
  const boardKeys = (): number[] => [KEY_A, KEY_F, KEY_N, ...Array<number>(30).fill(KEY_RETURN)];

  it('installs the dispatcher hook only for inline fights and lifted scripts', () => {
    expect(scripts!.failures).toEqual({});
    const c = cases(1)[0];
    const side = build(c, 'live');
    expect(side.live!.installed).toBe(true);
    expect(side.loop.machine.cpu.hooks.has(DISPATCHER)).toBe(true);
    expect(side.loop.machine.cpu.hooks.has(HOOK_ADDRESSES.battle)).toBe(false);
  });

  it('plays quick combats like the program, key by key, with the rest of the loop running after them', () => {
    const tally = fresh();
    const mismatches: string[] = [];
    for (const c of cases(CASES)) {
      const live = drive(c, 'live', quickKeys(), tally, mismatches);
      tally.ran += live.live!.ran;
      if (live.live!.ran > 0) {
        tally.fights++;
        tally.sizes.add(c.size);
        tally.dungeons.add(c.dungeon);
        tally.flags.add(live.loop.machine.cpu.memory[DS_BASE + LOSS_FLAG]);
      }
      tally.draws += live.draws.length;
      for (const [reason, count] of Object.entries(live.live!.declined)) tally.declined[reason] = (tally.declined[reason] ?? 0) + count;
    }
    console.log(
      `live quick fights: ${CASES} cases, ${tally.steps} keys, ${tally.compared} compared, ${tally.waiting} while waiting, ${tally.fights} fights run by the engine, parties ${[...tally.sizes].sort().join(',')}, dungeons ${[...tally.dungeons].sort().join(',')}, loss flags ${[...tally.flags].sort().join(',')}, ${tally.draws} draws, declined ${JSON.stringify(tally.declined)}`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.fights).toBeGreaterThan(0);
  }, 3_600_000);

  it('leaves the board fight to the program when the answer is n', () => {
    const tally = fresh();
    const mismatches: string[] = [];
    for (const c of cases(process.env.WC_PARITY_FULL ? 12 : 3)) {
      const live = drive(c, 'live', boardKeys(), tally, mismatches);
      expect(live.live!.ran).toBe(0);
      for (const [reason, count] of Object.entries(live.live!.declined)) tally.declined[reason] = (tally.declined[reason] ?? 0) + count;
    }
    expect(mismatches).toEqual([]);
    expect(tally.compared).toBeGreaterThan(0);
    expect(Object.keys(tally.declined)).toEqual(['not a quick combat']);
  }, 3_600_000);

  it('falls back to the program with the setting off and when the engine throws', () => {
    for (const mode of ['off', 'broken', 'limited'] as const) {
      const tally = fresh();
      const mismatches: string[] = [];
      for (const c of cases(process.env.WC_PARITY_FULL ? 12 : 3)) {
        const live = drive(c, mode, quickKeys(), tally, mismatches);
        expect(live.live!.ran).toBe(0);
        tally.draws += live.draws.length;
        tally.declined = { ...tally.declined, ...live.live!.declined };
      }
      expect(mismatches).toEqual([]);
      expect(Object.keys(tally.declined)).toEqual([mode === 'off' ? 'switched off' : 'script error']);
      if (mode === 'limited') expect(tally.draws).toBeGreaterThan(0);
    }
  }, 3_600_000);
  it('hands every draw back when the engine declines on a retry after waiting for keys', () => {
    let waited = 0;
    let handed = 0;
    for (const c of cases(process.env.WC_PARITY_FULL ? 12 : 4)) {
      const plain = build(c, 'plain');
      const live = build(c, 'live');
      let cut = false;
      quickKeys().forEach((key, k) => {
        plain.loop.press(key);
        live.loop.press(key);
        if (!settled(live)) {
          waited++;
          if (!cut) {
            cut = true;
            live.live!.stepLimit = 1;
          }
          return;
        }
        if (cut && live.live!.declined['script error']) handed++;
        const found = diff(plain, live);
        expect(found === 'events differ' ? undefined : found, `seed ${c.seed} key ${k}`).toBeUndefined();
        expect(live.draws, `seed ${c.seed} key ${k}`).toEqual(plain.draws);
      });
    }
    expect(waited).toBeGreaterThan(0);
    expect(handed).toBeGreaterThan(0);
  }, 3_600_000);

  it('leaves the engine check of the shadow exactly as it is with the program playing the quick combat', () => {
    const watched = (c: Case, mode: 'live' | 'off'): { shadow: Shadow; ran: number } => {
      const held: { shadow?: Shadow } = {};
      const side = build(c, mode, () => held.shadow);
      const loop = side.loop;
      held.shadow = new Shadow({
        capture: () => frameOf(loop, c.size),
        extras: (dungeon) => data!.dungeons[dungeon].extras.dos,
        dungeon: c.dungeon,
        camp: 'menu',
      });
      loop.snapshot();
      for (const key of [...SHADOW_PREFIX, ...quickKeys()]) {
        held.shadow.begin(key);
        loop.press(key);
        held.shadow.finish(loop.snapshot());
      }
      return { shadow: held.shadow, ran: side.live!.ran };
    };
    for (const c of cases(process.env.WC_PARITY_FULL ? 6 : 2, true, false, SHADOW_PREFIX)) {
      const live = watched(c, 'live');
      const off = watched(c, 'off');
      expect(live.ran).toBeGreaterThan(0);
      expect(off.ran).toBe(0);
      expect(live.shadow.found).toEqual([]);
      expect(live.shadow.differences).toBe(0);
      expect(live.shadow.errors).toBe(0);
      expect(live.shadow.summary()).toBe(off.shadow.summary());
      expect(live.shadow.skips()).toBe(off.shadow.skips());
      expect(live.shadow.skips()).toContain('fight, camp or stairs');
    }
  }, 3_600_000);
});
