import { describe, expect, it } from 'vitest';
import { createTacticalView, type TacticalDeps } from '../src/ui/tacticalView.ts';
import { createPlayState, type Delve } from '../src/ui/playState.ts';
import { newSession } from '../src/game/session.ts';
import type { StartParty } from '../src/game/model.ts';
import type { TacticalBattle } from '../src/game/tacticalBattle.ts';

const startParty = (): StartParty => {
  const header = new Uint8Array(544);
  header.fill(170, 60, 165);
  return { header, characters: [{ name: 'X', record: new Uint8Array(162) }] };
};

interface Calls {
  showParty: number;
  apply: number;
  autosave: { left: boolean; fought: boolean; saved: boolean }[];
  put: number;
}

const setup = () => {
  const calls: Calls = { showParty: 0, apply: 0, autosave: [], put: 0 };
  const play = createPlayState();
  const tacticalCanvas = { hidden: false } as HTMLCanvasElement;
  const delveBox = { checked: true } as HTMLInputElement;
  const delveLog = { textContent: '' } as HTMLElement;
  const info = { textContent: '' } as HTMLElement;
  const deps: TacticalDeps = {
    play,
    images: {} as never,
    data: { startParty: {}, dungeons: [{ extras: {} }] } as never,
    battle: { looks: [], original: undefined },
    battleLookSelect: { value: '0' } as HTMLSelectElement,
    tacticalCanvas,
    tacticalContext: {
      createImageData: () => ({ data: { set: () => undefined } }),
      putImageData: () => {
        calls.put++;
      },
    } as never,
    robbedBox: { checked: false } as HTMLInputElement,
    delveBox,
    delveLog,
    info,
    random: () => 0,
    tacticalFiles: (exe) => exe,
    showParty: () => {
      calls.showParty++;
    },
    apply: () => {
      calls.apply++;
    },
    autosave: (triggers) => {
      calls.autosave.push(triggers);
    },
  };
  return { calls, play, deps, tacticalCanvas, delveBox, delveLog, info, view: createTacticalView(deps) };
};

const fakeBattle = (robbed: boolean, records: Uint8Array[]): TacticalBattle =>
  ({
    robbed,
    result: () => ({ records }),
    machine: { story: () => new Uint8Array([7, 8]), counters: () => new Uint8Array([9]) },
    pixels: () => new Uint8Array(0),
    screen: () => new Uint8ClampedArray(0),
  }) as never;

describe('createPlayState', () => {
  it('starts with nothing in play', () => {
    expect(createPlayState()).toEqual({ session: undefined, delve: undefined, index: 0, tactical: undefined, pendingBattle: undefined });
  });
});

describe('tactical view', () => {
  it('draws nothing without a battle', () => {
    const { view, calls } = setup();
    view.draw();
    expect(calls.put).toBe(0);
  });

  it('draws a running battle', () => {
    const { view, calls, play } = setup();
    play.tactical = fakeBattle(false, []);
    view.draw();
    expect(calls.put).toBe(1);
  });

  it('ignores an end without a battle or a session', () => {
    const { view, calls, play, info } = setup();
    view.end();
    play.tactical = fakeBattle(false, []);
    view.end();
    expect(play.tactical).toBeDefined();
    expect(calls.showParty).toBe(0);
    expect(info.textContent).toBe('');
  });

  it('takes the records, story and counters of an ended battle and saves', () => {
    const { view, calls, play, tacticalCanvas, info } = setup();
    play.session = newSession(startParty());
    const before = play.session.records[0].slice();
    const changed = before.slice();
    changed[31] = 5;
    play.tactical = fakeBattle(false, [changed]);
    view.end();
    expect(play.session.records[0][31]).toBe(5);
    expect(Array.from(play.session.story)).toEqual([7, 8]);
    expect(Array.from(play.session.counters)).toEqual([9]);
    expect(play.tactical).toBeUndefined();
    expect(tacticalCanvas.hidden).toBe(true);
    expect(calls.showParty).toBe(1);
    expect(info.textContent).toBe('The battle is over.');
    expect(calls.autosave).toEqual([{ left: false, fought: true, saved: false }]);
  });

  it('keeps a record the battle did not return', () => {
    const { view, play } = setup();
    play.session = newSession(startParty());
    const before = play.session.records[0].slice();
    play.tactical = fakeBattle(false, []);
    view.end();
    expect(Array.from(play.session.records[0])).toEqual(Array.from(before));
  });

  it('carries the dungeon position into the records and writes them to the machine', () => {
    const { view, play } = setup();
    play.session = newSession(startParty());
    const written: Uint8Array[] = [];
    const machineRecord = new Uint8Array(162);
    machineRecord[79] = 11;
    machineRecord[80] = 12;
    machineRecord[81] = 3;
    const loaded: string[] = [];
    play.delve = {
      machine: {
        record: () => machineRecord,
        loadStory: () => loaded.push('story'),
        loadCounters: () => loaded.push('counters'),
        writeRecord: (_: number, record: Uint8Array) => written.push(record),
      },
      loop: {},
      log: [],
    } as unknown as Delve;
    play.tactical = fakeBattle(false, [new Uint8Array(162)]);
    view.end();
    expect(Array.from(play.session.records[0].slice(79, 82))).toEqual([11, 12, 3]);
    expect(loaded).toEqual(['story', 'counters']);
    expect(written).toHaveLength(1);
    expect(play.delve).toBeDefined();
  });

  it('leaves the dungeon when the characters were robbed and does not autosave', () => {
    const { view, calls, play, delveBox, delveLog, info } = setup();
    play.session = newSession(startParty());
    const log: string[] = [];
    play.delve = { machine: { writeRecord: () => undefined }, log } as unknown as Delve;
    play.tactical = fakeBattle(true, []);
    view.end();
    expect(play.delve).toBeUndefined();
    expect(delveBox.checked).toBe(false);
    expect(log).toEqual(['The characters are robbed and leave the dungeon.']);
    expect(delveLog.textContent).toBe('The characters are robbed and leave the dungeon.');
    expect(info.textContent).toBe('The characters are robbed and leave the dungeon.');
    expect(calls.apply).toBe(1);
    expect(calls.autosave).toHaveLength(0);
  });

  it('forgets a pending battle that cannot start', () => {
    const { view, play } = setup();
    play.pendingBattle = { monsters: [], sizes: [], positions: { x: [], y: [] } };
    view.start();
    expect(play.pendingBattle).toBeUndefined();
    expect(play.tactical).toBeUndefined();
  });
});
