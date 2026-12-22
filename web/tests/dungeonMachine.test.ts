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
      header: data.startParty.dos!.header,
      random,
      ask,
    });
  };
  it('lets the Rusty Nail bartender talk, ask and send the party away', () => {
    if (!dos) return;
    const seen = new Set<string>();
    for (let seed = 0; seed < 8; seed++) {
      for (const answer of [true, false]) {
        let state = seed * 7919 + 13;
        const machine = build(
          (most) => {
            state = (state * 1103515245 + 12345) & 0x7fffffff;
            return (state >> 8) % (most + 1);
          },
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
  it('reads the settings block it is given and hands back what the routine changed', () => {
    if (!dos) return;
    const settings = dos.read('ddata.src').slice();
    settings[0x23] = 1;
    const data = loadGameData(images);
    const records = data.startParty.dos!.characters.map((c) => c.record.slice());
    records[0][0x42] = 1;
    const machine = new DungeonMachine({
      exe: dos.read('wc.exe'),
      letter: 0,
      map: dos.read('dmapa.src'),
      extras: dos.read('hardataa.src'),
      settings,
      records,
      header: data.startParty.dos!.header,
      random: () => 0,
      ask: () => true,
    });
    machine.place(5, 5, 0);
    machine.run(3, 3, 0);
    expect(machine.events).toEqual([{ kind: 'message', index: 5 }]);
    expect(machine.settings()[0x23]).toBe(0);
    machine.loadState(machine.map(), settings);
    expect(machine.settings()[0x23]).toBe(1);
  });
});
