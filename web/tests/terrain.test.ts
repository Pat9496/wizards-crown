import { describe, expect, it } from 'vitest';
import { atariOutdoorShapes, dosOutdoorShapes, TERRAIN_USED } from '../src/data/terrain.ts';
import { loadGameData } from '../src/data/load.ts';
import { dataDisk, dosFiles, gameImages } from './helpers.ts';

describe('outdoor terrain', () => {
  it('maps every tile number the maps use to a shape of the 64', () => {
    const data = loadGameData(gameImages());
    const highest = Math.max(...data.maps.map((m) => Math.max(...m.tiles)));
    expect(highest).toBe(TERRAIN_USED - 1);
    const shapes = gameImages().data ? atariOutdoorShapes(dataDisk()) : dosOutdoorShapes(dosFiles());
    for (let t = 0; t < TERRAIN_USED; t++) expect(shapes[t]).toBeLessThan(64);
    for (let t = 0; t < 63; t++) expect(shapes[t]).toBe(t);
    expect([...shapes.subarray(63, TERRAIN_USED)]).toEqual([24, 25, 26, 27, 28, 35, 36, 37, 38, 39, 40, 48, 50, 51, 52, 53, 54, 55, 56]);
  });
  it('is the same in DOS and Atari ST', () => {
    const images = gameImages();
    if (!images.data || !images.dos) return;
    expect([...dosOutdoorShapes(dosFiles())]).toEqual([...atariOutdoorShapes(dataDisk())]);
  });
});
