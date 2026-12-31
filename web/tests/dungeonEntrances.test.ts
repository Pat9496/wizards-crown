import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { dosDungeonEntries } from '../src/data/dungeonEntries.ts';
import { DUNGEON_EVENTS, dungeonForEvent } from '../src/game/dungeonEntrances.ts';
import { search } from '../src/game/encounter.ts';
import { GRID_SIZE } from '../src/game/model.ts';

const JUMP = 0xf789;
const SET_NUMBER = [0xc6, 0x06, 0x11, 0x73];

function handlerOf(image: Uint8Array, event: number): number {
  const operand = image[JUMP + 3] | (image[JUMP + 4] << 8);
  const table = JUMP + 5;
  const segment = table - operand;
  return segment + (image[table + event * 2] | (image[table + event * 2 + 1] << 8));
}

function numberSetBy(image: Uint8Array, from: number): number {
  for (let at = from; at < from + 0x60; at++) if (SET_NUMBER.every((byte, k) => image[at + k] === byte)) return image[at + 4];
  return -1;
}

describe('dungeon entrances', () => {
  it('map an event to a dungeon and nothing else', () => {
    expect(dungeonForEvent(16)).toBe(0);
    expect(dungeonForEvent(3)).toBeUndefined();
    expect(dungeonForEvent(27)).toBeUndefined();
  });
  const images = findImages();
  const dos = images.dos;
  it('agree with what the DOS program does for each event', () => {
    if (!dos) return;
    const exe = dos.read('wc.exe');
    const image = exe.subarray((exe[8] | (exe[9] << 8)) * 16);
    for (const [event, dungeon] of Object.entries(DUNGEON_EVENTS)) {
      const number = numberSetBy(image, handlerOf(image, Number(event)));
      expect(number & 0x7f).toBe(dungeon + 1);
      expect(String.fromCharCode(((number & 0x7f) + 0x60) & 0x7f)).toBe(String.fromCharCode(97 + dungeon));
    }
  });
  it('are found on the outdoor maps and have a party entry in every version', () => {
    if (!dos) return;
    const data = loadGameData(images);
    const entries = dosDungeonEntries(dos.read('wc.exe'));
    for (const zones of Object.values(data.encounterZones)) {
      const squares = new Map<number, string[]>();
      zones.forEach((zone, number) => {
        const event = Object.keys(DUNGEON_EVENTS)
          .map(Number)
          .find((e) => zone.fixed === e);
        if (event === undefined) return;
        const at: string[] = [];
        data.encounters.forEach((map, n) => {
          map.forEach((cell, k) => {
            if (cell === number) at.push(`${n}:${k % GRID_SIZE},${Math.floor(k / GRID_SIZE)}`);
          });
        });
        squares.set(event, at);
      });
      expect([...squares.keys()].sort()).toEqual([16, 21, 25, 26]);
      for (const [event, at] of squares) {
        expect(at.length).toBeGreaterThan(0);
        expect(entries[String.fromCharCode(65 + DUNGEON_EVENTS[event])].length).toBeGreaterThan(0);
      }
    }
  });
  it('can be found by searching the entrance square', () => {
    if (!dos) return;
    const data = loadGameData(images);
    const rules = Object.values(data.encounterRules)[0];
    const zones = Object.values(data.encounterZones)[0];
    const numbers = zones.flatMap((zone, number) => (zone.fixed in DUNGEON_EVENTS ? [number] : []));
    expect(numbers).toHaveLength(4);
    for (const number of numbers) {
      const counters = new Uint8Array(zones.length).fill(255);
      let calls = 0;
      const found = search(rules, counters, number, false, zones, (most) => (calls++ === 0 ? 1 : most));
      expect(found.kind).toBe('found');
      if (found.kind === 'found') expect(found.outcome).toEqual({ kind: 'event', event: zones[number].fixed });
    }
  });
});
