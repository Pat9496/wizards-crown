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

describe('the encounter tables of every version', () => {
  it('give the same limits, steps and floors in DOS, the Atari ST and the C64', () => {
    const all = Object.values(data.encounterRules);
    for (const rules of all) {
      expect([...rules.day]).toEqual([...all[0].day]);
      expect([...rules.night]).toEqual([...all[0].night]);
      expect([...rules.second]).toEqual([...all[0].second]);
      expect([...rules.step]).toEqual([...all[0].step]);
      expect([...rules.floor]).toEqual([...all[0].floor]);
    }
  });
  it('give 105 zones in every version, equal to DOS except one entry of the C64', () => {
    const { dos, ...others } = data.encounterZones;
    for (const zones of Object.values(data.encounterZones)) expect(zones.length).toBe(105);
    if (!dos) return;
    for (const [version, zones] of Object.entries(others)) {
      const different = zones.flatMap((zone, n) => (JSON.stringify(zone) === JSON.stringify(dos[n]) ? [] : [n]));
      expect(different).toEqual(version === 'c64' ? [17] : []);
    }
  });
});
