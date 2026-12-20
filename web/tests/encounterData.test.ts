import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';

const data = loadGameData(findImages());

describe('the encounter tables of the real game', () => {
  it('read 105 zones with the five tables of 105 bytes', () => {
    for (const rules of Object.values(data.encounterRules)) {
      for (const table of [rules.day, rules.night, rules.second, rules.step, rules.floor]) expect(table.length).toBe(105);
    }
    expect(Object.keys(data.encounterRules).length).toBeGreaterThan(0);
  });
  it('agree between DOS and the C64', () => {
    const { dos, c64 } = data.encounterRules;
    if (!dos || !c64) return;
    expect([...dos.day]).toEqual([...c64.day]);
    expect([...dos.night]).toEqual([...c64.night]);
    expect([...dos.second]).toEqual([...c64.second]);
    expect([...dos.step]).toEqual([...c64.step]);
    expect([...dos.floor]).toEqual([...c64.floor]);
  });
  it('point every group entry of the DOS zones at one of the 81 groups', () => {
    const zones = data.encounterZones.dos;
    if (!zones) return;
    for (const zone of zones) for (const entry of [...zone.entries, zone.fixed]) if (entry >= 0x80) expect(entry & 0x7f).toBeLessThan(81);
  });
});
