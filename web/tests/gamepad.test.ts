import { describe, expect, it } from 'vitest';
import {
  controllerStep,
  DUNGEON_COMMANDS,
  FOCUS_STATE,
  GAME_STATE,
  gameContext,
  hintFor,
  lastPromptLine,
  menuEntries,
  PadReader,
  PICKER_KEYS,
  promptKind,
  promptOptions,
  readPad,
  REPEAT_DELAY,
  REPEAT_INTERVAL,
  type ControllerState,
  type GameContext,
  type PadInput,
} from '../src/ui/gamepad.ts';

const IDLE: PadInput = { up: false, down: false, left: false, right: false, a: false, b: false };

function buttons(pressed: number[]): boolean[] {
  const list = new Array<boolean>(17).fill(false);
  for (const index of pressed) list[index] = true;
  return list;
}

const COMMAND: GameContext = gameContext({ kind: 'dungeon', prompt: 'Type order (<,>, ? for help)' });
const YES_NO: GameContext = gameContext({ kind: 'dungeon', prompt: 'Do you want to force the lock (y/n)?' });
const TEXT: GameContext = gameContext({ kind: 'dungeon', prompt: 'Name:' });

function press(
  state: ControllerState,
  intents: Parameters<typeof controllerStep>[1][],
  context: GameContext | undefined,
  focus: Parameters<typeof controllerStep>[3] = 'none',
) {
  let current = state;
  const actions: ReturnType<typeof controllerStep>['actions'] = [];
  for (const intent of intents) {
    const step = controllerStep(current, intent, context, focus);
    current = step.state;
    actions.push(...step.actions);
  }
  return { state: current, actions };
}

describe('readPad', () => {
  it('reads the d-pad and the two buttons', () => {
    expect(readPad({ buttons: buttons([12, 0]), axes: [0, 0] })).toEqual({ ...IDLE, up: true, a: true });
    expect(readPad({ buttons: buttons([13, 15, 1]), axes: [0, 0] })).toEqual({ ...IDLE, down: true, right: true, b: true });
    expect(readPad({ buttons: buttons([14]), axes: [] })).toEqual({ ...IDLE, left: true });
  });

  it('ignores the stick inside the dead zone', () => {
    expect(readPad({ buttons: buttons([]), axes: [0.4, -0.45] })).toEqual(IDLE);
  });

  it('treats the stick as a d-pad beyond the dead zone', () => {
    expect(readPad({ buttons: buttons([]), axes: [0, -0.9] })).toEqual({ ...IDLE, up: true });
    expect(readPad({ buttons: buttons([]), axes: [0.9, 0] })).toEqual({ ...IDLE, right: true });
    expect(readPad({ buttons: buttons([]), axes: [-0.8, 0.1] })).toEqual({ ...IDLE, left: true });
  });

  it('picks the dominant axis for a diagonal stick', () => {
    expect(readPad({ buttons: buttons([]), axes: [0.7, 0.9] })).toEqual({ ...IDLE, down: true });
    expect(readPad({ buttons: buttons([]), axes: [-0.9, -0.7] })).toEqual({ ...IDLE, left: true });
  });
});

describe('PadReader', () => {
  it('fires a direction once on press and repeats while held', () => {
    const reader = new PadReader();
    const up = { ...IDLE, up: true };
    expect(reader.update(up, 0)).toEqual(['up']);
    expect(reader.update(up, REPEAT_DELAY - 1)).toEqual([]);
    expect(reader.update(up, REPEAT_DELAY)).toEqual(['up']);
    expect(reader.update(up, REPEAT_DELAY + REPEAT_INTERVAL - 1)).toEqual([]);
    expect(reader.update(up, REPEAT_DELAY + REPEAT_INTERVAL)).toEqual(['up']);
  });

  it('starts again after a release', () => {
    const reader = new PadReader();
    reader.update({ ...IDLE, left: true }, 0);
    reader.update(IDLE, 50);
    expect(reader.update({ ...IDLE, left: true }, 100)).toEqual(['left']);
  });

  it('fires the buttons only on the edge', () => {
    const reader = new PadReader();
    expect(reader.update({ ...IDLE, a: true }, 0)).toEqual(['a']);
    expect(reader.update({ ...IDLE, a: true }, 1000)).toEqual([]);
    expect(reader.update(IDLE, 1100)).toEqual([]);
    expect(reader.update({ ...IDLE, a: true, b: true }, 1200)).toEqual(['a', 'b']);
  });

  it('forgets held state on reset', () => {
    const reader = new PadReader();
    reader.update({ ...IDLE, a: true, down: true }, 0);
    reader.reset();
    expect(reader.update({ ...IDLE, a: true, down: true }, 10)).toEqual(['down', 'a']);
  });
});

describe('prompts', () => {
  it('recognises the prompt kinds', () => {
    expect(promptKind('Type order (<,>, ? for help)')).toBe('command');
    expect(promptKind('Do you want to force the lock (y/n)?')).toBe('yesno');
    expect(promptKind('Use quick combat (y/n) ?')).toBe('yesno');
    expect(promptKind('Foxfire, Night Vision or eXit')).toBe('options');
    expect(promptKind('Name:')).toBe('text');
    expect(promptKind('Nothing is found.')).toBe('unknown');
    expect(promptKind('')).toBe('unknown');
  });

  it('extracts the options and their keys', () => {
    expect(promptOptions('Foxfire, Night Vision or eXit').map((entry) => entry.key)).toEqual(['F', 'N', 'X']);
    expect(promptOptions('Active, Independent or Following?').map((entry) => entry.key)).toEqual(['A', 'I', 'F']);
    expect(promptOptions('Active, Independent or Following?')[2].label).toBe('Following (F)');
  });

  it('does not take ordinary text for options', () => {
    expect(promptOptions('You find a sword or a shield.')).toEqual([]);
    expect(promptOptions('Nothing is found.')).toEqual([]);
    expect(promptOptions('something or other')).toEqual([]);
  });

  it('finds the last non-empty line of a log', () => {
    expect(lastPromptLine(['One', 'Two\nType order (<,>, ? for help)\n', ''])).toBe('Type order (<,>, ? for help)');
    expect(lastPromptLine([])).toBe('');
    expect(lastPromptLine(['', '  '])).toBe('');
  });
});

describe('game context', () => {
  it('lists the dungeon commands at the command prompt', () => {
    expect(COMMAND.kind).toBe('command');
    expect(COMMAND.entries.map((entry) => entry.key)).toEqual(
      expect.arrayContaining(['<', '>', 'E', 'C', 'O', 'T', 'F', 'S', 'M', 'N', 'A', 'W', '?', 'Escape']),
    );
    expect(COMMAND.entries).toHaveLength(DUNGEON_COMMANDS.length);
  });

  it('offers yes and no at a yes/no prompt', () => {
    expect(YES_NO.kind).toBe('yesno');
    expect(YES_NO.entries.map((entry) => entry.key)).toEqual(['y', 'n']);
  });

  it('offers the prompt options and escape', () => {
    const context = gameContext({ kind: 'dungeon', prompt: 'Foxfire, Night Vision or eXit' });
    expect(context.kind).toBe('options');
    expect(context.entries.map((entry) => entry.key)).toEqual(['F', 'N', 'X', 'Escape']);
  });

  it('knows the other situations', () => {
    expect(gameContext({ kind: 'idle' })).toEqual({ kind: 'none', entries: [] });
    expect(gameContext({ kind: 'walk' }).entries.map((entry) => entry.key)).toEqual(['S', 'C']);
    const tactical = gameContext({ kind: 'tactical' });
    expect(tactical.kind).toBe('command');
    expect(tactical.entries.map((entry) => entry.key)).toEqual(expect.arrayContaining(['A', 'Q', 'Z', 'y', 'n']));
  });

  it('always ends the menu with the letter picker and the page controls', () => {
    const entries = menuEntries(COMMAND);
    expect(entries[entries.length - 2]).toMatchObject({ picker: true });
    expect(entries[entries.length - 1]).toMatchObject({ page: true });
    expect(menuEntries(gameContext({ kind: 'idle' }))).toHaveLength(2);
  });
});

describe('controllerStep in the game', () => {
  it('sends the d-pad as arrow keys', () => {
    const result = press(GAME_STATE, ['up', 'down', 'left', 'right'], COMMAND);
    expect(result.actions).toEqual([
      { type: 'key', key: 'ArrowUp' },
      { type: 'key', key: 'ArrowDown' },
      { type: 'key', key: 'ArrowLeft' },
      { type: 'key', key: 'ArrowRight' },
    ]);
    expect(result.state).toBe(GAME_STATE);
  });

  it('sends Enter for A and opens the key menu for B at a command prompt', () => {
    expect(press(GAME_STATE, ['a'], COMMAND).actions).toEqual([{ type: 'key', key: 'Enter' }]);
    const opened = press(GAME_STATE, ['b'], COMMAND);
    expect(opened.actions).toEqual([]);
    expect(opened.state.mode).toBe('menu');
    expect(opened.state.entries).toEqual(menuEntries(COMMAND));
  });

  it('answers yes with A and no with B at a yes/no prompt', () => {
    expect(press(GAME_STATE, ['a'], YES_NO).actions).toEqual([{ type: 'key', key: 'y' }]);
    const no = press(GAME_STATE, ['b'], YES_NO);
    expect(no.actions).toEqual([{ type: 'key', key: 'n' }]);
    expect(no.state.mode).toBe('game');
  });

  it('opens the letter picker for B at a free-text prompt', () => {
    const opened = press(GAME_STATE, ['b'], TEXT);
    expect(opened.state.mode).toBe('picker');
    expect(opened.state.entries).toEqual([...PICKER_KEYS]);
  });

  it('opens a menu with only the page controls and the picker when nothing is waiting', () => {
    const idle = gameContext({ kind: 'idle' });
    const opened = press(GAME_STATE, ['b'], idle);
    expect(opened.state.entries.map((entry) => entry.label)).toEqual(['Other key', 'Page controls']);
  });
});

describe('controllerStep in the key menu', () => {
  const open = press(GAME_STATE, ['b'], COMMAND).state;

  it('moves through the entries and wraps', () => {
    expect(press(open, ['down'], COMMAND).state.index).toBe(1);
    expect(press(open, ['up'], COMMAND).state.index).toBe(open.entries.length - 1);
    expect(press(open, ['right', 'left'], COMMAND).state.index).toBe(0);
  });

  it('sends the chosen key and returns to the game', () => {
    const result = press(open, ['down', 'down', 'a'], COMMAND);
    expect(result.actions).toEqual([{ type: 'key', key: 'A' }]);
    expect(result.state.mode).toBe('game');
  });

  it('closes with B', () => {
    const result = press(open, ['down', 'b'], COMMAND);
    expect(result.actions).toEqual([]);
    expect(result.state.mode).toBe('game');
  });

  it('switches to page controls from its last entry', () => {
    const result = press(open, ['up', 'a'], COMMAND);
    expect(result.state.mode).toBe('focus');
  });

  it('opens the letter picker from the other key entry and keeps it open after a key', () => {
    const picker = press(open, ['up', 'up', 'a'], COMMAND).state;
    expect(picker.mode).toBe('picker');
    const typed = press(picker, ['right', 'a'], COMMAND);
    expect(typed.actions).toEqual([{ type: 'key', key: 'B' }]);
    expect(typed.state.mode).toBe('picker');
    expect(press(typed.state, ['b'], COMMAND).state.mode).toBe('game');
  });

  it('reaches Enter and Backspace in the picker', () => {
    const picker = press(GAME_STATE, ['b'], TEXT).state;
    const back = press(picker, ['up', 'up', 'a'], TEXT);
    expect(back.actions).toEqual([{ type: 'key', key: 'Backspace' }]);
  });
});

describe('controllerStep in page controls', () => {
  it('moves the focus with the d-pad', () => {
    expect(press(FOCUS_STATE, ['up', 'left'], COMMAND, 'other').actions).toEqual([
      { type: 'move', delta: -1 },
      { type: 'move', delta: -1 },
    ]);
    expect(press(FOCUS_STATE, ['down', 'right'], COMMAND, 'other').actions).toEqual([
      { type: 'move', delta: 1 },
      { type: 'move', delta: 1 },
    ]);
  });

  it('changes a focused select with up and down and moves with left and right', () => {
    expect(press(FOCUS_STATE, ['up', 'down'], COMMAND, 'select').actions).toEqual([
      { type: 'adjust', delta: -1 },
      { type: 'adjust', delta: 1 },
    ]);
    expect(press(FOCUS_STATE, ['left', 'right'], COMMAND, 'select').actions).toEqual([
      { type: 'move', delta: -1 },
      { type: 'move', delta: 1 },
    ]);
  });

  it('activates with A and returns to the game with B', () => {
    expect(press(FOCUS_STATE, ['a'], COMMAND).actions).toEqual([{ type: 'activate' }]);
    expect(press(FOCUS_STATE, ['b'], COMMAND).state.mode).toBe('game');
  });

  it('stays in page controls without a game', () => {
    expect(press(GAME_STATE, ['down'], undefined).state.mode).toBe('focus');
    expect(press(FOCUS_STATE, ['b'], undefined).state.mode).toBe('focus');
    expect(press(FOCUS_STATE, ['a'], undefined).actions).toEqual([{ type: 'activate' }]);
    expect(press(open(), ['up'], undefined).actions).toEqual([{ type: 'move', delta: -1 }]);
  });
});

function open(): ControllerState {
  return press(GAME_STATE, ['b'], COMMAND).state;
}

describe('hintFor', () => {
  it('describes every mode', () => {
    const hints = [
      hintFor(FOCUS_STATE, undefined),
      hintFor(FOCUS_STATE, COMMAND),
      hintFor(open(), COMMAND),
      hintFor(press(GAME_STATE, ['b'], TEXT).state, TEXT),
      hintFor(GAME_STATE, YES_NO),
      hintFor(GAME_STATE, TEXT),
      hintFor(GAME_STATE, COMMAND),
    ];
    expect(new Set(hints).size).toBe(hints.length);
    expect(hints.every((hint) => hint.length > 0)).toBe(true);
    expect(hintFor(FOCUS_STATE, undefined)).toContain('dialog');
  });
});
