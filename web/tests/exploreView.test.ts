import { describe, expect, it } from 'vitest';
import { createExplore, type ExploreDeps } from '../src/ui/exploreView.ts';
import { createPlayState, type Delve } from '../src/ui/playState.ts';
import { createRulesState } from '../src/ui/rulesState.ts';
import { createWalkState } from '../src/ui/walkState.ts';
import { newSession } from '../src/game/session.ts';
import type { StartParty } from '../src/game/model.ts';
import type { LoopSnapshot } from '../src/game/dungeonLoop.ts';

const startParty = (): StartParty => {
  const header = new Uint8Array(544);
  header.fill(170, 60, 165);
  return { header, characters: [{ name: 'X', record: new Uint8Array(162) }] };
};

const box = (checked = false) => ({ checked }) as HTMLInputElement;

const setup = (options: { dos?: boolean } = {}) => {
  const calls: string[] = [];
  const autosaves: { left: boolean; fought: boolean; saved: boolean }[] = [];
  const play = createPlayState();
  const walk = createWalkState();
  const rules = createRulesState('dos');
  const boxes = {
    walk: box(),
    delve: box(),
    tactical: box(),
    inline: box(),
    routines: box(),
    quick: box(),
    board: box(),
    robbed: box(),
  };
  const info = { textContent: '' } as HTMLElement;
  const delveLog = { textContent: '' } as HTMLElement;
  const fightLines: string[] = [];
  const reads: string[] = [];
  const deps: ExploreDeps = {
    data: {
      dungeonEntries: {},
      dungeons: Array.from({ length: 12 }, () => ({ extras: {}, settings: {}, variants: {}, texts: { dos: ['first', 'second'] } })),
      startParty: {},
    } as never,
    images: (options.dos
      ? {
          dos: {
            read: (name: string) => {
              reads.push(name);
              return new Uint8Array(4);
            },
          },
        }
      : {}) as never,
    play,
    walk,
    rules,
    boxes,
    shadowBox: { checked: false },
    delveLog,
    info,
    fightLines,
    itemEffects: () => undefined,
    partyNames: ['X'],
    monstersNow: () => [],
    giveRewards: () => [],
    random: () => 0,
    chosenMonsterStats: () => undefined,
    showShadow: () => calls.push('showShadow'),
    showLive: () => calls.push('showLive'),
    showParty: () => calls.push('showParty'),
    apply: () => calls.push('apply'),
    checkEnd: () => calls.push('checkEnd'),
    name: () => 'Dungeon A',
    autosave: (triggers) => {
      calls.push('autosave');
      autosaves.push(triggers);
    },
    startBattle: () => calls.push('startBattle'),
  };
  return { calls, autosaves, play, walk, rules, boxes, info, delveLog, fightLines, reads, explore: createExplore(deps) };
};

const loopDelve = (events: object[]): Delve => {
  const machine = {
    map: () => new Uint8Array([1, 2]),
    record: () => new Uint8Array([3]),
    story: () => new Uint8Array([4]),
    counters: () => new Uint8Array([5]),
    settings: () => new Uint8Array([6]),
    events,
  };
  return {
    x: 0,
    y: 0,
    raw: new Uint8Array(0),
    settings: new Uint8Array(0),
    machine: machine as never,
    loop: { finished: false, settings: () => new Uint8Array([6]) } as never,
    log: [],
    held: { dungeon: 0, loading: false },
    board: false,
    robbed: false,
  };
};

const snapshot = (events: object[]): LoopSnapshot => ({
  column: 2,
  row: 3,
  facing: 2,
  leader: 0,
  selector: 1,
  dungeon: 0,
  events: events as never,
  drawn: 0,
});

describe('returnOutside', () => {
  it('does nothing without a square outside', () => {
    const { explore, walk, boxes } = setup();
    walk.kind = 'dungeon';
    expect(explore.returnOutside()).toBe(false);
    expect(walk.kind).toBe('dungeon');
    expect(boxes.walk.checked).toBe(false);
  });

  it('puts the party back on the square it came from', () => {
    const { explore, walk, play, boxes } = setup();
    const session = newSession(startParty());
    play.session = session;
    walk.outside = { map: 4, x: 7, y: 9 };
    walk.previous = { map: 1, x: 1, y: 1 };
    walk.kind = 'dungeon';
    walk.source = 'dos';
    expect(explore.returnOutside()).toBe(true);
    expect(walk.walker).toEqual({ map: 4, x: 7, y: 9 });
    expect(walk.outside).toBeUndefined();
    expect(walk.previous).toBeUndefined();
    expect(walk.kind).toBe('outdoor');
    expect(walk.source).toBe('default');
    expect(play.index).toBe(4);
    expect(boxes.walk.checked).toBe(true);
    expect(session.position).toEqual({ map: 4, x: 7, y: 9 });
    expect(session.position).not.toBe(walk.walker);
    expect(walk.counters).toBe(session.counters);
  });
});

describe('enterDungeon', () => {
  it('returns the text unchanged without a walker', () => {
    const { explore, calls, boxes } = setup();
    expect(explore.enterDungeon(2, 'Base.')).toBe('Base.');
    expect(calls).toEqual([]);
    expect(boxes.delve.checked).toBe(false);
  });

  it('puts everything back when the dungeon cannot be started', () => {
    const { explore, walk, play, calls, boxes } = setup();
    walk.walker = { map: 3, x: 5, y: 6 };
    expect(explore.enterDungeon(2, 'Base.')).toBe('Base. The way cannot be followed with the files at hand.');
    expect(calls).toEqual(['apply', 'apply']);
    expect(walk.kind).toBe('outdoor');
    expect(play.index).toBe(3);
    expect(walk.outside).toBeUndefined();
    expect(boxes.delve.checked).toBe(false);
    expect(play.delve).toBeUndefined();
  });
});

describe('startDelve', () => {
  it('clears the dungeon and redraws when Explore is off', () => {
    const { explore, play, calls, boxes } = setup({ dos: true });
    play.delve = loopDelve([]);
    explore.startDelve(false);
    expect(play.delve).toBeUndefined();
    expect(boxes.delve.checked).toBe(false);
    expect(calls).toEqual(['apply']);
  });
});

describe('resumeInside', () => {
  it('refuses without a session or the DOS files', () => {
    const first = setup({ dos: true });
    expect(first.explore.resumeInside(0)).toBe(false);
    const second = setup();
    second.play.session = newSession(startParty());
    expect(second.explore.resumeInside(0)).toBe(false);
    expect(second.calls).toEqual([]);
  });

  it('stays outside and undoes its changes when the dungeon cannot start', () => {
    const { explore, play, walk, boxes } = setup({ dos: true });
    const session = newSession(startParty());
    play.session = session;
    play.index = 5;
    expect(explore.resumeInside(2)).toBe(false);
    expect(walk.kind).toBe('outdoor');
    expect(play.index).toBe(session.position.map);
    expect(walk.outside).toBeUndefined();
    expect(boxes.delve.checked).toBe(false);
  });
});

describe('keepDungeon', () => {
  it('stores the map and settings of the dungeon under its letter', () => {
    const { explore, play, reads } = setup({ dos: true });
    const session = newSession(startParty());
    play.session = session;
    const machine = { map: () => new Uint8Array([1, 2, 3]), settings: (size: number) => new Uint8Array(size).fill(9) };
    explore.keepDungeon(1, machine as never);
    expect(reads).toEqual(['ddatb.src']);
    expect(session.dungeons.B).toEqual({ map: new Uint8Array([1, 2, 3]), settings: new Uint8Array(4).fill(9) });
  });

  it('does nothing without a session or the file', () => {
    const none = setup({ dos: true });
    none.explore.keepDungeon(0, { map: () => new Uint8Array(1), settings: () => new Uint8Array(1) } as never);
    expect(none.play.session).toBeUndefined();
    const missing = setup();
    missing.play.session = newSession(startParty());
    missing.explore.keepDungeon(0, { map: () => new Uint8Array(1), settings: () => new Uint8Array(1) } as never);
    expect(missing.play.session.dungeons).toEqual({});
  });
});

describe('runRoutine, pressLoop and afterLoop', () => {
  it('do nothing without a dungeon or a loop', () => {
    const { explore, play, calls } = setup();
    expect(explore.runRoutine(1, 2)).toBe('');
    explore.pressLoop(5);
    explore.afterLoop(snapshot([]));
    play.delve = { ...loopDelve([]) };
    delete play.delve.loop;
    explore.pressLoop(5);
    explore.afterLoop(snapshot([]));
    expect(calls).toEqual([]);
  });

  it('afterLoop follows the loop and refreshes in order', () => {
    const { explore, play, calls, autosaves, info, delveLog, fightLines } = setup();
    play.session = newSession(startParty());
    play.delve = loopDelve([]);
    fightLines.push('A fight.');
    explore.afterLoop(snapshot([{ kind: 'text', text: 'Hello' }]));
    expect(play.delve?.x).toBe(2);
    expect(play.delve?.y).toBe(3);
    expect(play.delve?.log).toEqual(['Hello', 'A fight.']);
    expect(delveLog.textContent).toBe('Hello\nA fight.');
    expect(fightLines).toEqual([]);
    expect(info.textContent).toBe('Dungeon A, column 3, row 4, facing east.');
    expect(play.session.story).toEqual(new Uint8Array([4]));
    expect(calls).toEqual(['showParty', 'checkEnd', 'apply', 'autosave']);
    expect(autosaves).toEqual([{ left: false, fought: true, saved: false }]);
  });

  it('afterLoop starts a pending battle after the party refresh', () => {
    const { explore, play, calls } = setup();
    play.delve = loopDelve([]);
    play.pendingBattle = { monsters: [], sizes: [], positions: {} as never };
    explore.afterLoop(snapshot([]));
    expect(calls.slice(0, 3)).toEqual(['showParty', 'checkEnd', 'startBattle']);
  });

  it('afterLoop leaves the dungeon and returns outside on a leave event', () => {
    const { explore, play, walk, boxes, calls, autosaves, info } = setup();
    play.delve = loopDelve([]);
    boxes.delve.checked = true;
    walk.outside = { map: 2, x: 1, y: 1 };
    explore.afterLoop(snapshot([{ kind: 'leave' }]));
    expect(play.delve).toBeUndefined();
    expect(boxes.delve.checked).toBe(false);
    expect(walk.walker).toEqual({ map: 2, x: 1, y: 1 });
    expect(info.textContent).toBe('The party leaves the dungeon and stands outside again.');
    expect(calls).toEqual(['showParty', 'checkEnd', 'apply', 'autosave']);
    expect(autosaves).toEqual([{ left: true, fought: false, saved: false }]);
  });

  it('afterLoop reports a robbery when the party leaves', () => {
    const { explore, play, walk, info } = setup();
    play.delve = loopDelve([]);
    walk.outside = { map: 2, x: 1, y: 1 };
    explore.afterLoop(snapshot([{ kind: 'text', text: 'The characters are robbed.' }, { kind: 'leave' }]));
    expect(play.delve).toBeUndefined();
    expect(info.textContent).toBe('The characters are robbed and leave the dungeon.');
  });
});
