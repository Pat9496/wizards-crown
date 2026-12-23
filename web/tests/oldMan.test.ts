import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { oldMan } from '../src/game/oldMan.ts';

const exe = findImages().dos?.read('wc.exe');

describe.skipIf(!exe)('the old man in the park', () => {
  it('tells the story picked by the hour and remembers it', () => {
    const story = new Uint8Array(18).fill(255);
    const first = oldMan(exe!, 9, story);
    expect(first.heard).toBe(false);
    expect(story[9]).toBe(1);
    expect(first.intro[0]).toContain('old man');
    expect(first.story).toHaveLength(12);
    expect(first.story.join(' ')).toContain('Bealar');
    expect(first.story.at(-1)).toBe('He then walks off.');
  });
  it('has nothing new in the same hour slot', () => {
    const story = new Uint8Array(18).fill(255);
    oldMan(exe!, 1, story);
    expect(oldMan(exe!, 9, story)).toEqual({ heard: true, intro: ['Nothing is found.'], story: [] });
  });
  it('has a different story for every slot', () => {
    const tales = new Set<string>();
    for (let hour = 0; hour < 8; hour++) tales.add(oldMan(exe!, hour, new Uint8Array(18).fill(255)).story[4]);
    expect(tales.size).toBe(8);
  });
  it('gives the temple word in the second story', () => {
    expect(oldMan(exe!, 1, new Uint8Array(18).fill(255)).story.join(' ')).toContain('shalpa');
  });
});
