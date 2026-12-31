import { describe, expect, it } from 'vitest';
import { createLoader, insideMessage, readSave, type LoadGameDeps } from '../src/ui/loadGame.ts';
import { createRulesState } from '../src/ui/rulesState.ts';
import { createPlayState } from '../src/ui/playState.ts';
import { defaultRules, newSession, save, type Session } from '../src/game/session.ts';
import type { StartParty } from '../src/game/model.ts';
import type { FighterItem } from '../src/game/fighters.ts';

const record = new Uint8Array(162);
const party = (): StartParty => {
  const header = new Uint8Array(544);
  header.fill(170, 60, 165);
  return { header, characters: [{ name: 'X', record: record.slice() }] };
};

const text = (change: (session: Session) => void = () => undefined): string => {
  const session = newSession(party());
  change(session);
  return save(session);
};

describe('readSave', () => {
  it('reports a missing save and a missing record size', () => {
    expect(readSave(undefined, null, record.length)).toEqual({ message: 'There is no saved game.' });
    expect(readSave(undefined, text(), undefined)).toEqual({ message: 'There is no saved game.' });
    expect(readSave('', null, record.length)).toEqual({ message: 'There is no saved game.' });
  });

  it('prefers the picked file over the stored save', () => {
    const picked = text((session) => {
      session.position = { map: 3, x: 4, y: 5 };
    });
    const result = readSave(picked, text(), record.length);
    expect('session' in result && result.session.position).toEqual({ map: 3, x: 4, y: 5 });
  });

  it('reads the stored save when no file was picked', () => {
    const result = readSave(undefined, text(), record.length);
    expect('session' in result).toBe(true);
  });

  it('says the saved game was kept when a picked file is invalid', () => {
    const result = readSave('not a save', text(), record.length);
    expect('message' in result && result.message).toMatch(/^That file is not a saved game, so your saved game was kept \(.+\)\.$/);
  });

  it('gives the plain error for an invalid stored save', () => {
    const result = readSave(undefined, 'not a save', record.length);
    expect('message' in result && result.message).toBeTruthy();
    expect('message' in result && result.message).not.toMatch(/saved game was kept/);
  });
});

describe('insideMessage', () => {
  it('names the dungeon letter', () => {
    expect(insideMessage(true, 0)).toBe('Game loaded. The party is back in dungeon A.');
    expect(insideMessage(true, 6)).toBe('Game loaded. The party is back in dungeon G.');
  });

  it('says the party stands outside when the dungeon cannot be entered', () => {
    expect(insideMessage(false, 3)).toBe(
      'Game loaded, but the dungeon cannot be entered with the files at hand, so the party stands outside.',
    );
  });
});

describe('createLoader', () => {
  const build = (over: Partial<LoadGameDeps> & { saved?: string | null; picked?: string; dos?: boolean }) => {
    const calls: string[] = [];
    const stores: string[] = [];
    const controls = {
      rules: { value: '' },
      battle: { value: '' },
      robbed: { checked: false },
      inline: { checked: false },
      routines: { checked: false },
      quick: { checked: false },
      board: { checked: false },
      walk: { checked: false },
    };
    const info = { textContent: '' as string | null };
    const rules = createRulesState('dos');
    const play = createPlayState();
    const table: FighterItem[] = [];
    let picked = over.picked;
    const deps: LoadGameDeps = {
      play,
      rules,
      versions: ['dos'],
      available: ['dos'],
      dos: over.dos ?? true,
      recordSize: record.length,
      takeImport: () => {
        const taken = picked;
        picked = undefined;
        return taken;
      },
      stored: () => over.saved ?? null,
      store: (value) => stores.push(value),
      rulesSelect: controls.rules,
      battleRulesSelect: () => controls.battle,
      robbedBox: controls.robbed,
      inlineBox: controls.inline,
      routinesBox: controls.routines,
      quickBox: controls.quick,
      boardBox: controls.board,
      walkBox: controls.walk,
      attachBoard: () => calls.push('attach'),
      buildItemTable: () => {
        calls.push('table');
        return table;
      },
      drawRules: () => calls.push('draw'),
      placeOutside: () => calls.push('place'),
      showParty: () => calls.push('party'),
      apply: () => calls.push('apply'),
      resumeInside: (dungeon) => {
        calls.push(`resume${dungeon}`);
        return true;
      },
      info,
      ...over,
    };
    return { deps, calls, stores, controls, info, rules, play, table, run: createLoader(deps) };
  };

  it('says so and changes nothing when there is no save', () => {
    const t = build({});
    t.run();
    expect(t.info.textContent).toBe('There is no saved game.');
    expect(t.play.session).toBeUndefined();
    expect(t.calls).toEqual([]);
  });

  it('keeps the stored save and the session when a picked file is invalid', () => {
    const t = build({ picked: 'junk', saved: text() });
    t.run();
    expect(t.info.textContent).toMatch(/saved game was kept/);
    expect(t.play.session).toBeUndefined();
    expect(t.stores).toEqual([]);
    expect(t.calls).toEqual([]);
  });

  it('stores a valid picked file and runs the steps in the original order', () => {
    const picked = text();
    const t = build({ picked, saved: text() });
    t.run();
    expect(t.stores).toEqual([picked]);
    expect(t.calls).toEqual(['attach', 'table', 'draw', 'place', 'party', 'apply']);
    expect(t.info.textContent).toBe('Game loaded.');
    expect(t.controls.walk.checked).toBe(true);
    expect(t.rules.itemTable).toBe(t.table);
  });

  it('does not store the stored save again', () => {
    const t = build({ saved: text() });
    t.run();
    expect(t.stores).toEqual([]);
    expect(t.play.session).toBeDefined();
  });

  it('takes a picked file only once', () => {
    const picked = text();
    const t = build({ picked });
    t.run();
    t.run();
    expect(t.stores).toEqual([picked]);
    expect(t.info.textContent).toBe('There is no saved game.');
  });

  it('applies the saved rules to the controls and needs the DOS files for the engine boxes', () => {
    const saved = text((session) => {
      session.rules = { ...defaultRules(), robbed: false, inline: true, routines: true, quick: true, board: true };
    });
    const withDos = build({ saved });
    withDos.run();
    expect(withDos.controls.robbed.checked).toBe(false);
    expect(
      [withDos.controls.inline, withDos.controls.routines, withDos.controls.quick, withDos.controls.board].map((box) => box.checked),
    ).toEqual([true, true, true, true]);
    expect(withDos.controls.rules.value).toBe('default');
    expect(withDos.controls.battle.value).toBe('dos');

    const withoutDos = build({ saved, dos: false });
    withoutDos.run();
    expect(
      [withoutDos.controls.inline, withoutDos.controls.routines, withoutDos.controls.quick, withoutDos.controls.board].map(
        (box) => box.checked,
      ),
    ).toEqual([false, false, false, false]);
  });

  it('passes the engine boxes on to existing hooks and attaches the board only when it is missing', () => {
    const saved = text((session) => {
      session.rules = { ...defaultRules(), routines: true, quick: true, board: true };
    });
    const t = build({ saved });
    const live = { enabled: false };
    const fights = { enabled: false };
    const boardFights = { enabled: false };
    t.rules.live = live as never;
    t.rules.fights = fights as never;
    t.rules.boardFights = boardFights as never;
    t.run();
    expect([live.enabled, fights.enabled, boardFights.enabled]).toEqual([true, true, true]);
    expect(t.calls).not.toContain('attach');
  });

  it('resumes inside a dungeon after the outdoor map is shown and reports it', () => {
    const saved = text((session) => {
      session.inside = 2;
    });
    const t = build({ saved });
    t.run();
    expect(t.calls.at(-1)).toBe('resume2');
    expect(t.calls.indexOf('apply')).toBeLessThan(t.calls.indexOf('resume2'));
    expect(t.info.textContent).toBe('Game loaded. The party is back in dungeon C.');
  });

  it('reports a dungeon that cannot be entered', () => {
    const saved = text((session) => {
      session.inside = 1;
    });
    const t = build({ saved, resumeInside: () => false });
    t.run();
    expect(t.info.textContent).toBe('Game loaded, but the dungeon cannot be entered with the files at hand, so the party stands outside.');
  });
});
