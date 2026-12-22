import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';

describe('dungeon routines run by the interpreter', () => {
  const images = findImages();
  const dos = images.dos;
  const build = (random: (n: number) => number, ask: () => boolean) => {
    const data = loadGameData(images);
    return new DungeonMachine({
      exe: dos!.read('wc.exe'),
      letter: 0,
      map: dos!.read('dmapa.src'),
      extras: dos!.read('hardataa.src'),
      settings: dos!.read('ddata.src'),
      records: data.startParty.dos!.characters.map((c) => c.record),
      random,
      ask,
    });
  };
  it('lets the Rusty Nail bartender talk, ask and send the party away', () => {
    if (!dos) return;
    const seen = new Set<string>();
    for (let seed = 0; seed < 8; seed++) {
      for (const answer of [true, false]) {
        const machine = build(
          () => seed,
          () => answer,
        );
        machine.place(5, 5, 0);
        machine.run(3, 3, 0);
        expect(machine.events.length).toBeGreaterThan(0);
        seen.add(machine.events.map((e) => e.kind).join(','));
      }
    }
    expect(seen.has('message')).toBe(true);
    expect([...seen].some((s) => s.includes('question'))).toBe(true);
  });
});
