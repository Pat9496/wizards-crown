import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import type { AlterDialog, MovementState } from '../src/game/dungeon/movement.ts';
import { sheetData, staleCursor } from '../src/game/dungeon/sheet.ts';
import { COIN_OFFSET, ITEM_OFFSET } from '../src/game/town.ts';
import { buildWalk, SEGMENT, type WalkOracle } from './harness/dungeonOracle.ts';
import { check, fresh, same, text, worldOf, type Tally } from './harness/commandParity.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const PARTY_BASE = 0x6df7;
const RECORD_SIZE = 162;
const INN_BASE = 0x7319;
const INN_BYTES = 144;
const INN_COUNT = 0x6de1;
const CURSOR = 0x73ba;
const ITEM_COUNT = 90;
const REAL_ITEMS = 86;
const SKILLS = 30;
const KEY_C = 0x63;
const LETTERS = 'ABCDEFGHIJKL';
const KEPT_BYTES = [0x1f, 0x2c, 79, 80, 81];
const CURSOR_SCREENS = ['items', 'drop', 'where', 'pick', 'coins', 'amount', 'coinError', 'readyError', 'map', 'evaluated'];
const ACTION_SCREENS = ['items', 'drop', 'where', 'pick'];

function lcg(seed: number): (most: number) => number {
  let state = seed;
  return (most) => {
    state = (state * 1103515245 + 12345) & 0x7fffffff;
    return Math.floor(state / 65536) % (most + 1);
  };
}

function randomise(record: Uint8Array, pick: (most: number) => number): void {
  record[0x15] = 3 + pick(30);
  record[0x4b] = pick(120);
  record[0x23] = pick(15);
  for (let k = 0; k < 4; k++) record[COIN_OFFSET + k] = pick(3) === 0 ? 0 : pick(70);
  record[0x20] = pick(40);
  record[0x21] = pick(2) === 0 ? 0 : pick(40);
  record[0x22] = pick(9);
  record[0x2b] = pick(60);
  record[0x4d] = pick(2);
  record[0x4e] = pick(2);
  for (let k = 0; k < SKILLS; k++) record[0x31 + k] = pick(3) === 0 ? pick(99) + 1 : 0;
  for (let slot = 0; slot < 10; slot++) {
    const at = ITEM_OFFSET + slot * 8;
    if (pick(3) === 0) {
      record.fill(0xff, at, at + 8);
      continue;
    }
    record[at] = pick(REAL_ITEMS - 1);
    const part = pick(5);
    record[at + 1] = part < 2 ? 0xff : part === 2 ? pick(REAL_ITEMS - 1) : 0x80 | pick(REAL_ITEMS - 1);
    record[at + 2] = pick(2) === 0 ? 0xff : pick(23);
    record[at + 3] = pick(255);
    record[at + 4] = pick(2) === 0 ? 0xff : pick(SKILLS - 1);
    record[at + 5] = pick(9);
    record[at + 6] = pick(2);
    record[at + 7] = (pick(2) === 0 ? 0x80 : 0) | pick(100);
  }
}

function pushRecords(oracle: WalkOracle, records: readonly Uint8Array[]): void {
  const cpu = oracle.loop.machine.cpu;
  records.forEach((record, k) => {
    const at = cpu.physical(SEGMENT, PARTY_BASE + k * RECORD_SIZE);
    record.forEach((value, offset) => {
      if (!KEPT_BYTES.includes(offset)) cpu.memory[at + offset] = value;
    });
  });
}

function innOf(oracle: WalkOracle): { items: Uint8Array; count: number } {
  const cpu = oracle.loop.machine.cpu;
  const at = cpu.physical(SEGMENT, INN_BASE);
  return { items: cpu.memory.slice(at, at + INN_BYTES), count: cpu.memory[cpu.physical(SEGMENT, INN_COUNT)] };
}

function cursorOf(oracle: WalkOracle): number {
  const value = oracle.loop.machine.cpu.read16(SEGMENT, CURSOR);
  return value > 0x7fff ? value - 0x10000 : value;
}

const screenOf = (dialog: AlterDialog | undefined): string =>
  dialog?.step === 'sheet' ? (dialog.screen ?? 'sheet') : (dialog?.step ?? 'none');
const capturing = (dialog: AlterDialog | undefined, key: number): boolean =>
  dialog === undefined ? (key | 0x20) === KEY_C : dialog.step === 'sheet' || (dialog.step === 'check' && (key | 0x20) !== 0x78);

function nextKey(dialog: AlterDialog | undefined, pick: (most: number) => number, size: number): number {
  const choose = (keys: number[]): number => keys[pick(keys.length - 1)];
  const letters = Array.from({ length: Math.min(size + 1, 8) }, (_, k) => 0x61 + k);
  const upper = (key: number): number => (pick(3) === 0 ? key & ~0x20 : key);
  if (!dialog || (dialog.step !== 'check' && dialog.step !== 'sheet')) return KEY_C;
  if (dialog.step === 'check') return upper(choose(letters));
  switch (screenOf(dialog)) {
    case 'items':
      return upper(choose([0x72, 0x72, 0x65, 0x64, 0x74, 0x74, 0x38, 0x32, 0x38, 0x32, 0xc8, 0xd0, 0x78, 0x3f, 0x34, 0x36]));
    case 'drop':
      return upper(choose([0x79, 0x79, 0x6e, 0x78]));
    case 'where':
      return upper(choose([0x63, 0x63, 0x69, 0x79, 0x6e]));
    case 'pick':
    case 'coinsPick':
      return upper(choose([...letters, 0x78]));
    case 'coins':
      return upper(choose([0x74, 0x74, 0x38, 0x32, 0xc8, 0xd0, 0x78, 0x3f]));
    case 'amount':
      return choose([0x31, 0x32, 0x35, 0x30, 0x39, 0x37, 13, 13, 13, 8, 0x61, 0x2d]);
    case 'page':
      return upper(choose([0x72, 0x72, 0x74, 0x6e, 0x78, 0x3f, 0x65, 0x62]));
    default:
      return choose([0x20, 0x61, 0x78, 13]);
  }
}

describe.skipIf(!dos)('character sheet against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);
  const names = sheetData(data);

  function arrange(party: number, letter: number, prepare?: (runtime: Uint8Array[]) => Uint8Array[], inn?: Uint8Array) {
    const entry = data.dungeonEntries.dos![LETTERS[letter]][0];
    const oracle = buildWalk(data, files, { letter, column: entry.columns[0], row: entry.rows[0], facing: entry.facing[0], party });
    if (prepare) pushRecords(oracle, prepare(oracle.frame().records.map((record) => record.slice())));
    if (inn) {
      const cpu = oracle.loop.machine.cpu;
      cpu.memory.set(inn, cpu.physical(SEGMENT, INN_BASE));
    }
    const before = oracle.frame();
    const state: MovementState = { ...worldOf(data, oracle, letter, before), sheet: names, inn: innOf(oracle) };
    return { oracle, before, state };
  }

  function compare(oracle: WalkOracle, step: { state: MovementState }, after: ReturnType<WalkOracle['frame']>, problems: string[]): void {
    step.state.records.forEach((record, k) => {
      if (!same(record, after.records[k])) problems.push(`record ${k} differs`);
    });
    const inn = innOf(oracle);
    if (!same(step.state.inn!.items, inn.items) || step.state.inn!.count !== inn.count) problems.push('inn differs');
    const torches = Array.from(step.state.light?.unknown ?? []);
    const wanted = after.light.unknown.slice(0, torches.length);
    if (!same(torches, wanted)) problems.push(`torches engine ${text(torches)} oracle ${text(wanted)}`);
    const next = step.state.dialog;
    if (next?.step === 'sheet' && CURSOR_SCREENS.includes(next.screen ?? '') && next.cursor !== cursorOf(oracle))
      problems.push(`cursor engine ${next.cursor} oracle ${cursorOf(oracle)} on ${next.screen}`);
  }

  function walkers(count: number, seed: number, tally: Tally): void {
    const pick = lcg(seed);
    for (let round = 0; round < count; round++) {
      const letter = pick(11);
      const size = [1, 3, 8][pick(2)];
      const prepare = (runtime: Uint8Array[]): Uint8Array[] =>
        runtime.map((record) => {
          if (pick(4) !== 0) randomise(record, pick);
          return record;
        });
      const inn = new Uint8Array(INN_BYTES).fill(0xff);
      for (let k = 0; k < pick(6); k++) {
        inn[k * 8] = pick(REAL_ITEMS - 1);
        inn.fill(0xff, k * 8 + 1, k * 8 + 7);
        inn[k * 8 + 7] = 0;
      }
      const { oracle, before, state } = arrange(size, letter, prepare, inn);
      const draws = [pick(120), pick(120), pick(120), pick(120)];
      const history: string[] = [];
      tally.cases++;
      let frame = before;
      let current = state;
      const length = FULL ? 92 : 38;
      for (let index = 0; index < length; index++) {
        const dialog = current.dialog;
        const key = index === 0 ? KEY_C : index === 1 ? 0x61 + pick(size - 1) : nextKey(dialog, pick, size);
        if (dialog?.step === 'sheet' && staleCursor(dialog) && ACTION_SCREENS.includes(dialog.screen ?? '')) {
          tally.covered['cursor outside the list'] = (tally.covered['cursor outside the list'] ?? 0) + 1;
          break;
        }
        history.push(`${String.fromCharCode(key)}(${key})@${screenOf(dialog)}`);
        oracle.characters(capturing(dialog, key));
        const label = `sheet ${LETTERS[letter]} x${size} #${round}.${index} ${history.slice(-9).join(' ')}`;
        [frame, current] = check(oracle, frame, current, key, draws, tally, label, (step, after, problems) => {
          compare(oracle, step, after, problems);
          const name = `screen ${screenOf(step.state.dialog)}`;
          tally.covered[name] = (tally.covered[name] ?? 0) + 1;
        });
        current = { ...current, inn: innOf(oracle) };
      }
    }
  }

  it('prints the same names for all 90 items as the Common model', () => {
    const problems: string[] = [];
    const { oracle, before: started } = arrange(1, 0);
    const base = started.records[0].slice();
    const restore = oracle.restorer();
    for (let id = 0; id < ITEM_COUNT; id++)
      for (const part of [0xff, id]) {
        restore();
        const record = base.slice();
        for (let slot = 0; slot < 10; slot++) record.fill(0xff, ITEM_OFFSET + slot * 8, ITEM_OFFSET + slot * 8 + 8);
        record.set([id, part, 0xff, 0, 0xff, 0, 1, 0], ITEM_OFFSET);
        pushRecords(oracle, [record]);
        const tally = fresh();
        const frame = oracle.frame();
        const state: MovementState = { ...worldOf(data, oracle, 0, frame), sheet: names, inn: innOf(oracle) };
        oracle.characters(true);
        let frame2 = frame;
        let current = state;
        for (const char of id < REAL_ITEMS ? 'careerrx' : 'ca') {
          const key = char.charCodeAt(0);
          oracle.characters(capturing(current.dialog, key));
          [frame2, current] = check(
            oracle,
            frame2,
            current,
            key,
            [60, 60, 60, 60],
            tally,
            `item ${id}/${part} ${char}`,
            (step, after, issues) => compare(oracle, step, after, issues),
          );
          current = { ...current, inn: innOf(oracle) };
        }
        restore();
        problems.push(...tally.mismatches.filter((line) => line !== ''));
      }
    expect(problems).toEqual([]);
  }, 600_000);

  it('answers every key on every sheet screen like the program', () => {
    const tally = fresh();
    const fill = (record: Uint8Array): void => {
      for (let slot = 0; slot < 10; slot++) record.set([slot, 0xff, 0xff, 0, 0xff, 0, 1, 0], ITEM_OFFSET + slot * 8);
    };
    const stages: [string, string, (record: Uint8Array) => void, boolean?][] = [
      ['roster', 'c', () => undefined],
      ['page', 'ca', () => undefined],
      ['second page', 'can', () => undefined],
      ['items', 'car', () => undefined],
      ['evaluate', 'care', () => undefined],
      ['drop', 'card', () => undefined],
      ['where', 'cart', () => undefined],
      ['pick', 'cartc', () => undefined],
      ['refused', 'cartcx', () => undefined],
      ['coins pick', 'cat', () => undefined],
      ['coins', 'catb', (record) => (record[COIN_OFFSET] = 40)],
      ['amount', 'catbt', (record) => (record[COIN_OFFSET] = 40)],
      ['nothing to trade', 'catbt', () => undefined],
      ['map', 'car', (record) => record.set([84, 0xff, 0xff, 0, 0xff, 0, 1, 0], ITEM_OFFSET)],
      ['map shown', 'carr', (record) => record.set([84, 0xff, 0xff, 0, 0xff, 0, 1, 0], ITEM_OFFSET)],
      ['weak', 'carr', (record) => ((record[0x15] = 3), record.set([48, 0xff, 0xff, 0, 0xff, 0, 2, 0], ITEM_OFFSET))],
      ['weak shown', 'carr', (record) => ((record[0x15] = 3), record.set([48, 0xff, 0xff, 0, 0xff, 0, 2, 0], ITEM_OFFSET))],
      ['full pack', 'cartcb', fill],
      ['full pack, last member', 'cartch', fill],
      ['full inn', 'carti', () => undefined, true],
      ['full inn then keys', 'cartiy', () => undefined, true],
      ['unidentified', 'care', (record) => ((record[0x4b] = 90), record.set([31, 0x95, 0, 0, 3, 4, 1, 0], ITEM_OFFSET))],
    ];
    const keys = Array.from({ length: 256 }, (_, k) => k);
    for (const [label, script, tweak, fullInn] of stages)
      for (const size of FULL ? [1, 3, 8] : [3]) {
        const crowded = new Uint8Array(INN_BYTES);
        for (let slot = 0; slot < INN_BYTES / 8; slot++) crowded.set([slot, 0xff, 0xff, 0, 0xff, 0, 1, 0], slot * 8);
        const { oracle, before, state } = arrange(
          size,
          label.length % 12,
          (runtime) => {
            runtime.forEach((record) => tweak(record));
            return runtime;
          },
          fullInn ? crowded : undefined,
        );
        let frame = before;
        let current = state;
        for (const char of script) {
          const key = char.charCodeAt(0);
          oracle.characters(capturing(current.dialog, key));
          [frame, current] = check(
            oracle,
            frame,
            current,
            key,
            [60, 60, 60, 60],
            tally,
            `${label} x${size} ${char}`,
            (step, after, problems) => compare(oracle, step, after, problems),
          );
          current = { ...current, inn: innOf(oracle) };
        }
        const restore = oracle.restorer();
        const where = screenOf(current.dialog);
        for (const key of keys) {
          oracle.characters(capturing(current.dialog, key));
          check(oracle, frame, current, key, [60, 60, 60, 60], tally, `${label} (${where}) x${size} key ${key}`, (step, after, problems) =>
            compare(oracle, step, after, problems),
          );
          restore();
        }
        tally.cases++;
      }
    console.log(`character sheet keys: ${tally.cases} screens, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 900_000);

  it('answers sheet keys like the program on randomised parties', () => {
    const tally = fresh();
    walkers(FULL ? 600 : 80, 7, tally);
    console.log(`character sheet: ${tally.cases} sequences, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    console.log(JSON.stringify(tally.covered));
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 900_000);
});
