import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { CAMP_TEXTS, timeWord } from '../src/game/dungeon/camp.ts';
import { press, type AlterDialog, type MovementState } from '../src/game/dungeon/movement.ts';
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
const IN_USE = 0x1f;
const LIFE = 0x19;
const SERIOUS = 0x2e;
const LIGHT = 0x2f;
const ESCAPE = 0x1b;
const RETURN = 13;
const CLOCK_HOURS = 0x6de3;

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

function pool(dialog: AlterDialog | undefined, size: number, helping: boolean, walking: boolean): number[] {
  if (dialog?.step === 'camp') return code('xxxXttvvbzyn1').concat([ESCAPE, ESCAPE, 0x20, RETURN]);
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
      if (pick(7) === 0) cpu.memory[cpu.physical(SEGMENT, POISON_BASE + k * POISON_STRIDE)] = 1 + pick(3);
    }
    if (pick(3) === 0) cpu.write8(SEGMENT, CLOCK_HOURS, pick(23));
    const camp = inline ? 'menu' : 'hook';
    let frame = oracle.frame();
    const base = worldOf(data, oracle, letter, frame);
    let state: MovementState = { ...base, camp, poison: poisonOf(oracle, size) };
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

  it('lists a poisoned character and hands the leave to the program', () => {
    const tally = fresh();
    const entry = data.dungeonEntries.dos!.A[0];
    const oracle = buildWalk(data, files, {
      letter: 0,
      column: entry.columns[0],
      row: entry.rows[0],
      facing: entry.facing[0],
      party: 3,
      inline: true,
    });
    oracle.loop.machine.cpu.write8(SEGMENT, POISON_BASE, 2);
    let frame = oracle.frame();
    let state: MovementState = { ...worldOf(data, oracle, 0, frame), camp: 'menu', poison: poisonOf(oracle, 3) };
    const draws = [1, 2, 3, 4];
    for (const key of code('mx')) [frame, state] = check(oracle, frame, state, key, draws, tally, `poison key ${key}`);
    expect(tally.mismatches).toEqual([]);
    expect(press({ ...state, camp: 'menu' }, 0x79, () => 0).events.some((event) => event.kind === 'handover')).toBe(true);
    const opened = press({ ...worldOf(data, oracle, 0, frame), camp: 'menu', poison: [2, 0, 0] }, 0x6d, () => 0);
    expect(opened.events.some((event) => event.kind === 'text' && event.text === CAMP_TEXTS.statuses[1])).toBe(true);
  });

  it('names the time of day for every hour the program names', () => {
    expect(timeWord(0)).toBe(CAMP_TEXTS.times[0]);
    expect(timeWord(7)).toBe(CAMP_TEXTS.times[1]);
    expect(timeWord(8)).toBe(CAMP_TEXTS.times[2]);
    expect(timeWord(14)).toBe(CAMP_TEXTS.times[3]);
    expect(timeWord(15)).toBe(CAMP_TEXTS.times[4]);
    expect(timeWord(23)).toBe(CAMP_TEXTS.times[5]);
    expect(timeWord(24)).toBeUndefined();
  });
});
