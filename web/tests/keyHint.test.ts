import { describe, expect, it } from 'vitest';
import { keyHint } from '../src/ui/keyHint.ts';

describe('keyHint', () => {
  it('says nothing when no game is running', () => {
    expect(keyHint({ kind: 'idle' })).toBe('');
  });

  it('names the keys of the outdoor walk', () => {
    expect(keyHint({ kind: 'walk' })).toBe('Arrow keys step. S searches the square. C shows the party.');
  });

  it('names the keys of a fight', () => {
    expect(keyHint({ kind: 'tactical' })).toContain('battle');
  });

  it('points at the buttons when the game is over', () => {
    expect(keyHint({ kind: 'over' })).toBe('Choose Continue or Title.');
  });

  it('follows the dungeon prompt', () => {
    expect(keyHint({ kind: 'dungeon', prompt: 'Leave (Y/N)?' })).toBe('Y answers yes. N answers no.');
    expect(keyHint({ kind: 'dungeon', prompt: 'Name:' })).toBe('Type the answer and press Enter.');
    expect(keyHint({ kind: 'dungeon', prompt: '' })).toContain('Arrow keys move.');
    expect(keyHint({ kind: 'dungeon', prompt: 'Type order' })).toContain('< and > turn');
  });

  it('describes a choice between named options', () => {
    expect(keyHint({ kind: 'dungeon', prompt: 'Attack, Flee or Wait?' })).toBe('Press the key shown in the prompt. Escape goes back.');
  });
});
