import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createFightPanel, type FightPanelDeps } from '../src/ui/fightPanel.ts';
import { createPlayState } from '../src/ui/playState.ts';
import { newSession } from '../src/game/session.ts';
import type { StartParty } from '../src/game/model.ts';

interface FakeNode {
  tag: string;
  textContent: string;
  value: string;
  children: unknown[];
  handlers: Record<string, () => void>;
  setAttribute: (name: string, value: string) => void;
  append: (...nodes: unknown[]) => void;
  replaceChildren: (...nodes: unknown[]) => void;
  addEventListener: (type: string, handler: () => void) => void;
}

const node = (tag: string): FakeNode => {
  const self: FakeNode = {
    tag,
    textContent: '',
    value: '',
    children: [],
    handlers: {},
    setAttribute: () => undefined,
    append: (...nodes) => {
      for (const child of nodes) {
        self.children.push(child);
        const option = child as { isOption?: boolean; optionValue?: string };
        if (option.isOption && self.value === '') self.value = option.optionValue ?? '';
      }
    },
    replaceChildren: (...nodes) => {
      self.children = [...nodes];
      self.value = '';
    },
    addEventListener: (type, handler) => {
      self.handlers[type] = handler;
    },
  };
  return self;
};

class FakeOption {
  isOption = true;
  constructor(
    public text: string,
    public optionValue: string,
  ) {}
}

const startParty = (): StartParty => {
  const header = new Uint8Array(544);
  header.fill(170, 60, 165);
  const record = new Uint8Array(162);
  record[31] = 1;
  record[25] = 100;
  record[24] = 100;
  for (let s = 0; s < 10; s++) record[82 + s * 8] = 0xff;
  return { header, characters: [{ name: 'A', record }] };
};

const group = { monsters: [0], sizes: [1] };

const setup = (overrides: Partial<FightPanelDeps> = {}) => {
  const play = createPlayState();
  const commandBox = node('div');
  const battleLog = node('pre');
  const battleButton = node('button');
  const battleSelect = node('select');
  const info = node('p');
  let shown = 0;
  const deps: FightPanelDeps = {
    play,
    commandBox: commandBox as never,
    battleLog: battleLog as never,
    battleButton: battleButton as never,
    battleSelect: battleSelect as never,
    battleGroups: [group],
    effects: {},
    startCharacters: [],
    info: info as never,
    partyNames: ['A'],
    random: (most) => most,
    itemTable: () => [],
    monstersNow: () => [{ name: 'Rat', stats: new Uint8Array(35) }],
    itemEffects: () => ({}),
    spellNamesNow: () => [],
    spellRulesNow: () => [],
    giveRewards: () => ['loot'],
    showParty: () => {
      shown++;
    },
    ...overrides,
  };
  const panel = createFightPanel(deps);
  return { play, commandBox, battleLog, battleButton, battleSelect, info, panel, shown: () => shown };
};

const roundButtonOf = (commandBox: FakeNode): FakeNode => commandBox.children[commandBox.children.length - 1] as FakeNode;

describe('createFightPanel', () => {
  const saved = { document: (globalThis as { document?: unknown }).document, option: (globalThis as { Option?: unknown }).Option };
  beforeEach(() => {
    Object.assign(globalThis, { document: { createElement: node }, Option: FakeOption });
  });
  afterEach(() => {
    Object.assign(globalThis, { document: saved.document, Option: saved.option });
  });

  it('does not begin a fight without a session', () => {
    const { panel, play } = setup();
    expect(panel.begin(group)).toBe('');
    expect(play.activeFight).toBeUndefined();
  });

  it('does not begin a fight without item effects', () => {
    const { panel, play } = setup({ itemEffects: () => undefined });
    play.session = newSession(startParty());
    expect(panel.begin(group)).toBe('');
    expect(play.activeFight).toBeUndefined();
  });

  it('begins a fight and offers a command row and the round button', () => {
    const { panel, play, commandBox, battleLog } = setup();
    battleLog.textContent = 'old';
    play.session = newSession(startParty());
    expect(panel.begin(group)).toBe(' A fight begins: choose a command for each character and press Round.');
    expect(play.activeFight?.live).toEqual([0]);
    expect(battleLog.textContent).toBe('');
    expect(commandBox.children).toHaveLength(3);
    expect(roundButtonOf(commandBox).tag).toBe('button');
  });

  it('plays rounds until the fight is over and reports it', () => {
    const { panel, play, commandBox, info, shown, battleLog } = setup();
    play.session = newSession(startParty());
    panel.begin(group);
    for (let n = 0; n < 200 && play.activeFight; n++) roundButtonOf(commandBox).handlers.click();
    expect(play.activeFight).toBeUndefined();
    expect(commandBox.children).toHaveLength(0);
    expect(info.textContent).toMatch(/^The fight is over: /);
    expect(shown()).toBeGreaterThan(0);
    expect(battleLog.textContent).toContain('loot');
  });

  it('ignores the round button without a fight', () => {
    const { panel, play, commandBox, info } = setup();
    play.session = newSession(startParty());
    panel.begin(group);
    const button = roundButtonOf(commandBox);
    play.activeFight = undefined;
    button.handlers.click();
    expect(info.textContent).toBe('');
  });

  it('ignores the starting party fight without a known group', () => {
    const { battleButton, battleLog, battleSelect } = setup();
    battleSelect.value = '5';
    battleButton.handlers.click();
    expect(battleLog.textContent).toBe('');
  });

  it('fights the starting party when a group is chosen', () => {
    const { battleButton, battleLog, battleSelect } = setup({
      startCharacters: [{ name: 'A', record: startParty().characters[0].record }],
    });
    battleSelect.value = '0';
    battleButton.handlers.click();
    expect(battleLog.textContent).toMatch(/The party wins\.|The party is lost\.|The fight goes on\./);
  });
});
