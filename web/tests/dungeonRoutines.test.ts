import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';

const ROUTINES = [30, 10, 30, 19, 24, 32, 15, 15, 9, 27, 5, 15];
const UNFINISHED = new Set<string>();
const KEYS = [0x61, 0x78, 0x0d, 0x79, 0x6e, 0x31, 0x20];

describe('every dungeon routine of the DOS program', () => {
  const images = findImages();
  const dos = images.dos;
  it('runs to its end in the interpreter in at least one of three tries, except the ones listed', () => {
    if (!dos) return;
    const start = loadGameData(images).startParty.dos!;
    const records = start.characters.map((c) => c.record);
    const header = start.header;
    const exe = dos.read('wc.exe');
    const failed: string[] = [];
    ROUTINES.forEach((count, letter) => {
      const name = String.fromCharCode(97 + letter);
      for (let routine = 0; routine < count; routine++) {
        const label = `${name.toUpperCase()}${routine}`;
        if (UNFINISHED.has(label)) continue;
        let lastError = '';
        let finished = false;
        for (let trial = 0; trial < 3 && !finished; trial++) {
          let keys = trial;
          try {
            const machine = new DungeonMachine({
              exe,
              letter,
              map: dos.read(`dmap${name}.src`),
              extras: dos.read(`hardata${name}.src`),
              settings: dos.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
              records,
              header,
              random: (most) => Math.floor(Math.random() * (most + 1)),
              ask: () => trial % 2 === 0,
              key: trial === 0 ? undefined : () => KEYS[keys++ % KEYS.length],
            });
            machine.place(5, 5, 0);
            machine.run(routine, 3, 0);
            finished = true;
          } catch (error) {
            lastError = String(error);
          }
        }
        if (!finished) failed.push(`${label}: ${lastError}`);
      }
    });
    expect(failed).toEqual([]);
  }, 120000);
});
