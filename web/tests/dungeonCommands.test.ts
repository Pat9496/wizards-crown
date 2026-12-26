import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { seeded, type WalkSetup } from './harness/dungeonOracle.ts';
import { fresh, sequence } from './harness/commandParity.ts';

const images = findImages();
const dos = images.dos;
const FULL = process.env.WC_PARITY_FULL === '1';
const keys = (text: string): number[] => [...text].map((key) => key.charCodeAt(0));
const FORMATIONS = [1, 3, 8];

describe.skipIf(!dos)('dungeon commands against the DOS program', () => {
  const files = dos!;
  const data = loadGameData(images);

  const entrances = (): WalkSetup[] =>
    Array.from({ length: 12 }, (_, letter) =>
      (data.dungeonEntries.dos![String.fromCharCode(65 + letter)] ?? []).map((entry) => ({
        letter,
        column: entry.columns[0],
        row: entry.rows[0],
        facing: entry.facing[0],
        party: 1,
      })),
    ).flat();

  const SCRIPTS = [
    'axa',
    'aa',
    'aai',
    'aaib',
    'aaia',
    'aaiz',
    'aaif',
    'aaf',
    'aafb',
    'aafc',
    'aafh',
    'aaa',
    'aab',
    'aaz',
    'abi',
    'abf',
    'aba',
    'abix',
    'acf',
    'aca',
    'ahi',
    'ahf',
    'api',
    'apib',
    'apf',
    'apfc',
    'apa',
    'apia',
    'apix',
    'azq',
    'aAAI',
    'aAIB',
    'aPF',
    'aX',
    'aaiba',
    'abiaai',
  ].map(keys);

  it('alters the status of one member or the party, from every entrance', () => {
    const tally = fresh();
    for (const site of entrances())
      for (const party of FORMATIONS)
        for (const script of SCRIPTS) {
          if (!FULL && (site.letter + party + script.length) % 4 !== 0) continue;
          sequence(
            data,
            files,
            { ...site, party },
            [...script, 0x38, 0x38, 0x77],
            tally,
            `alter ${String.fromCharCode(...script)} ${site.letter} x${party}`,
          );
        }
    console.log(`alter scripts: ${tally.cases} cases, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 600_000);

  it('follows seeded random walks that include alter sequences', () => {
    const tally = fresh();
    const sites = entrances();
    const pool = [...keys('8888662244vwWnNaaaaabbbdhiffpxzAIFPX'), 0x3c, 0x3e, 27, 13];
    const walks = FULL ? 120 : 24;
    const steps = FULL ? 250 : 120;
    for (let seed = 0; seed < walks; seed++) {
      const next = seeded();
      for (let k = 0; k <= seed; k++) next(1);
      const site = sites[next(sites.length - 1)];
      const party = FORMATIONS[seed % FORMATIONS.length];
      const list = Array.from({ length: steps }, () => pool[next(pool.length - 1)]);
      sequence(data, files, { ...site, party }, list, tally, `random ${seed}`, seed + 9);
    }
    console.log(`alter random walks: ${tally.cases} walks, ${tally.presses} presses, ${tally.mismatches.length} mismatches`);
    expect(tally.mismatches.filter((line) => line !== '')).toEqual([]);
  }, 900_000);
});
