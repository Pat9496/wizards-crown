import { callFar, loadMachine } from './dosMachine.ts';
import { HOOK_ADDRESSES } from './dungeonMachine.ts';

const DS = 0x2225;
const GENERATOR_SEGMENT = 0x15ce;
const GENERATOR_OFFSET = 0x1755;
const LOOT_LIST = 0x832c;
const LOOT_COUNT = 0x8b2c;
const ENTRY_BYTES = 8;

export function randomItems(exe: Uint8Array, random: (most: number) => number, count: number): Uint8Array[] {
  const cpu = loadMachine(exe);
  cpu.hooks.set(HOOK_ADDRESSES.random, (c) => {
    c.r[0] = random(c.farArgument(0));
  });
  cpu.write16(DS, LOOT_COUNT, 0);
  const items: Uint8Array[] = [];
  for (let k = 0; k < count; k++) {
    callFar(cpu, GENERATOR_SEGMENT, GENERATOR_OFFSET, []);
    const from = cpu.physical(DS, LOOT_LIST + k * ENTRY_BYTES);
    items.push(cpu.memory.slice(from, from + ENTRY_BYTES));
  }
  return items;
}
