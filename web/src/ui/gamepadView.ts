import {
  controllerStep,
  FOCUS_STATE,
  GAME_STATE,
  hintFor,
  PadReader,
  readPad,
  type Action,
  type ControllerState,
  type FocusKind,
  type GameContext,
} from './gamepad.ts';

export type ContextProvider = () => GameContext;

const FOCUSABLE = 'button, input, select, a[href], textarea, [tabindex]:not([tabindex="-1"])';

let provider: ContextProvider | undefined;
let state: ControllerState = FOCUS_STATE;
let overlay: HTMLElement | undefined;
let frame = 0;
let shown = '';
const reader = new PadReader();

export function setGameContext(next: ContextProvider | undefined): void {
  provider = next;
  state = next ? GAME_STATE : FOCUS_STATE;
  reader.reset();
  render();
}

function focusKind(): FocusKind {
  const active = document.activeElement;
  if (active instanceof HTMLSelectElement) return 'select';
  return active && active !== document.body ? 'other' : 'none';
}

function focusable(): HTMLElement[] {
  return [...document.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(
    (element) => !(element as HTMLInputElement).disabled && element.getClientRects().length > 0,
  );
}

function moveFocus(delta: 1 | -1): void {
  const elements = focusable();
  if (elements.length === 0) return;
  const at = document.activeElement instanceof HTMLElement ? elements.indexOf(document.activeElement) : -1;
  const to = at === -1 ? (delta === 1 ? 0 : elements.length - 1) : (at + delta + elements.length) % elements.length;
  elements[to].focus();
}

function adjustSelect(delta: 1 | -1): void {
  const select = document.activeElement;
  if (!(select instanceof HTMLSelectElement)) return;
  const to = Math.max(0, Math.min(select.options.length - 1, select.selectedIndex + delta));
  if (to === select.selectedIndex) return;
  select.selectedIndex = to;
  select.dispatchEvent(new Event('input', { bubbles: true }));
  select.dispatchEvent(new Event('change', { bubbles: true }));
}

function activate(): void {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) {
    moveFocus(1);
    return;
  }
  if (active instanceof HTMLSelectElement) {
    if (typeof active.showPicker === 'function') {
      try {
        active.showPicker();
      } catch {
        return;
      }
    }
    return;
  }
  active.click();
}

function send(key: string): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
}

function perform(action: Action): void {
  switch (action.type) {
    case 'key':
      send(action.key);
      break;
    case 'move':
      moveFocus(action.delta);
      break;
    case 'adjust':
      adjustSelect(action.delta);
      break;
    case 'activate':
      activate();
      break;
  }
}

function currentContext(): GameContext | undefined {
  return provider?.();
}

function render(): void {
  if (!overlay || !firstPad()) return;
  const context = currentContext();
  const text = hintFor(state, context);
  const signature = `${state.mode}|${state.index}|${text}|${state.entries.length}`;
  if (signature === shown && !overlay.hidden) return;
  shown = signature;
  const hint = document.createElement('p');
  hint.textContent = text;
  const children: HTMLElement[] = [hint];
  if (state.mode === 'menu' || state.mode === 'picker') {
    const list = document.createElement('ul');
    state.entries.forEach((entry, k) => {
      const item = document.createElement('li');
      item.textContent = entry.label;
      if (k === state.index) {
        item.setAttribute('aria-current', 'true');
        item.className = 'pad-current';
      }
      list.append(item);
    });
    children.push(list);
    const current = list.querySelector('.pad-current');
    queueMicrotask(() => current?.scrollIntoView({ block: 'nearest' }));
  }
  overlay.replaceChildren(...children);
  overlay.hidden = false;
}

function firstPad(): Gamepad | undefined {
  const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
  for (const pad of pads) if (pad?.connected) return pad;
  return undefined;
}

function poll(time: number): void {
  const pad = firstPad();
  if (!pad) {
    frame = 0;
    shown = '';
    if (overlay) overlay.hidden = true;
    return;
  }
  const snapshot = { buttons: pad.buttons.map((button) => button.pressed), axes: [...pad.axes] };
  for (const intent of reader.update(readPad(snapshot), time)) {
    const context = currentContext();
    const step = controllerStep(state, intent, context, focusKind());
    state = step.state;
    for (const action of step.actions) perform(action);
  }
  render();
  frame = requestAnimationFrame(poll);
}

function begin(): void {
  if (frame !== 0) return;
  reader.reset();
  render();
  frame = requestAnimationFrame(poll);
}

export function startGamepad(): void {
  overlay = document.createElement('div');
  overlay.className = 'pad';
  overlay.setAttribute('role', 'status');
  overlay.hidden = true;
  document.body.append(overlay);
  window.addEventListener('gamepadconnected', begin);
  window.addEventListener('gamepaddisconnected', () => {
    if (!firstPad() && overlay) overlay.hidden = true;
  });
  if (firstPad()) begin();
}
