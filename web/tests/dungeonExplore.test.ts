import { describe, expect, it } from 'vitest';
import type { Event } from '../src/game/dungeonMachine.ts';
import { dungeonKey, facingName, followDungeon, foldLog, savesDungeon, trackDungeon, withPosition } from '../src/ui/dungeonExplore.ts';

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
