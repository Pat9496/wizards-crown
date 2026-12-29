import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonLoop } from '../src/game/dungeonLoop.ts';
import { HOOK_ADDRESSES } from '../src/game/dungeonMachine.ts';
import { liftBoardLoop, type BoardLoopScripts } from '../src/game/dungeon/boardFight.ts';
import { BOARD_LOOP, LiveBoard } from '../src/game/dungeon/liveBoard.ts';
import { Draws } from '../src/game/dungeon/routines/live.ts';
import { Shadow, frameOf } from '../src/ui/dungeonShadow.ts';
import {
  DS_BASE,
  EXITS,
  FIGHTERS,
  FIGHTER_SIZE,
  FIGHTER_SLOTS,
  FIGHTER_STATE,
  FIRST_MONSTER,
  FLEEING_SIZES,
  GROUP_SETUP,
  ITEMS,
  KEY_A,
  KEY_ATTACK,
  KEY_F,
  KEY_N,
  KEY_Q,
  KEY_R,
  KEY_S,
  KEY_TURN,
  KEY_X,
  KEY_Y,
  LIFE_CURRENT,
  LIFE_MAXIMUM,
  MOVE_KEYS,
  NATURAL_KEYS,
  NATURAL_KINDS,
  NATURAL_STRENGTHS,
  NEIGHBOURS,
  PARTY_SIZES,
  POSITIONS,
  RECORD_SLOT,
  SCREEN_KEYS,
  SEGMENT_SIZE,
  STACK_FLOOR,
  VIDEO_BASE,
  fightPlaces,
  inRange,
  sequence,
  tweakLoopEntry,
  type Plan,
} from './harness/boardFights.ts';

const FULL = Boolean(process.env.WC_PARITY_FULL);
const CASES = FULL ? 160 : 12;
const DUNGEONS = 12;
const LOSS_FLAG = 0x6df3;
const AFTER_KEYS = [0x65, 0x3f, 0x0d, 0x63, 0x0d, 0x3c, 0x3e, 0x65, 0x0d];

type Draw = [number, number];
type Mode = 'plain' | 'live' | 'off' | 'broken' | 'late';

interface Side {
  loop: DungeonLoop;
  draws: Draw[];
  live: LiveBoard | undefined;
  plan: Plan;
  size: number;
  exit: { path: string[]; fighters: Uint8Array | undefined; flag: number };
}

interface Case {
  seed: number;
  letter: number;
}

interface Tally {
  steps: number;
  compared: number;
  waiting: number;
  fights: number;
  engaged: number;
  ran: number;
  buckets: Map<string, { n: number; live: number; plain: number; max: number }>;
  parties: Set<number>;
  letters: Set<number>;
  outcomes: Map<string, number>;
  flags: Map<number, number>;
  declined: Record<string, number>;
  draws: number;
  keys: number;
}

describe.skipIf(!findImages().dos)('the engine board fight inside the live dungeon loop', () => {
  const images = findImages();
  const dos = images.dos;
  const data = dos ? loadGameData(images) : undefined;
  const start = data?.startParty.dos;
  const exe = dos?.read('wc.exe');
  const scripts: BoardLoopScripts | undefined = dos
    ? liftBoardLoop(
        exe!,
        start!.characters.map((c) => c.record),
        start!.header,
        (name: string) => dos.read(name),
      )
    : undefined;
  const places = (letter: number): [number, number][] => fightPlaces(data!, dos!, letter);
  const letters = Array.from({ length: DUNGEONS }, (_, letter) => letter).filter(
    (letter) => letter === 0 || (dos && places(letter).length > 0),
  );

  const plan = (seed: number): Plan => ({ natural: true, fleeing: seed % 3 === 0, forced: 0 });

  const build = (c: Case, mode: Mode, watch?: () => Shadow | undefined): Side => {
    const { seed, letter } = c;
    const p = plan(seed);
    const next = sequence(seed * 97 + 5);
    const size = p.fleeing
      ? FLEEING_SIZES[Math.floor(seed / 3) % FLEEING_SIZES.length]
      : PARTY_SIZES[Math.floor(seed / 4) % PARTY_SIZES.length];
    const strength = NATURAL_STRENGTHS[seed % NATURAL_STRENGTHS.length];
    const squares = letter === 0 ? POSITIONS : places(letter);
    const [column, row] = squares[(seed * 7) % squares.length];
    const name = String.fromCharCode(97 + letter);
    const characters = start!.characters.slice(0, size);
    const header = start!.header.slice();
    header[0] = size;
    const source = inRange(seed + 1000);
    const log: Draw[] = [];
    const logged = (most: number): number => {
      const value = source(most);
      log.push([most, value]);
      return value;
    };
    const draws = new Draws(logged);
    const loop = new DungeonLoop({
      exe: exe!,
      letter,
      map: dos!.read(`dmap${name}.src`).slice(0, 900),
      extras: dos!.read(`hardata${name}.src`),
      settings: dos!.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
      records: characters.map((ch) => {
        const record = ch.record.slice();
        record[LIFE_MAXIMUM] = strength;
        record[LIFE_CURRENT] = strength;
        for (let slot = 0; slot < 10; slot++) {
          const at = RECORD_SLOT + slot * 8;
          record[at] = ITEMS[next() % ITEMS.length];
          record[at + 6] = next() % 5;
          record[at + 7] = next() % 2 === 0 ? 0x80 : 0;
        }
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
    loop.keyLog = [];
    loop.waitLog = [];
    const cpu = loop.machine.cpu;
    let live: LiveBoard | undefined;
    if (mode !== 'plain') {
      const used: BoardLoopScripts =
        mode === 'broken'
          ? { script: { ...scripts!.script, entries: { ...scripts!.script.entries, loop: 'missing' } }, failures: {} }
          : scripts!;
      live = new LiveBoard({
        loop,
        scripts: used,
        draws,
        ...(watch ? { record: (most: number, value: number) => watch()?.record(most, value) } : {}),
      });
      live.enabled = mode !== 'off';
    }
    loop.start();
    const exit: Side['exit'] = { path: [], fighters: undefined, flag: -1 };
    const groupKinds: number[] = [NATURAL_KINDS[next() % NATURAL_KINDS.length]];
    if (next() % 2 === 0) groupKinds.push(NATURAL_KINDS[next() % NATURAL_KINDS.length]);
    const groupCounts = groupKinds.map(() => 1 + (next() % 3));
    const offset = next() % NEIGHBOURS.length;
    const total = groupCounts.reduce((a, b) => a + b, 0);
    const spots: [number, number][] = [];
    for (let k = 0; k < total; k++) {
      const [dx, dy] = NEIGHBOURS[(offset + k) % NEIGHBOURS.length];
      spots.push([column + dx, row + dy]);
    }
    cpu.watches.set(GROUP_SETUP, (c) => {
      const group = DS_BASE + c.argument(0);
      const positions = DS_BASE + c.argument(1);
      for (let k = 0; k < 4; k++) {
        c.memory[group + k] = groupKinds[k] ?? 0xff;
        c.memory[group + 4 + k] = groupCounts[k] ?? 0xff;
      }
      spots.forEach(([x, y], k) => {
        c.memory[positions + k] = x;
        c.memory[positions + 24 + k] = y;
      });
    });
    let tweaked = false;
    const tweak = (c: { memory: Uint8Array }): void => {
      if (tweaked) return;
      tweaked = true;
      tweakLoopEntry(c.memory, p);
    };
    if (mode === 'plain') {
      const arm = (address: number): void => {
        cpu.landings.set(address, (c) => {
          exit.path.push(`${c.r[0] & 0xffff}`);
          arm(address);
        });
      };
      for (const address of Object.values(EXITS)) arm(address);
      cpu.landings.set(BOARD_LOOP, (c) => {
        tweak(c);
        const sp = c.r[4];
        const ret = c.physical(c.read16(c.s[2], sp + 2), c.read16(c.s[2], sp));
        c.landings.set(ret, () => {
          exit.fighters = c.memory.slice(DS_BASE + FIGHTERS, DS_BASE + FIGHTERS + FIGHTER_SLOTS * FIGHTER_SIZE);
          exit.flag = c.memory[DS_BASE + LOSS_FLAG];
        });
      });
    } else {
      cpu.watches.set(BOARD_LOOP, (c) => tweak(c));
    }
    return { loop, draws: log, live, plan: p, size, exit };
  };

  const staleScreens = new WeakSet<Side>();
  const staleSizes: number[] = [];

  const diff = (a: Side, b: Side, settled: boolean, withoutEvents = false): string | undefined => {
    const ca = a.loop.machine.cpu;
    const cb = b.loop.machine.cpu;
    if (!staleScreens.has(b)) {
      let wrong = 0;
      for (let k = 0; k < SEGMENT_SIZE; k++) if (ca.memory[VIDEO_BASE + k] !== cb.memory[VIDEO_BASE + k]) wrong++;
      if (wrong > 0) {
        if (!settled) return `screen differs in ${wrong} bytes while the fight waits for a key`;
        staleScreens.add(b);
        staleSizes.push(wrong);
      }
    }
    const events = (side: Side): string => JSON.stringify(side.loop.machine.events.filter((_, k) => !side.loop.waitLog!.includes(k)));
    if (!withoutEvents && events(a) !== events(b)) return 'events differ';
    if (JSON.stringify(a.draws) !== JSON.stringify(b.draws)) return `draws differ (${a.draws.length} against ${b.draws.length})`;
    if (!settled) return undefined;
    if (ca.r[4] !== cb.r[4]) return `stack pointers ${ca.r[4]} against ${cb.r[4]}`;
    const low = ca.r[4] + 0x40;
    for (let k = 0; k < SEGMENT_SIZE; k++)
      if ((k < STACK_FLOOR || k >= low) && ca.memory[DS_BASE + k] !== cb.memory[DS_BASE + k])
        return `data segment differs at 0x${k.toString(16)}`;
    if (JSON.stringify(a.loop.keyLog) !== JSON.stringify(b.loop.keyLog)) return 'keys used differ';
    if (a.loop.pendingKeys().length !== b.loop.pendingKeys().length) return 'keys left differ';
    if (a.loop.finished !== b.loop.finished) return 'the loops end differently';
    return undefined;
  };

  const classify = (side: Side): string => {
    const fighters = side.exit.fighters;
    if (!fighters) return 'unfinished';
    let party = 0;
    let monsters = 0;
    for (let slot = 0; slot < FIGHTER_SLOTS; slot++) {
      const at = slot * FIGHTER_SIZE;
      const state = fighters[at + FIGHTER_STATE];
      if (state >= 1 && state <= 0x7f && fighters[at + 0x26] === 0) {
        if (slot < FIRST_MONSTER) party++;
        else monsters++;
      }
    }
    if (monsters === 0 && party > 0) return 'won';
    if (party === 0 && monsters > 0) return 'lost';
    if (party === 0) return 'nobody standing';
    if (side.exit.path[side.exit.path.length - 1] === '1') return 'nobody left to act';
    return side.plan.fleeing ? 'fled' : 'both sides standing';
  };

  const fresh = (): Tally => ({
    steps: 0,
    compared: 0,
    waiting: 0,
    fights: 0,
    engaged: 0,
    ran: 0,
    buckets: new Map(),
    parties: new Set(),
    letters: new Set(),
    outcomes: new Map(),
    flags: new Map(),
    declined: {},
    draws: 0,
    keys: 0,
  });

  const count = <K>(map: Map<K, number>, key: K): void => {
    map.set(key, (map.get(key) ?? 0) + 1);
  };

  const prelude = [KEY_A, KEY_F, KEY_N];

  const policy = (c: Case): ((last: string) => number) => {
    const fleeing = plan(c.seed).fleeing;
    const browsing = !fleeing && (c.seed >> 3) % 3 === 0;
    const keysource = sequence(c.seed * 313 + 7);
    let browse = 0;
    let attempts = 0;
    let k = -1;
    return (last) => {
      k++;
      if (browse > 0) {
        browse--;
        return browse === 0 ? KEY_X : SCREEN_KEYS[keysource() % SCREEN_KEYS.length];
      }
      if (browsing && k % 9 === 4) {
        browse = 6 + (keysource() % 6);
        return KEY_R;
      }
      if (last.includes('flee')) return KEY_Y;
      if (fleeing) return MOVE_KEYS[k % MOVE_KEYS.length];
      if (last.includes('Select a target')) {
        attempts = 0;
        return KEY_S;
      }
      if (last.includes('(y/n)')) return KEY_N;
      if (attempts < 7 && attempts % 2 === 0) {
        attempts++;
        return KEY_ATTACK;
      }
      if (attempts < 7) {
        attempts++;
        return KEY_TURN;
      }
      attempts = 0;
      return KEY_Q;
    };
  };

  const drive = (
    c: Case,
    mode: Exclude<Mode, 'plain'>,
    tally: Tally,
    mismatches: string[],
    options: { afterwards?: boolean; before?: (live: Side, k: number) => void; settledOnly?: boolean } = {},
  ): Side => {
    const { afterwards = true, before, settledOnly = false } = options;
    const plain = build(c, 'plain');
    const live = build(c, mode);
    const p = plain.plan;
    let last = '';
    let seen = 0;
    const choose = policy(c);
    let engagedKeys = 0;
    const press = (key: number, k: number): void => {
      const ranBefore = live.live!.ran;
      const wasPending = live.live!.pending;
      const plainStarted = performance.now();
      plain.loop.press(key);
      const plainSpent = performance.now() - plainStarted;
      const started = performance.now();
      live.loop.press(key);
      const spent = performance.now() - started;
      if (wasPending || live.live!.pending || live.live!.ran > ranBefore) {
        engagedKeys++;
        const label =
          engagedKeys <= 25 ? 'keys 1-25' : engagedKeys <= 100 ? 'keys 26-100' : engagedKeys <= 250 ? 'keys 101-250' : 'keys 251 and more';
        const bucket = tally.buckets.get(label) ?? { n: 0, live: 0, plain: 0, max: 0 };
        bucket.n++;
        bucket.live += spent;
        bucket.plain += plainSpent;
        bucket.max = Math.max(bucket.max, spent);
        tally.buckets.set(label, bucket);
      }
      tally.steps++;
      const settled = !live.live!.pending;
      if (settled) tally.compared++;
      else tally.waiting++;
      const found = diff(plain, live, settled, settledOnly);
      if (found && mismatches.length < 6)
        mismatches.push(`seed ${c.seed} dungeon ${c.letter} (${mode}) key ${k} (0x${key.toString(16)}): ${found}`);
      last = plain.loop.machine.events
        .slice(seen)
        .map((event) => (event.kind === 'text' ? event.text : ''))
        .join(' ');
      seen = plain.loop.machine.events.length;
    };
    prelude.forEach((key, k) => press(key, k));
    for (let k = 0; k < NATURAL_KEYS && !plain.exit.fighters; k++) {
      before?.(live, k);
      press(choose(last), prelude.length + k);
    }
    if (afterwards && plain.exit.fighters) AFTER_KEYS.forEach((key, k) => press(key, prelude.length + NATURAL_KEYS + k));
    return Object.assign(live, { exit: plain.exit, plan: p });
  };

  const gather = (side: Side, c: Case, tally: Tally): void => {
    const live = side.live!;
    tally.fights++;
    tally.engaged += live.engaged;
    tally.ran += live.ran;
    tally.letters.add(c.letter);
    tally.draws += side.draws.length;
    for (const [reason, times] of Object.entries(live.declined)) tally.declined[reason] = (tally.declined[reason] ?? 0) + times;
  };

  const caseList = (count_: number): Case[] =>
    Array.from({ length: count_ }, (_, k) => ({ seed: k + 1, letter: letters[(k + 1) % letters.length] }));

  it('lifts the loop and installs the hook only for inline loops with lifted scripts', () => {
    expect(scripts!.failures).toEqual({});
    const side = build({ seed: 1, letter: 0 }, 'live');
    expect(side.live!.installed).toBe(true);
    expect(side.loop.machine.cpu.hooks.has(BOARD_LOOP)).toBe(true);
    expect(side.loop.machine.cpu.hooks.has(HOOK_ADDRESSES.battle)).toBe(false);
  }, 600_000);

  it('plays board fights like the program, key by key, with the rest of the loop running after them', () => {
    const tally = fresh();
    const mismatches: string[] = [];
    for (const c of caseList(CASES)) {
      if (mismatches.length > 0) break;
      const side = drive(c, 'live', tally, mismatches);
      gather(side, c, tally);
      if (side.live!.ran > 0) {
        count(tally.outcomes, classify(side));
        tally.parties.add(side.size);
        count(tally.flags, side.loop.machine.cpu.memory[DS_BASE + LOSS_FLAG]);
      }
    }
    console.log(
      `live board fights: ${CASES} cases, ${tally.steps} keys, ${tally.compared} compared after the key, ${tally.waiting} compared while waiting for a key, ${tally.engaged} fights taken by the engine, ${tally.ran} played to the end, parties ${[...tally.parties].sort().join(',')}, dungeons ${[...tally.letters].sort((a, b) => a - b).join(',')}, outcomes ${JSON.stringify([...tally.outcomes])}, loss flags ${JSON.stringify([...tally.flags])}, ${tally.draws} draws, declined ${JSON.stringify(tally.declined)}, ${staleSizes.length} fights ending with a different screen (bytes ${JSON.stringify(staleSizes)}), ${[
        ...tally.buckets,
      ]
        .sort()
        .map(
          ([label, b]) =>
            `${label}: ${b.n} presses, mean ${(b.live / b.n).toFixed(1)} ms against ${(b.plain / b.n).toFixed(1)} ms for the program, slowest ${Math.round(b.max)} ms`,
        )
        .join('; ')}`,
    );
    expect(mismatches).toEqual([]);
    expect(tally.ran).toBeGreaterThan(0);
  }, 7_200_000);
  const waitedFor = (c: Case): boolean => {
    const side = build(c, 'live');
    for (const key of prelude) side.loop.press(key);
    const choose = policy(c);
    for (let k = 0; k < 60 && !side.live!.pending; k++) side.loop.press(choose(''));
    return side.live!.pending;
  };

  const interesting = (count_: number): Case[] =>
    caseList(80)
      .filter((c) => waitedFor(c))
      .slice(0, count_);

  it('leaves the fight to the program with the setting off or the script broken, key by key', () => {
    for (const mode of ['off', 'broken'] as const) {
      const tally = fresh();
      const mismatches: string[] = [];
      for (const c of interesting(FULL ? 8 : 3)) {
        const side = drive(c, mode, tally, mismatches);
        gather(side, c, tally);
        expect(side.live!.ran).toBe(0);
        expect(side.live!.pending).toBe(false);
      }
      expect(mismatches).toEqual([]);
      expect(tally.compared).toBeGreaterThan(0);
      expect(Object.keys(tally.declined)).toEqual([mode === 'off' ? 'switched off' : 'script error']);
    }
  }, 7_200_000);

  it('hands the fight back to the program when the setting is switched off or the engine fails after the board has been shown', () => {
    for (const how of ['switched off', 'script error'] as const) {
      const tally = fresh();
      const mismatches: string[] = [];
      let handed = 0;
      for (const c of interesting(FULL ? 8 : 3)) {
        let waits = 0;
        const side = drive(c, 'live', tally, mismatches, {
          settledOnly: true,
          before: (live) => {
            if (!live.live!.pending) return;
            waits++;
            if (waits !== 3) return;
            if (how === 'switched off') live.live!.enabled = false;
            else live.live!.stepLimit = 1;
          },
        });
        gather(side, c, tally);
        if (Object.keys(side.live!.declined).length > 0) handed++;
      }
      expect(mismatches).toEqual([]);
      expect(handed).toBeGreaterThan(0);
      expect(Object.keys(tally.declined)).toEqual([how]);
    }
  }, 7_200_000);

  it('leaves the engine check of the shadow exactly as it is with the program playing the board fight', () => {
    const watched = (c: Case, mode: 'live' | 'off', budget?: number): { shadow: Shadow; ran: number; used: number } => {
      const held: { shadow?: Shadow } = {};
      const side = build(c, mode, () => held.shadow);
      const loop = side.loop;
      held.shadow = new Shadow({
        capture: () =>
          frameOf(
            loop,
            plan(c.seed).fleeing
              ? FLEEING_SIZES[Math.floor(c.seed / 3) % FLEEING_SIZES.length]
              : PARTY_SIZES[Math.floor(c.seed / 4) % PARTY_SIZES.length],
          ),
        extras: (dungeon) => data!.dungeons[dungeon].extras.dos,
        dungeon: c.letter,
        camp: 'menu',
      });
      loop.snapshot();
      const choose = policy(c);
      let last = '';
      let seen = 0;
      const press = (key: number): void => {
        held.shadow!.begin(key);
        loop.press(key);
        held.shadow!.finish(loop.snapshot());
        last = loop.machine.events
          .slice(seen)
          .map((event) => (event.kind === 'text' ? event.text : ''))
          .join(' ');
        seen = loop.machine.events.length;
      };
      [0x65, 0x65, ...prelude].forEach(press);
      let used = 0;
      while (used < (budget ?? NATURAL_KEYS) && (budget !== undefined || side.live!.ran === 0)) {
        press(choose(last));
        used++;
      }
      AFTER_KEYS.forEach(press);
      return { shadow: held.shadow, ran: side.live!.ran, used };
    };
    let compared = 0;
    for (const c of interesting(FULL ? 6 : 2)) {
      const live = watched(c, 'live');
      const off = watched(c, 'off', live.used);
      if (live.ran === 0) continue;
      compared++;
      expect(off.ran).toBe(0);
      expect(live.shadow.found).toEqual([]);
      expect(live.shadow.differences).toBe(0);
      expect(live.shadow.errors).toBe(0);
      expect(live.shadow.summary()).toBe(off.shadow.summary());
      expect(live.shadow.skips()).toBe(off.shadow.skips());
    }
    expect(compared).toBeGreaterThan(0);
  }, 7_200_000);
});
