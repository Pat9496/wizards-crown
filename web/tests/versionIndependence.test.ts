import { describe, expect, it } from 'vitest';
import { unavailableLoops } from '../src/data/availability.ts';
import { completeImages, packImages, unpackImages, withoutStoreFiles } from '../src/data/bundle.ts';
import { DosFiles } from '../src/data/dosFiles.ts';
import { dosEncounterZones } from '../src/data/encounterRules.ts';
import { findImages } from '../src/data/files.ts';
import { emptyImages, versions, type GameImages } from '../src/data/images.ts';
import { loadGameData } from '../src/data/load.ts';
import { outdoorTileSets } from '../src/data/tilesets.ts';
import { battleLooks } from '../src/ui/battleLook.ts';
import { defaultBattleRules } from '../src/game/model.ts';

const all = findImages();
const complete = versions(all).length === 3;

function only(...keep: ('dos' | 'atari-st' | 'disks' | 'cartridge')[]): GameImages {
  const images = emptyImages();
  if (keep.includes('dos')) images.dos = all.dos;
  if (keep.includes('atari-st')) {
    images.program = all.program;
    images.data = all.data;
  }
  if (keep.includes('disks')) images.c64Disks = all.c64Disks;
  if (keep.includes('cartridge')) images.cartridge = all.cartridge;
  return images;
}

describe.skipIf(!complete)('supplying one version only', () => {
  const bundled = unpackImages(packImages(withoutStoreFiles(all)));

  it('loads a lone C64 cartridge', () => {
    const data = loadGameData(only('cartridge'));
    expect(data.versions).toEqual(['c64']);
    expect(data.encounterZones.c64).toHaveLength(105);
    expect(data.missing).toEqual([]);
  });
  it('reads the cartridge zones as DOS has them, except the one record the cartridge shortens', () => {
    const zones = loadGameData(only('cartridge')).encounterZones.c64!;
    const dos = dosEncounterZones(all.dos!.read('e000e104.dat'));
    const different = zones.map((zone, n) => (JSON.stringify(zone) === JSON.stringify(dos[n]) ? -1 : n)).filter((n) => n >= 0);
    expect(different).toEqual([90]);
    expect(zones[90].entries).toEqual(dos[90].entries.slice(0, 4));
  });
  it('still reads the C64 disks as before', () => {
    const disks = loadGameData(only('disks'));
    const crt = loadGameData(only('cartridge'));
    expect(disks.encounterZones.c64).toHaveLength(105);
    expect(disks.encounterZones.c64![17]).not.toEqual(crt.encounterZones.c64![17]);
  });
  it('loads a partial DOS copy through the bundle', () => {
    const partial = emptyImages();
    partial.dos = new DosFiles([['wc.exe', all.dos!.read('wc.exe')]]);
    expect(() => loadGameData(partial)).toThrow();
    const data = loadGameData(completeImages(partial, bundled));
    expect(data.versions).toEqual(['dos', 'atari-st', 'c64']);
  });
  it('gives the same data whichever single version is supplied, once the bundle completes it', () => {
    const reference = loadGameData(completeImages(only('dos'), bundled));
    for (const own of [only('atari-st'), only('disks'), only('cartridge')]) {
      const data = loadGameData(completeImages(own, bundled));
      expect(data.versions).toEqual(reference.versions);
      expect(data.maps).toEqual(reference.maps);
      expect(data.monsters).toEqual(reference.monsters);
      expect(Object.keys(data.startParty)).toEqual(Object.keys(reference.startParty));
      expect(Object.keys(data.dungeonEntries)).toEqual(Object.keys(reference.dungeonEntries));
      expect(Object.keys(data.skills)).toEqual(Object.keys(reference.skills));
      expect(unavailableLoops(data, completeImages(own, bundled))).toEqual([]);
    }
  });
  it('defaults to the DOS battle rules and the Enhanced Atari ST look whichever version is supplied', () => {
    for (const own of [only('dos'), only('atari-st'), only('disks'), only('cartridge')]) {
      const merged = completeImages(own, bundled);
      expect(defaultBattleRules(loadGameData(merged))).toBe('dos');
      expect(outdoorTileSets(merged)[0].label).toBe('Atari ST (enhanced)');
      expect(battleLooks(merged).looks[0].label).toBe('Atari ST (enhanced)');
    }
  });
  it('says which loops are unavailable when no bundle fills the gaps', () => {
    const lone = only('disks');
    const notes = unavailableLoops(loadGameData(lone), lone);
    expect(notes.some((line) => line.startsWith('Walk has no starting party'))).toBe(true);
    expect(notes.some((line) => line.includes('need the DOS files'))).toBe(true);
    expect(unavailableLoops(loadGameData(only('dos')), only('dos'))).toEqual([]);
  });
  it('leaves the store metadata out of the bundle', () => {
    expect(bundled.dos!.names().some((name) => name.startsWith('goggame-'))).toBe(false);
    expect(bundled.dos!.exists('wc.exe')).toBe(true);
  });
});
