import { describe, expect, it } from 'vitest';
import { Cpu } from '../src/game/cpu86.ts';
import { installDosEnvironment } from '../src/game/dosEnvironment.ts';

const MALLOC = 0x21736;
const HEAP = { start: 0x1000, end: 0x1100 };

function machine(): Cpu {
  const cpu = new Cpu();
  cpu.s[1] = 0x100;
  cpu.s[2] = 0x200;
  cpu.r[4] = 0x1000;
  installDosEnvironment(cpu, { read: () => new Uint8Array() }, HEAP);
  return cpu;
}

function allocate(cpu: Cpu, caller: number, size: number): number {
  cpu.ip = caller;
  cpu.write16(cpu.s[2], cpu.r[4], size);
  cpu.hooks.get(MALLOC)!(cpu);
  return cpu.r[0];
}

describe('the allocator of the DOS environment', () => {
  it('hands out blocks one after the other, rounded up to whole words', () => {
    const cpu = machine();
    expect(allocate(cpu, 0x10, 99)).toBe(0x1000);
    expect(allocate(cpu, 0x20, 100)).toBe(0x1064);
  });

  it('returns 0 when the heap is full', () => {
    const cpu = machine();
    expect(allocate(cpu, 0x10, 200)).toBe(0x1000);
    expect(allocate(cpu, 0x20, 100)).toBe(0);
  });

  it('gives a full heap the block that the same call asked for before', () => {
    const cpu = machine();
    expect(allocate(cpu, 0x10, 100)).toBe(0x1000);
    expect(allocate(cpu, 0x20, 100)).toBe(0x1064);
    expect(allocate(cpu, 0x10, 100)).toBe(0x1000);
    expect(allocate(cpu, 0x20, 100)).toBe(0x1064);
  });

  it('does not reuse a block for another call or another size', () => {
    const cpu = machine();
    expect(allocate(cpu, 0x10, 100)).toBe(0x1000);
    expect(allocate(cpu, 0x20, 100)).toBe(0x1064);
    expect(allocate(cpu, 0x30, 100)).toBe(0);
    expect(allocate(cpu, 0x10, 200)).toBe(0);
  });
});
