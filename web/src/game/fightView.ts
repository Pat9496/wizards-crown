import type { Cpu } from './cpu86.ts';
import { callFar } from './dosMachine.ts';
import { DATA_SEGMENT as DS } from './dungeonMachine.ts';

const ENTRY_BASE = 0x7c58;
const ENTRY_SIZE = 0x32;
const ENTRY_COUNT = 32;
const PARTY_ENTRIES = 8;
const RECORD_BASE = 0x6df7;
const RECORD_SIZE = 162;
const RECORD_PICTURE = 41;
const MONSTER_TABLE = 0x7c56;
const MONSTER_SIZE = 0x38;
const MONSTER_PICTURE = 39;
const COMMAND_CHECK_SEGMENT = 0x090e;
const COMMAND_CHECK_OFFSET = 0x01dc;
const COMMAND_LETTERS = 0x2311;
const COMMAND_COUNT = 21;
const COMMAND_REFUSED = 0xffff;
const SEGMENT_SIZE = 0x10000;
const STATE_NONE = 0;
const STATE_DEAD = 0xff;

export interface FighterView {
  index: number;
  id: number;
  x: number;
  y: number;
  state: number;
  injury: number;
  bleeding: number;
  life: number;
  picture: number;
}

export function readFighters(cpu: Cpu): FighterView[] {
  const found: FighterView[] = [];
  const monsters = cpu.read16(DS, MONSTER_TABLE);
  for (let k = 0; k < ENTRY_COUNT; k++) {
    const at = ENTRY_BASE + k * ENTRY_SIZE;
    const state = cpu.read8(DS, at + 3);
    if (state === STATE_NONE || state === STATE_DEAD) continue;
    const id = cpu.read8(DS, at);
    found.push({
      index: k,
      id,
      x: cpu.read8(DS, at + 1),
      y: cpu.read8(DS, at + 2),
      state,
      injury: cpu.read8(DS, at + 5) + cpu.read8(DS, at + 6),
      bleeding: cpu.read8(DS, at + 7) + cpu.read8(DS, at + 8),
      life: cpu.read8(DS, at + 9),
      picture:
        k < PARTY_ENTRIES
          ? cpu.read8(DS, RECORD_BASE + k * RECORD_SIZE + RECORD_PICTURE)
          : cpu.read8(DS, monsters + id * MONSTER_SIZE + MONSTER_PICTURE),
    });
  }
  return found;
}

export function fighterCommands(cpu: Cpu, fighter: number): string[] {
  const saved = { r: cpu.r.slice(), s: cpu.s.slice(), ip: cpu.ip, flags: cpu.flags, waiting: cpu.waiting };
  const base = DS * 16;
  const data = cpu.memory.slice(base, base + SEGMENT_SIZE);
  const letters: string[] = [];
  try {
    cpu.waiting = false;
    for (let command = 0; command < COMMAND_COUNT; command++)
      if (callFar(cpu, COMMAND_CHECK_SEGMENT, COMMAND_CHECK_OFFSET, [command, fighter]) !== COMMAND_REFUSED)
        letters.push(String.fromCharCode(cpu.read8(DS, COMMAND_LETTERS + command)).toLowerCase());
  } finally {
    cpu.memory.set(data, base);
    cpu.r.set(saved.r);
    cpu.s.set(saved.s);
    cpu.ip = saved.ip;
    cpu.flags = saved.flags;
    cpu.waiting = saved.waiting;
  }
  return letters;
}
