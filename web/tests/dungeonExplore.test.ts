import { describe, expect, it } from 'vitest';
import type { Event } from '../src/game/dungeonMachine.ts';
import { LIFE_OFFSET } from '../src/game/session.ts';
import { IN_USE_OFFSET } from '../src/game/town.ts';
import {
  autosaveDue,
  boardShown,
  endState,
  dungeonKey,
  facingName,
  followDungeon,
  foldLog,
  loopKey,
  resumeEntry,
  robbedIn,
  savesDungeon,
  trackDungeon,
  withPosition,
} from '../src/ui/dungeonExplore.ts';

const text = (index: number) => `message ${index}`;

describe('dungeonKey', () => {
  it('turns the arrow keys into the digits that move the party', () => {
    expect(dungeonKey('ArrowUp')).toBe(0x38);
    expect(dungeonKey('ArrowDown')).toBe(0x32);
    expect(dungeonKey('ArrowLeft')).toBe(0x34);
    expect(dungeonKey('ArrowRight')).toBe(0x36);
  });

  it('passes the command keys, Return and Escape on', () => {
    expect(dungeonKey('<')).toBe(0x3c);
    expect(dungeonKey('>')).toBe(0x3e);
    expect(dungeonKey('e')).toBe(0x65);
    expect(dungeonKey('M')).toBe(0x4d);
    expect(dungeonKey('?')).toBe(0x3f);
    expect(dungeonKey('Escape')).toBe(0x1b);
    expect(dungeonKey('Enter')).toBe(0x0d);
  });

  it('leaves the keys the page needs for itself', () => {
    expect(dungeonKey('Tab')).toBeUndefined();
    expect(dungeonKey('Backspace')).toBeUndefined();
    expect(dungeonKey('Shift')).toBeUndefined();
    expect(dungeonKey('F5')).toBeUndefined();
  });
});

describe('facingName', () => {
  it('names the four facings and shows an unknown one as a number', () => {
    expect([0, 2, 4, 6].map(facingName)).toEqual(['north', 'east', 'south', 'west']);
    expect(facingName(3)).toBe('facing 3');
  });
});

describe('withPosition', () => {
  it('takes the square and facing from the source and nothing else', () => {
    const record = new Uint8Array(162).fill(7);
    const source = new Uint8Array(162).fill(9);
    source[79] = 4;
    source[80] = 5;
    source[81] = 6;
    const result = withPosition(record, source);
    expect([result[78], result[79], result[80], result[81], result[82]]).toEqual([7, 4, 5, 6, 7]);
    expect(record[79]).toBe(7);
  });
});

describe('foldLog', () => {
  it('adds messages, texts and answers as lines', () => {
    const events: Event[] = [
      { kind: 'message', index: 3 },
      { kind: 'text', text: 'Type order' },
      { kind: 'text', text: '  ' },
      { kind: 'question', answer: true },
    ];
    expect(foldLog([], events, text)).toEqual(['message 3', 'Type order', 'You say yes.']);
  });

  it('starts again after a clear', () => {
    const events: Event[] = [{ kind: 'clear' }, { kind: 'text', text: 'Nothing is found.' }];
    expect(foldLog(['old'], events, text)).toEqual(['Nothing is found.']);
  });

  it('reports camp, leaving and the ending', () => {
    const events: Event[] = [{ kind: 'camp' }, { kind: 'leave' }, { kind: 'ending' }];
    expect(foldLog([], events, text)).toEqual([
      'The party may make camp: use the camp controls.',
      'You leave the dungeon.',
      'The game ends here.',
    ]);
  });

  it('ignores events that show nothing and keeps the last lines only', () => {
    const events: Event[] = [{ kind: 'save' }, { kind: 'interrupt', number: 16 }, { kind: 'battle', monsters: [1], sizes: [2] }];
    expect(foldLog(['a'], events, text)).toEqual(['a']);
    const many: Event[] = Array.from({ length: 20 }, (_, k): Event => ({ kind: 'message', index: k }));
    const folded = foldLog([], many, text, 5);
    expect(folded).toHaveLength(5);
    expect(folded[4]).toBe('message 19');
  });
});

describe('trackDungeon and savesDungeon', () => {
  it('follows the dungeon the loop reports once it has finished loading', () => {
    expect(trackDungeon({ dungeon: 4, loading: false }, { selector: 4, dungeon: 3 })).toEqual({ dungeon: 3, loading: false });
  });

  it('keeps the old dungeon while the selector says another one is loading, and when it is 0', () => {
    expect(trackDungeon({ dungeon: 4, loading: false }, { selector: 0x84, dungeon: 3 })).toEqual({ dungeon: 4, loading: true });
    expect(trackDungeon({ dungeon: 4, loading: false }, { selector: 0, dungeon: undefined })).toEqual({ dungeon: 4, loading: false });
  });

  it('counts a save event only when no dungeon was loading before the key', () => {
    const events: Event[] = [{ kind: 'question', answer: true }, { kind: 'save' }];
    expect(savesDungeon({ dungeon: 4, loading: false }, events)).toBe(true);
    expect(savesDungeon({ dungeon: 4, loading: true }, events)).toBe(false);
    expect(savesDungeon({ dungeon: 4, loading: false }, [{ kind: 'camp' }])).toBe(false);
  });
});

describe('followDungeon', () => {
  it('shows the dungeon the loop has loaded once it differs from the one shown', () => {
    expect(followDungeon({ dungeon: 3, loading: false }, 4)).toBe(3);
    expect(followDungeon({ dungeon: 3, loading: false }, 3)).toBe(3);
  });

  it('keeps the dungeon shown while another one is still loading', () => {
    expect(followDungeon({ dungeon: 4, loading: true }, 4)).toBe(4);
    expect(followDungeon({ dungeon: 3, loading: true }, 4)).toBe(4);
  });
});

const said = (...lines: string[]): Event[] => lines.map((line) => ({ kind: 'text', text: line }));

describe('boardShown', () => {
  it('turns on at the prompt of the battle board and stays on while the fight goes on', () => {
    expect(boardShown(false, said('Type order (', '<,>,', '?=Help)'))).toBe(true);
    expect(boardShown(true, said('"BATTLEAXE" HAROLD', 'Injury:'))).toBe(true);
    expect(boardShown(true, [])).toBe(true);
  });

  it('turns off for the prompts that are not the board: the dungeon, the quick combat question, the camp and the end of a fight', () => {
    expect(boardShown(true, said('Type order (', '<,>,', '? for help)'))).toBe(false);
    expect(boardShown(true, said('Use quick combat (y/n) ?'))).toBe(false);
    expect(boardShown(true, said('Press any key to continue.'))).toBe(false);
    expect(boardShown(true, said('Move money around', 'eXit Camp'))).toBe(false);
    expect(boardShown(true, said('Which character will be on point ?'))).toBe(false);
  });

  it('follows the last prompt when one snapshot holds several, and ignores events that are not text', () => {
    expect(boardShown(false, [...said('?=Help)'), { kind: 'clear' }, ...said('Press any key to continue.')])).toBe(false);
    expect(boardShown(false, [...said('Press any key to continue.'), ...said('?=Help)')])).toBe(true);
    expect(boardShown(true, [{ kind: 'clear' }, { kind: 'save' }])).toBe(true);
  });
});

describe('robbedIn', () => {
  it('sees the line the program prints when the party is robbed', () => {
    expect(robbedIn(said('The characters are robbed.', 'Press any key to continue.'))).toBe(true);
    expect(robbedIn(said('You wake up and find your enemies gone.'))).toBe(false);
    expect(robbedIn([{ kind: 'clear' }])).toBe(false);
  });
});

describe('loopKey', () => {
  it('maps the arrow keys to the digits that move the party in the dungeon', () => {
    expect(loopKey('ArrowUp', false)).toBe(0x38);
    expect(loopKey('ArrowLeft', false)).toBe(0x34);
  });

  it('sends the arrow keys as the extended codes of the keyboard while the battle board is shown', () => {
    expect(loopKey('ArrowUp', true)).toBe(0xc8);
    expect(loopKey('ArrowRight', true)).toBe(0xcd);
    expect(loopKey('y', true)).toBe(0x79);
    expect(loopKey('Enter', true)).toBe(0x0d);
  });
});

describe('resumeEntry', () => {
  it('reads the square and facing of every character from its record', () => {
    const records = [new Uint8Array(162), new Uint8Array(162)];
    records[0].set([3, 4, 2], 79);
    records[1].set([5, 6, 4], 79);
    expect(resumeEntry(records)).toEqual({ columns: [3, 5], rows: [4, 6], facing: [2, 4] });
  });
});

describe('endState', () => {
  const member = (life: number, inUse = 1) => {
    const record = new Uint8Array(100);
    record[IN_USE_OFFSET] = inUse;
    record[LIFE_OFFSET] = life;
    return record;
  };

  it('reports a lost party when every character in use has no life left', () => {
    expect(endState([member(0), member(0), member(7, 0)], [])).toBe('lost');
  });

  it('keeps going while one character in use lives', () => {
    expect(endState([member(0), member(3)], [])).toBeUndefined();
    expect(endState([member(1)], [])).toBeUndefined();
  });

  it('does not call an empty party lost', () => {
    expect(endState([], [])).toBeUndefined();
    expect(endState([member(0, 0)], [])).toBeUndefined();
  });

  it('reports the ending from the event, even with a living party', () => {
    expect(endState([member(5)], [{ kind: 'ending' }])).toBe('ending');
  });

  it('ignores other events', () => {
    expect(endState([member(5)], [{ kind: 'leave' }])).toBeUndefined();
  });
});

describe('autosaveDue', () => {
  const idle = { playing: true, over: false, busy: false, left: false, fought: false, saved: false };

  it('saves on leaving, after a fight and on a save square', () => {
    expect(autosaveDue({ ...idle, left: true })).toBe(true);
    expect(autosaveDue({ ...idle, fought: true })).toBe(true);
    expect(autosaveDue({ ...idle, saved: true })).toBe(true);
  });

  it('does not save without a trigger', () => {
    expect(autosaveDue(idle)).toBe(false);
  });

  it('does not save in the viewer, after the game is over or in the middle of a fight', () => {
    expect(autosaveDue({ ...idle, left: true, playing: false })).toBe(false);
    expect(autosaveDue({ ...idle, left: true, over: true })).toBe(false);
    expect(autosaveDue({ ...idle, left: true, busy: true })).toBe(false);
  });
});
