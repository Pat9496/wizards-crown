export type Direction = 'up' | 'down' | 'left' | 'right';
export type Intent = Direction | 'a' | 'b';

export interface PadSnapshot {
  buttons: readonly boolean[];
  axes: readonly number[];
}

export interface PadInput {
  up: boolean;
  down: boolean;
  left: boolean;
  right: boolean;
  a: boolean;
  b: boolean;
}

export const STICK_DEAD_ZONE = 0.5;
export const REPEAT_DELAY = 400;
export const REPEAT_INTERVAL = 120;

const BUTTON_A = 0;
const BUTTON_B = 1;
const DPAD_UP = 12;
const DPAD_DOWN = 13;
const DPAD_LEFT = 14;
const DPAD_RIGHT = 15;
const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

export function readPad(pad: PadSnapshot, deadZone = STICK_DEAD_ZONE): PadInput {
  const x = pad.axes[0] ?? 0;
  const y = pad.axes[1] ?? 0;
  const horizontal = Math.abs(x) >= Math.abs(y);
  return {
    up: Boolean(pad.buttons[DPAD_UP]) || (!horizontal && y < -deadZone),
    down: Boolean(pad.buttons[DPAD_DOWN]) || (!horizontal && y > deadZone),
    left: Boolean(pad.buttons[DPAD_LEFT]) || (horizontal && x < -deadZone),
    right: Boolean(pad.buttons[DPAD_RIGHT]) || (horizontal && x > deadZone),
    a: Boolean(pad.buttons[BUTTON_A]),
    b: Boolean(pad.buttons[BUTTON_B]),
  };
}

export class PadReader {
  private previous: PadInput = { up: false, down: false, left: false, right: false, a: false, b: false };
  private readonly next: Partial<Record<Direction, number>> = {};

  update(input: PadInput, time: number): Intent[] {
    const intents: Intent[] = [];
    for (const direction of DIRECTIONS) {
      if (!input[direction]) {
        delete this.next[direction];
        continue;
      }
      const due = this.next[direction];
      if (due === undefined) {
        intents.push(direction);
        this.next[direction] = time + REPEAT_DELAY;
      } else if (time >= due) {
        intents.push(direction);
        this.next[direction] = time + REPEAT_INTERVAL;
      }
    }
    if (input.a && !this.previous.a) intents.push('a');
    if (input.b && !this.previous.b) intents.push('b');
    this.previous = input;
    return intents;
  }

  reset(): void {
    this.previous = { up: false, down: false, left: false, right: false, a: false, b: false };
    for (const direction of DIRECTIONS) delete this.next[direction];
  }
}

export interface KeyEntry {
  label: string;
  key?: string;
  page?: true;
  picker?: true;
}

export type ContextKind = 'none' | 'command' | 'yesno' | 'options' | 'text';

export interface GameContext {
  kind: ContextKind;
  entries: KeyEntry[];
}

export type Mode = 'game' | 'menu' | 'picker' | 'focus';

export interface ControllerState {
  mode: Mode;
  index: number;
  entries: KeyEntry[];
}

export type FocusKind = 'select' | 'other' | 'none';

export type Action =
  | { type: 'key'; key: string }
  | { type: 'move'; delta: 1 | -1 }
  | { type: 'adjust'; delta: 1 | -1 }
  | { type: 'activate' };

export interface Step {
  state: ControllerState;
  actions: Action[];
}

export const FOCUS_STATE: ControllerState = { mode: 'focus', index: 0, entries: [] };
export const GAME_STATE: ControllerState = { mode: 'game', index: 0, entries: [] };

const ARROWS: Readonly<Record<Direction, string>> = {
  up: 'ArrowUp',
  down: 'ArrowDown',
  left: 'ArrowLeft',
  right: 'ArrowRight',
};

const YES: KeyEntry = { label: 'Yes', key: 'y' };
const NO: KeyEntry = { label: 'No', key: 'n' };
const ESCAPE: KeyEntry = { label: 'Escape', key: 'Escape' };
const OTHER_KEY: KeyEntry = { label: 'Other key', picker: true };
const PAGE_CONTROLS: KeyEntry = { label: 'Page controls', page: true };

export const DUNGEON_COMMANDS: readonly KeyEntry[] = [
  { label: 'Turn (<)', key: '<' },
  { label: 'Turn (>)', key: '>' },
  { label: 'Alter status (A)', key: 'A' },
  { label: 'Check (C)', key: 'C' },
  { label: 'Examine (E)', key: 'E' },
  { label: 'Fight (F)', key: 'F' },
  { label: 'Camp (M)', key: 'M' },
  { label: 'Next character (N)', key: 'N' },
  { label: 'Open (O)', key: 'O' },
  { label: 'Cast (S)', key: 'S' },
  { label: 'Talk (T)', key: 'T' },
  { label: 'Wait (W)', key: 'W' },
  { label: 'Help (?)', key: '?' },
  ESCAPE,
];

export const COMBAT_COMMANDS: readonly KeyEntry[] = [
  { label: 'Attack (A)', key: 'A' },
  { label: 'Cast (C)', key: 'C' },
  { label: 'Defensive attack (D)', key: 'D' },
  { label: 'Stand (E)', key: 'E' },
  { label: 'Fall prone (F)', key: 'F' },
  { label: 'Guard (G)', key: 'G' },
  { label: 'Inspect (I)', key: 'I' },
  { label: 'Attack to kill (K)', key: 'K' },
  { label: 'Load (L)', key: 'L' },
  { label: 'Magic item (M)', key: 'M' },
  { label: 'Door (O)', key: 'O' },
  { label: 'Pray (P)', key: 'P' },
  { label: 'Quit turn (Q)', key: 'Q' },
  { label: 'Ready (R)', key: 'R' },
  { label: 'Sneak (S)', key: 'S' },
  { label: 'Aim (T)', key: 'T' },
  { label: 'Turn undead (U)', key: 'U' },
  { label: 'Scan (V)', key: 'V' },
  { label: 'Look (W)', key: 'W' },
  { label: 'Dodge (Z)', key: 'Z' },
  YES,
  NO,
  ESCAPE,
];

export const WALK_COMMANDS: readonly KeyEntry[] = [
  { label: 'Search (S)', key: 'S' },
  { label: 'Check (C)', key: 'C' },
];

export const PICKER_KEYS: readonly KeyEntry[] = [
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => ({ label: letter, key: letter })),
  ...'0123456789'.split('').map((digit) => ({ label: digit, key: digit })),
  { label: 'Space', key: ' ' },
  { label: 'Enter', key: 'Enter' },
  { label: 'Backspace', key: 'Backspace' },
  ESCAPE,
];

export type PromptKind = 'yesno' | 'options' | 'text' | 'command' | 'unknown';

const YES_NO = /\(\s*y\s*\/\s*n\s*\)/i;
const COMMAND_PROMPT = /type order/i;
const OPTION_PROMPT = /^[^.!:]{3,80}\bor\b[^.!:]{1,40}\??$/;

function optionKey(option: string): string | undefined {
  return option.match(/[A-Z]/)?.[0];
}

export function promptOptions(line: string): KeyEntry[] {
  const trimmed = line.trim();
  if (!OPTION_PROMPT.test(trimmed)) return [];
  const parts = trimmed
    .replace(/\?$/, '')
    .split(/,\s*|\s+or\s+/)
    .map((part) => part.trim())
    .filter((part) => part !== '');
  if (parts.length < 2) return [];
  const entries: KeyEntry[] = [];
  for (const part of parts) {
    const key = optionKey(part);
    if (key === undefined) return [];
    entries.push({ label: `${part} (${key})`, key });
  }
  return entries;
}

export function promptKind(line: string): PromptKind {
  const trimmed = line.trim();
  if (trimmed === '') return 'unknown';
  if (YES_NO.test(trimmed)) return 'yesno';
  if (COMMAND_PROMPT.test(trimmed)) return 'command';
  if (promptOptions(trimmed).length > 0) return 'options';
  if (trimmed.endsWith(':')) return 'text';
  return 'unknown';
}

export function lastPromptLine(log: readonly string[]): string {
  for (let k = log.length - 1; k >= 0; k--) {
    const lines = log[k].split('\n').filter((line) => line.trim() !== '');
    if (lines.length > 0) return lines[lines.length - 1];
  }
  return '';
}

export type Situation = { kind: 'idle' } | { kind: 'walk' } | { kind: 'tactical' } | { kind: 'dungeon'; prompt: string };

export function gameContext(situation: Situation): GameContext {
  switch (situation.kind) {
    case 'idle':
      return { kind: 'none', entries: [] };
    case 'walk':
      return { kind: 'command', entries: [...WALK_COMMANDS] };
    case 'tactical':
      return { kind: 'command', entries: [...COMBAT_COMMANDS] };
    case 'dungeon': {
      const kind = promptKind(situation.prompt);
      if (kind === 'yesno') return { kind, entries: [YES, NO] };
      if (kind === 'options') return { kind, entries: [...promptOptions(situation.prompt), ESCAPE] };
      if (kind === 'text') return { kind, entries: [] };
      return { kind: 'command', entries: [...DUNGEON_COMMANDS] };
    }
  }
}

export function menuEntries(context: GameContext): KeyEntry[] {
  return [...context.entries, OTHER_KEY, PAGE_CONTROLS];
}

function wrap(index: number, delta: number, length: number): number {
  return length === 0 ? 0 : (index + delta + length) % length;
}

function direction(intent: Intent): intent is Direction {
  return intent !== 'a' && intent !== 'b';
}

export function controllerStep(state: ControllerState, intent: Intent, context: GameContext | undefined, focus: FocusKind): Step {
  if (context === undefined) {
    const current = state.mode === 'focus' ? state : FOCUS_STATE;
    return focusStep(current, intent, false, focus);
  }
  switch (state.mode) {
    case 'focus':
      return focusStep(state, intent, true, focus);
    case 'menu':
    case 'picker':
      return listStep(state, intent);
    case 'game':
      return gameStep(state, intent, context);
  }
}

function focusStep(state: ControllerState, intent: Intent, returnable: boolean, focus: FocusKind): Step {
  if (intent === 'a') return { state, actions: [{ type: 'activate' }] };
  if (intent === 'b') return { state: returnable ? GAME_STATE : state, actions: [] };
  if (focus === 'select' && (intent === 'up' || intent === 'down'))
    return { state, actions: [{ type: 'adjust', delta: intent === 'up' ? -1 : 1 }] };
  return { state, actions: [{ type: 'move', delta: intent === 'up' || intent === 'left' ? -1 : 1 }] };
}

function gameStep(state: ControllerState, intent: Intent, context: GameContext): Step {
  if (direction(intent)) return { state, actions: [{ type: 'key', key: ARROWS[intent] }] };
  if (intent === 'a') return { state, actions: [{ type: 'key', key: context.kind === 'yesno' ? 'y' : 'Enter' }] };
  if (context.kind === 'yesno') return { state, actions: [{ type: 'key', key: 'n' }] };
  if (context.kind === 'text') return { state: { mode: 'picker', index: 0, entries: [...PICKER_KEYS] }, actions: [] };
  return { state: { mode: 'menu', index: 0, entries: menuEntries(context) }, actions: [] };
}

function listStep(state: ControllerState, intent: Intent): Step {
  if (intent === 'b') return { state: GAME_STATE, actions: [] };
  if (direction(intent)) {
    const delta = intent === 'up' || intent === 'left' ? -1 : 1;
    return { state: { ...state, index: wrap(state.index, delta, state.entries.length) }, actions: [] };
  }
  const entry = state.entries[state.index];
  if (!entry) return { state: GAME_STATE, actions: [] };
  if (entry.page) return { state: FOCUS_STATE, actions: [] };
  if (entry.picker) return { state: { mode: 'picker', index: 0, entries: [...PICKER_KEYS] }, actions: [] };
  const actions: Action[] = entry.key === undefined ? [] : [{ type: 'key', key: entry.key }];
  return { state: state.mode === 'picker' ? state : GAME_STATE, actions };
}

export function hintFor(state: ControllerState, context: GameContext | undefined): string {
  if (context === undefined) return 'Controller: D-pad moves between controls, A activates, a file dialog needs another input.';
  switch (state.mode) {
    case 'focus':
      return 'Controller, page controls: D-pad moves, A activates, B returns to the game.';
    case 'menu':
      return 'Controller, key menu: D-pad chooses, A sends the key, B closes.';
    case 'picker':
      return 'Controller, key picker: D-pad chooses, A sends the key, B closes.';
    case 'game':
      if (context.kind === 'yesno') return 'Controller: A is yes, B is no, D-pad moves.';
      if (context.kind === 'text') return 'Controller: B opens the key picker, A is Enter, D-pad moves.';
      return 'Controller: D-pad moves, A is Enter, B opens the key menu.';
  }
}
