import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { callFar } from '../src/game/dosMachine.ts';
import { installDosEnvironment } from '../src/game/dosEnvironment.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { DosFiles } from '../src/game/dungeon/routines/dosFiles.ts';
import { extractFunctions } from '../src/game/dungeon/routines/extract.ts';
import { Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import { ScriptError } from '../src/game/dungeon/routines/screens.ts';

const DS_BASE = 0x2225 * 16;
const SEGMENT_SIZE = 0x10000;
const TRIALS = process.env.WC_PARITY_FULL ? 3000 : 400;
const NAME_AREA = 0x9000;
const RANDOM_FROM = 0x9100;
const RANDOM_TO = 0x9500;
const LOADER_NAME = 19739;
const DOS_ERROR = 0x59;
const RECORD_TABLE = 0x7b84;
const DOS_FLAGS = 0x6d0b;
const ERROR_FLAG = 0x8c67;
const NAMES = ['dmapa.src', 'ddata.src', 'hardataa.src'];
const STACK_WINDOW = 0x400;
const STEP_LIMIT = 2_000_000;

function sequence(seed: number): () => number {
  let state = (seed * 2654435761 + 12345) >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state >>> 8;
  };
}

describe.skipIf(!findImages().dos)('the file loaders and the seek of the program, lifted and run against the Interpreter', () => {
  const images = findImages();
  const dos = images.dos;
  const start = dos ? loadGameData(images).startParty.dos : undefined;
  const exe = dos?.read('wc.exe');
  const files = { read: (name: string): Uint8Array => dos!.read(name) };
  const records = start?.characters.map((c) => c.record);
  const lifted = dos
    ? extractFunctions(
        exe!,
        records!,
        start!.header,
        (name: string) => dos.read(name),
        {
          seek: { segment: 0x2140, offset: 8 },
          open: { segment: 0x18e4, offset: 0xe },
          read: { segment: 0x18f4, offset: 0xd },
        },
        [0x18e4e, 0x18f4d],
      )
    : undefined;

  const build = (): DungeonMachine => {
    const machine = new DungeonMachine({
      exe: exe!,
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: records!,
      header: start!.header,
      random: () => 0,
      ask: () => true,
    });
    installDosEnvironment(machine.cpu, files, { start: 0x9500, end: 0xe000 });
    return machine;
  };

  it('lifts without failures', () => {
    expect(lifted!.failures).toEqual({});
  });

  const trials = (
    label: string,
    arrange: (
      call: (name: string, segment: number, offset: number, args: number[]) => Outcome,
      next: () => number,
      machine: DungeonMachine,
    ) => void,
  ): { count: number; stopped: number; mismatches: string[]; calls: number; reasons: Set<string> } => {
    const result = { count: 0, stopped: 0, mismatches: [] as string[], calls: 0, reasons: new Set<string>() };
    for (let trial = 1; trial <= TRIALS && result.mismatches.length < 6; trial++) {
      const next = sequence(trial);
      const machine = build();
      machine.placeParty();
      const cpu = machine.cpu;
      const sp = cpu.r[4];
      for (let at = RANDOM_FROM; at < RANDOM_TO; at++) cpu.memory[DS_BASE + at] = next() & 0xff;
      cpu.memory.set([next() & 0xff, next() & 0xff], DS_BASE + DOS_ERROR);
      cpu.memory.set([0x9a - (next() % 4), 0x9b], DS_BASE + RECORD_TABLE);
      cpu.memory[DS_BASE + DOS_FLAGS] = next() & 0xfd;
      cpu.memory[DS_BASE + ERROR_FLAG] = 0;
      const name = NAMES[next() % NAMES.length];
      for (let k = 0; k <= name.length; k++) cpu.memory[DS_BASE + NAME_AREA + k] = k < name.length ? name.charCodeAt(k) : 0;
      const probe = callFar(cpu, 0, 0x12d0, [NAME_AREA, 0]);
      const copy = cpu.memory.slice();
      const stackAt = cpu.physical(cpu.s[2], sp) - DS_BASE;
      const engine = new DosFiles(files, probe + 1);
      const host: Host = {
        memory: copy,
        base: DS_BASE,
        stackBase: cpu.s[2] * 16,
        stepLimit: STEP_LIMIT,
        events: [],
        random: () => 0,
        ask: () => true,
        key: () => 0,
        dos: engine,
      };
      const runner = new Runner(lifted!.script, host);
      let depth = 0;
      const call = (which: string, segment: number, offset: number, args: number[]): Outcome => {
        const entry = (cpu.r[4] - 2 * args.length - 4) & 0xffff;
        const bp = cpu.r[5];
        let program: number | undefined;
        let programBx = 0;
        try {
          program = callFar(cpu, segment, offset, args, STEP_LIMIT);
          programBx = cpu.r[3];
        } catch (error) {
          if (!(error instanceof Error)) throw error;
          result.reasons.add(`${which}(${args.join(',')}) ${error.message.trim()}`);
          cpu.r[4] = sp;
          cpu.halted = false;
        }
        let engineValue: number | undefined;
        try {
          engineValue = runner.run(which, args, entry, bp, [0, 0]);
        } catch (error) {
          if (!(error instanceof ScriptError)) throw error;
        }
        depth++;
        result.calls++;
        const stopped = program === undefined;
        if (stopped !== (engineValue === undefined)) {
          result.mismatches.push(
            `${label} trial ${trial} ${which}: the program ${stopped ? `stopped (${[...result.reasons].pop()})` : 'went on'}, the engine ${stopped ? 'went on' : 'stopped'}`,
          );
          return { ok: false, program: 0, bx: 0 };
        }
        if (stopped) {
          result.stopped++;
          return { ok: false, program: 0, bx: 0 };
        }
        if (program !== engineValue) result.mismatches.push(`${label} trial ${trial} ${which}: returned ${program} against ${engineValue}`);
        else if (runner.second !== programBx && which === 'seek')
          result.mismatches.push(`${label} trial ${trial} ${which}: bx ${programBx} against ${runner.second}`);
        else {
          const low = (stackAt - STACK_WINDOW) & 0xffff;
          const diffs: number[] = [];
          for (let k = 0; k < SEGMENT_SIZE; k++) {
            const skipped = k >= low && k < ((stackAt + 0x40) & 0xffff);
            if (!skipped && cpu.memory[DS_BASE + k] !== copy[DS_BASE + k]) {
              diffs.push(k);
            }
          }
          if (diffs.length > 0)
            result.mismatches.push(
              `${label} trial ${trial} ${which}(${args.join(',')}): ${diffs.length} bytes differ, from 0x${diffs[0].toString(16)} to 0x${diffs[diffs.length - 1].toString(16)}, first program ${cpu.memory[DS_BASE + diffs[0]]} engine ${copy[DS_BASE + diffs[0]]}; list ${diffs
                .slice(0, 12)
                .map((d) => d.toString(16))
                .join(' ')}`,
            );
        }
        return { ok: true, program: program!, bx: programBx };
      };
      arrange(call, next, machine);
      void depth;
      result.count++;
    }
    return result;
  };

  interface Outcome {
    ok: boolean;
    program: number;
    bx: number;
  }

  it('seeks like the program, returning a long in two registers', () => {
    const tally = trials('seek', (call, next) => {
      const first = call('seek', 0x2140, 8, [5, 0, 0, 0]);
      expect(first.ok).toBe(true);
      for (let step = 0; step < 6; step++) {
        const origin = next() % 3;
        const low = next() % 5 === 0 ? 0xffff - (next() % 16) : next() & 0xffff;
        const high = low >= 0xfff0 ? 0xffff : next() % 6 === 0 ? 0xffff : next() % 2;
        call('seek', 0x2140, 8, [5, low, high, origin]);
      }
    });
    expect(tally.mismatches).toEqual([]);
    expect(tally.calls).toBeGreaterThan(TRIALS);
  }, 900_000);

  it('opens a data file and reads records like the program', () => {
    const tally = trials('loader', (call, next) => {
      const opened = call('open', 0x18e4, 0xe, [LOADER_NAME, 0x9040]);
      if (!opened.ok) return;
      for (let step = 0; step < 4; step++) {
        const number = 1 + (next() % 5);
        call('read', 0x18f4, 0xd, [number, next() % 8]);
      }
    });
    expect(tally.mismatches).toEqual([]);
    expect(tally.calls).toBeGreaterThan(0);
    console.log([...tally.reasons].slice(0, 5));
    console.log(`loaders: ${TRIALS} trials, ${tally.calls} calls, ${tally.stopped} stopped on both sides`);
  }, 900_000);
});
