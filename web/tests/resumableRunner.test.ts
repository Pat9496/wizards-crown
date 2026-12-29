import { describe, expect, it } from 'vitest';
import { DATA_SEGMENT, type Event } from '../src/game/dungeonMachine.ts';
import { ResumableRunner } from '../src/game/dungeon/routines/resumable.ts';
import { NeedKeys, Runner, type Host } from '../src/game/dungeon/routines/runner.ts';
import type { Script } from '../src/game/dungeon/routines/script.ts';

const BASE = DATA_SEGMENT * 16;
const MEMORY = 0x100000;
const RESULT = 0x100;
const WINDOW_ROW = 0x73be;
const WINDOW_COLUMN = 0x73c0;
const VIDEO = 0xb8000;

const script: Script = {
  entries: { main: 'main' },
  functions: {
    main: {
      params: 0,
      body: [
        { k: 'store', w: 1, at: { k: 'n', v: 0x200 }, v: { k: 'n', v: 7 } },
        { k: 'call', t: 0, fn: 'lib_01c30', args: [{ k: 'n', v: RESULT }] },
        { k: 'store', w: 1, at: { k: 'n', v: 0x201 }, v: { k: 't', i: 0 } },
        { k: 'call', t: 1, fn: 'lib_01c30', args: [{ k: 'n', v: RESULT }] },
        { k: 'store', w: 1, at: { k: 'n', v: 0x202 }, v: { k: 't', i: 1 } },
        { k: 'ret', v: { k: 't', i: 1 } },
      ],
    },
  },
};

function memory(): Uint8Array {
  const image = new Uint8Array(MEMORY);
  image[BASE + RESULT] = 9;
  image[BASE + WINDOW_ROW] = 3;
  image[BASE + WINDOW_COLUMN] = 4;
  return image;
}

function hostFor(image: Uint8Array, events: Event[], keys: number[], taken: { n: number }): Host {
  return {
    memory: image,
    base: BASE,
    events,
    random: () => 0,
    ask: () => true,
    key: () => {
      const at = taken.n++;
      if (at >= keys.length) throw new NeedKeys();
      return keys[at];
    },
    paint: (offset, value) => {
      image[VIDEO + (offset & 0xffff)] = value;
    },
    checkpoint: () => taken.n,
    restore: (token) => {
      taken.n = token as number;
    },
  };
}

describe('the resumable runner', () => {
  it('waits for keys without replaying and ends as the plain runner does with the keys at hand', () => {
    const plainImage = memory();
    const plainEvents: Event[] = [];
    const plain = new Runner(script, hostFor(plainImage, plainEvents, [0x41, 0x42], { n: 0 })).run('main', []);

    const image = memory();
    const events: Event[] = [];
    const keys: number[] = [];
    const taken = { n: 0 };
    const runner = new ResumableRunner(script, hostFor(image, events, keys, taken));
    const steps = runner.start('main', []);

    expect(steps.next().done).toBe(false);
    expect(events).toEqual([]);
    expect(image[BASE + WINDOW_ROW]).toBe(3);
    expect(image[BASE + WINDOW_COLUMN]).toBe(4);
    expect(image[BASE + 0x200]).toBe(7);
    expect(taken.n).toBe(0);

    keys.push(0x41);
    expect(steps.next().done).toBe(false);
    expect(image[BASE + 0x201]).toBe(0x41);
    expect(taken.n).toBe(1);
    expect(events.length).toBeGreaterThan(0);

    keys.push(0x42);
    const last = steps.next();
    expect(last.done).toBe(true);
    expect(last.value).toBe(plain);
    expect(image).toEqual(plainImage);
    expect(events).toEqual(plainEvents);
    expect(taken.n).toBe(2);
  });

  it('counts the same steps as the plain runner and stops at the same limit', () => {
    const image = memory();
    const limit = { n: 0 };
    const host = hostFor(image, [], [1, 2], limit);
    host.stepLimit = 3;
    const plain = new Runner(script, { ...hostFor(memory(), [], [1, 2], { n: 0 }), stepLimit: 3 });
    expect(() => plain.run('main', [])).toThrow('Script ran too long');
    const resumable = new ResumableRunner(script, host);
    expect(() => resumable.start('main', []).next()).toThrow('Script ran too long');
  });
});
