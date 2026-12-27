import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CAMP_TEXTS, timeWord } from '../src/game/dungeon/camp.ts';
import { installDungeonTexts } from '../src/game/dungeon/texts.ts';
import { press, type AlterDialog, type MovementState } from '../src/game/dungeon/movement.ts';
import { sheetData } from '../src/game/dungeon/sheet.ts';
import { buildWalk, SEGMENT, type WalkOracle } from './harness/dungeonOracle.ts';
import { check, fresh, worldOf, type Tally } from './harness/commandParity.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const LETTERS = 'ABCDEFGHIJKL';
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const POISON_BASE = 0x7c83;
const POISON_STRIDE = 50;
const LIFE_RATE = -1;
const WOUND_RATE = -2;
const SERIOUS_AT = 0x1e;
const IN_USE = 0x1f;
const LIFE = 0x19;
const SERIOUS = 0x2e;
const LIGHT = 0x2f;
const ESCAPE = 0x1b;
const RETURN = 13;
const CLOCK_HOURS = 0x6de3;
const INN_BASE = 0x7319;
const INN_BYTES = 144;
const INN_COUNT = 0x6de1;

function lcg(seed: number): (most: number) => number {
  let state = seed;
  return (most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
}

const code = (text: string): number[] => Array.from(text, (c) => c.charCodeAt(0));
const PROGRAM_KEYS = code('schpum');

function poisonOf(oracle: WalkOracle, size: number): number[] {
  const cpu = oracle.loop.machine.cpu;
  return Array.from({ length: size }, (_, k) => cpu.read8(SEGMENT, POISON_BASE + k * POISON_STRIDE));
}

function rateOf(oracle: WalkOracle, size: number, offset: number): number[] {
  const cpu = oracle.loop.machine.cpu;
  return Array.from({ length: size }, (_, k) => cpu.read8(SEGMENT, POISON_BASE + offset + k * POISON_STRIDE));
}

function pool(dialog: AlterDialog | undefined, size: number, helping: boolean, walking: boolean): number[] {
  if (dialog?.step === 'camp') return code('xxxXttvvbzyn1hhppuuccc').concat([ESCAPE, ESCAPE, 0x20, RETURN]);
  if (dialog?.step === 'campWho') return code('abcdefghxXzq').concat([ESCAPE, 0x20]);
  if (dialog?.step === 'check') return code('abcdefghxXzq').concat([ESCAPE]);
  if (dialog?.step === 'leave') return code('yyynnzYN').concat([ESCAPE, 0x20]);
  if (dialog?.step === 'active') return code('abcdefgh'.slice(0, size + 1) + 'xxzp').concat([ESCAPE]);
  if (dialog) return code('abcxyn');
  if (helping) return [ESCAPE, ESCAPE, RETURN, ...code('m?/z')];
  return code(walking ? 'mmmMmmmmm??/w8624<>nxzz' : 'mmmMmmmmm??/nxzz').concat([ESCAPE, ESCAPE, RETURN]);
}

describe.skipIf(!dos)('camp against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);

  function walker(seed: number, tally: Tally, inline: boolean): void {
    const pick = lcg(seed);
    const letter = pick(11);
    const size = [1, 3, 8, 5][pick(3)];
    const entry = data.dungeonEntries.dos![LETTERS[letter]][0];
    const oracle = buildWalk(data, files, {
      letter,
      column: entry.columns[0],
      row: entry.rows[0],
      facing: entry.facing[0],
      party: size,
      inline,
    });
    const cpu = oracle.loop.machine.cpu;
    for (let k = 0; k < size; k++) {
      const at = cpu.physical(SEGMENT, PARTY_BASE + k * RECORD_SIZE);
      if (pick(4) === 0) cpu.memory[at + LIFE] = 0;
      if (pick(5) === 0) cpu.memory[at + LIGHT] = 1 + pick(3);
      if (pick(5) === 0) cpu.memory[at + SERIOUS] = pick(5);
      if (pick(9) === 0) cpu.memory[at + IN_USE] = 3;
      if (pick(4) === 0) {
        const entry = cpu.physical(SEGMENT, POISON_BASE + k * POISON_STRIDE);
        cpu.memory[entry] = 1 + pick(FULL ? 255 : 4);
        cpu.memory[entry + LIFE_RATE] = pick(3) === 0 ? pick(255) : pick(40);
        cpu.memory[entry + WOUND_RATE] = pick(3) === 0 ? pick(255) : pick(9);
        if (pick(3) === 0) cpu.memory[at + SERIOUS_AT] = pick(255);
      }
    }
    if (pick(3) === 0) cpu.write8(SEGMENT, CLOCK_HOURS, pick(6) === 0 ? [24, 25, 100, 255][pick(3)] : pick(23));
    const camp = inline ? 'menu' : 'hook';
    let frame = oracle.frame();
    const base = worldOf(data, oracle, letter, frame);
    const lifeRates = rateOf(oracle, size, LIFE_RATE);
    const woundRates = rateOf(oracle, size, WOUND_RATE);
    let state: MovementState = { ...base, camp, poison: poisonOf(oracle, size), poisonLife: lifeRates, poisonWounds: woundRates };
    tally.cases++;
    const draws = [pick(120), pick(120), pick(120), pick(120)];
    const history: string[] = [];
    const length = FULL ? 90 : 36;
    for (let index = 0; index < length; index++) {
      const helping = state.help !== undefined;
      const walking = state.records.every((record) => record[LIFE] !== 0 && (record[IN_USE] === 0 || record[IN_USE] === 1));
      const choices = state.dialog?.step === 'camp' && pick(14) === 0 ? PROGRAM_KEYS : pool(state.dialog, size, helping, walking);
      const key = index === 0 ? 0x6d : choices[pick(choices.length - 1)];
      const present = state.records.map((record) => record[IN_USE] !== 0);
      const probe = press(state, key, () => 0);
      if (probe.events.some((event) => event.kind === 'handover')) {
        oracle.press(key, draws);
        tally.covered['handed over to the program'] = (tally.covered['handed over to the program'] ?? 0) + 1;
        return;
      }
      history.push(`${key}@${state.dialog?.step ?? (helping ? 'help' : 'order')}`);
      const label = `camp ${LETTERS[letter]} x${size} ${inline ? 'menu' : 'hook'} #${seed}.${index} ${history.slice(-10).join(' ')}`;
      const before = oracle.loop.machine.events.length;
      [frame, state] = check(oracle, frame, state, key, draws, tally, label, (step, _after, problems) => {
        const seen = oracle.loop.machine.events.slice(before).some((event) => event.kind === 'camp');
        const wanted = step.events.some((event) => event.kind === 'camp');
        if (seen !== wanted) problems.push(`camp event engine ${wanted} program ${seen}`);
        const name = `${step.state.dialog?.step ?? 'order'}${step.state.help !== undefined ? ' help' : ''}`;
        tally.covered[name] = (tally.covered[name] ?? 0) + 1;
        const rounds = poisonOf(oracle, size);
        if ((step.state.poison ?? rounds).join(',') !== rounds.join(','))
          problems.push(`poison rounds engine ${(step.state.poison ?? []).join(',')} oracle ${rounds.join(',')}`);
        if (key === 0x79 && state.dialog?.step === 'leave' && state.poison?.some((rounds) => rounds > 0))
          tally.covered['poison rounds'] = (tally.covered['poison rounds'] ?? 0) + 1;
      });
      state = { ...state, camp, poison: poisonOf(oracle, size), help: state.help };
      if (state.records.some((record, k) => record[IN_USE] === 0 && present[k])) {
        tally.covered['destroyed a member, walk ended'] = (tally.covered['destroyed a member, walk ended'] ?? 0) + 1;
        return;
      }
      if (oracle.loop.finished) return;
    }
  }

  function run(count: number, inline: boolean, tally: Tally): void {
    for (let seed = 1; seed <= count; seed++) walker(seed * (inline ? 7 : 13), tally, inline);
  }

  it('makes camp through the hook as the program does', { timeout: 600_000 }, () => {
    const tally = fresh();
    run(FULL ? 160 : 20, false, tally);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
    expect(tally.mismatches).toEqual([]);
    expect(tally.covered['active']).toBeGreaterThan(0);
  });

  it('opens, uses and leaves the program camp menu as the program does', { timeout: 600_000 }, () => {
    const tally = fresh();
    run(FULL ? 160 : 30, true, tally);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
    expect(tally.mismatches).toEqual([]);
    expect(tally.covered['camp']).toBeGreaterThan(0);
    expect(tally.covered['leave']).toBeGreaterThan(0);
  });

  it('ends help on Escape and ignores Escape at the order prompt', () => {
    const tally = fresh();
    for (let seed = 1; seed <= (FULL ? 40 : 6); seed++) {
      const pick = lcg(seed * 31);
      const letter = pick(11);
      const entry = data.dungeonEntries.dos![LETTERS[letter]][0];
      const oracle = buildWalk(data, files, { letter, column: entry.columns[0], row: entry.rows[0], facing: entry.facing[0], party: 3 });
      let frame = oracle.frame();
      let state: MovementState = { ...worldOf(data, oracle, letter, frame), camp: 'hook', poison: [0, 0, 0] };
      const draws = [pick(120), pick(120), pick(120), pick(120)];
      for (const key of [ESCAPE, 0x3f, ESCAPE, ESCAPE, 0x3f, RETURN, ESCAPE, RETURN, 0x2f, RETURN, RETURN, ESCAPE]) {
        [frame, state] = check(oracle, frame, state, key, draws, tally, `escape ${LETTERS[letter]} #${seed} key ${key}`);
        state = { ...state, camp: 'hook', poison: [0, 0, 0], help: state.help };
      }
    }
    expect(tally.mismatches).toEqual([]);
  });

  it('applies the poison rounds at the leave question as the program does', () => {
    const tally = fresh();
    const entry = data.dungeonEntries.dos!.A[0];
    for (const [rounds, life, wounds] of [
      [2, 0, 0],
      [1, 7, 3],
      [3, 20, 90],
      [200, 250, 250],
    ]) {
      const oracle = buildWalk(data, files, {
        letter: 0,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: 3,
        inline: true,
      });
      const cpu = oracle.loop.machine.cpu;
      const at = cpu.physical(SEGMENT, POISON_BASE + POISON_STRIDE);
      cpu.memory[at] = rounds;
      cpu.memory[at + LIFE_RATE] = life;
      cpu.memory[at + WOUND_RATE] = wounds;
      let frame = oracle.frame();
      let state: MovementState = {
        ...worldOf(data, oracle, 0, frame),
        camp: 'menu',
        poison: poisonOf(oracle, 3),
        poisonLife: rateOf(oracle, 3, LIFE_RATE),
        poisonWounds: rateOf(oracle, 3, WOUND_RATE),
      };
      const draws = [1, 2, 3, 4];
      for (const key of code('mxynx')) {
        [frame, state] = check(oracle, frame, state, key, draws, tally, `poison ${rounds} key ${key}`);
        state = { ...state, poison: poisonOf(oracle, 3) };
      }
      const opened = press({ ...worldOf(data, oracle, 0, frame), camp: 'menu', poison: [2, 0, 0] }, 0x6d, () => 0);
      expect(opened.events.some((event) => event.kind === 'text' && event.text === CAMP_TEXTS.statuses[1])).toBe(true);
    }
    expect(tally.mismatches).toEqual([]);
  });

  it('names the prompts of first aid, prayer and curing and returns to the menu on x', () => {
    const tally = fresh();
    const entry = data.dungeonEntries.dos!.A[0];
    for (const [letter, size] of [
      ['h', 3],
      ['p', 1],
      ['u', 8],
      ['c', 3],
      ['c', 8],
    ] as const) {
      const oracle = buildWalk(data, files, {
        letter: 0,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: size,
        inline: true,
      });
      let frame = oracle.frame();
      let state: MovementState = { ...worldOf(data, oracle, 0, frame), camp: 'menu', poison: poisonOf(oracle, size) };
      for (const key of code(`m${letter}zqx${letter}X`))
        [frame, state] = check(oracle, frame, state, key, [1, 2, 3, 4], tally, `${letter} key ${key}`);
    }
    expect(tally.mismatches).toEqual([]);
  });

  it('checks characters from the camp menu as the program does, with and without the sheet', { timeout: 600_000 }, () => {
    const tally = fresh();
    const names = sheetData(data);
    const entry = data.dungeonEntries.dos!.A[0];
    const count = FULL ? 60 : 8;
    for (let seed = 1; seed <= count; seed++) {
      const pick = lcg(seed * 17);
      const withSheet = seed % 2 === 0;
      const size = [1, 3, 8][pick(2)];
      const oracle = buildWalk(data, files, {
        letter: 0,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: size,
        inline: true,
      });
      const cpu = oracle.loop.machine.cpu;
      let frame = oracle.frame();
      const at = cpu.physical(SEGMENT, INN_BASE);
      const inn = { items: cpu.memory.slice(at, at + INN_BYTES), count: cpu.memory[cpu.physical(SEGMENT, INN_COUNT)] };
      let state: MovementState = {
        ...worldOf(data, oracle, 0, frame),
        camp: 'menu',
        poison: poisonOf(oracle, size),
        ...(withSheet ? { sheet: names, inn } : {}),
      };
      const draws = [pick(120), pick(120), pick(120), pick(120)];
      const keys = [0x6d, 0x63, ...code('abcdefghzq')];
      for (let index = 0; index < (FULL ? 40 : 14); index++) {
        const dialog = state.dialog;
        const choices =
          dialog?.step === 'check' || dialog?.step === 'sheet' ? code('abcxXnrtez1') : dialog?.step === 'camp' ? code('ccxxz') : keys;
        const key = index === 0 ? 0x6d : index === 1 ? 0x63 : choices[pick(choices.length - 1)];
        const probe = press(state, key, () => 0);
        if (probe.events.some((event) => event.kind === 'handover')) {
          oracle.press(key, draws);
          tally.covered['handed over to the program'] = (tally.covered['handed over to the program'] ?? 0) + 1;
          break;
        }
        const label = `check ${withSheet ? 'sheet' : 'bare'} x${size} #${seed}.${index} key ${key}`;
        [frame, state] = check(oracle, frame, state, key, draws, tally, label, (step) => {
          const name = step.state.dialog?.step ?? 'order';
          tally.covered[name] = (tally.covered[name] ?? 0) + 1;
        });
        state = { ...state, camp: 'menu', poison: poisonOf(oracle, size) };
        if (oracle.loop.finished) break;
      }
    }
    expect(tally.mismatches).toEqual([]);
    expect(tally.covered['check']).toBeGreaterThan(0);
    expect(tally.covered['camp']).toBeGreaterThan(0);
  });

  it('names the clock error for the hours the program cannot name', () => {
    const tally = fresh();
    const entry = data.dungeonEntries.dos!.A[0];
    for (const hours of [24, 25, 100, 255]) {
      const oracle = buildWalk(data, files, {
        letter: 0,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: 2,
        inline: true,
      });
      oracle.loop.machine.cpu.write8(SEGMENT, CLOCK_HOURS, hours);
      const frame = oracle.frame();
      const state: MovementState = { ...worldOf(data, oracle, 0, frame), camp: 'menu', poison: poisonOf(oracle, 2) };
      check(oracle, frame, state, 0x6d, [1, 2, 3, 4], tally, `hours ${hours}`);
    }
    expect(tally.mismatches).toEqual([]);
  });

  it('names the time of day for every hour the program names', () => {
    installDungeonTexts(files.read('wc.exe'));
    expect(CAMP_TEXTS.times[0]).not.toBe('');
    expect(timeWord(0)).toBe(CAMP_TEXTS.times[0]);
    expect(timeWord(7)).toBe(CAMP_TEXTS.times[1]);
    expect(timeWord(8)).toBe(CAMP_TEXTS.times[2]);
    expect(timeWord(14)).toBe(CAMP_TEXTS.times[3]);
    expect(timeWord(15)).toBe(CAMP_TEXTS.times[4]);
    expect(timeWord(23)).toBe(CAMP_TEXTS.times[5]);
    expect(timeWord(24)).toBe(CAMP_TEXTS.clockError);
    expect(timeWord(255)).toBe(CAMP_TEXTS.clockError);
  });
});
