import { describe, expect, it } from 'vitest';
import { Cpu } from '../src/game/cpu86.ts';

function program(bytes: number[]): Cpu {
  const cpu = new Cpu();
  cpu.memory.set(bytes, 0x1000);
  cpu.s[1] = 0x100;
  cpu.s[2] = 0x200;
  cpu.s[3] = 0x300;
  cpu.r[4] = 0x1000;
  cpu.ip = 0;
  return cpu;
}

function run(cpu: Cpu, steps: number): void {
  for (let k = 0; k < steps; k++) cpu.step();
}

describe('the 8086 interpreter', () => {
  it('moves and adds with carry', () => {
    const cpu = program([0xb8, 0xff, 0xff, 0x05, 0x02, 0x00]);
    run(cpu, 2);
    expect(cpu.r[0]).toBe(1);
    expect(cpu.flags & 1).toBe(1);
  });
  it('sets the zero flag when a subtraction ends at 0', () => {
    const cpu = program([0xb0, 0x05, 0x2c, 0x05]);
    run(cpu, 2);
    expect(cpu.r[0] & 0xff).toBe(0);
    expect(cpu.flags & 0x40).toBe(0x40);
  });
  it('takes a conditional jump only when the flag says so', () => {
    const cpu = program([0xb0, 0x01, 0x3c, 0x01, 0x74, 0x02, 0xb0, 0x09, 0x90, 0x90]);
    run(cpu, 3);
    expect(cpu.ip).toBe(8);
    expect(cpu.r[0] & 0xff).toBe(1);
  });
  it('pushes, pops, calls and returns near', () => {
    const cpu = program([0xe8, 0x02, 0x00, 0xf4, 0x90, 0xb8, 0x07, 0x00, 0xc3]);
    run(cpu, 3);
    expect(cpu.r[0]).toBe(7);
    expect(cpu.ip).toBe(3);
  });
  it('multiplies and divides signed numbers', () => {
    const cpu = program([0xb8, 0xfd, 0xff, 0xbb, 0x04, 0x00, 0xf7, 0xeb, 0xb9, 0x03, 0x00, 0x99, 0xf7, 0xf9]);
    run(cpu, 3);
    expect(cpu.r[0]).toBe(0xfff4);
    expect(cpu.r[2]).toBe(0xffff);
    run(cpu, 3);
    expect(cpu.r[0]).toBe(0xfffc);
    expect(cpu.r[2]).toBe(0);
  });
  it('copies a string with rep movsb', () => {
    const cpu = program([0xfc, 0xf3, 0xa4]);
    cpu.s[0] = 0x400;
    cpu.memory.set([1, 2, 3], cpu.physical(0x300, 0x10));
    cpu.r[6] = 0x10;
    cpu.r[7] = 0x20;
    cpu.r[1] = 3;
    run(cpu, 2);
    expect(Array.from(cpu.memory.subarray(cpu.physical(0x400, 0x20), cpu.physical(0x400, 0x23)))).toEqual([1, 2, 3]);
  });
  it('lets a hook take the place of a far call', () => {
    const cpu = program([0x9a, 0x10, 0x00, 0x50, 0x00]);
    cpu.hooks.set(0x510, (c) => {
      c.r[0] = 42;
    });
    run(cpu, 1);
    expect(cpu.r[0]).toBe(42);
    expect(cpu.ip).toBe(5);
  });
  it('refuses an opcode it does not know', () => {
    expect(() => run(program([0x0f]), 1)).toThrow();
  });
  it('reads the argument of a far routine whether it was called far or by a near call after pushing the code segment', () => {
    const near = program([0xb8, 0x63, 0x00, 0x50, 0x0e, 0xe8, 0x18, 0x00]);
    let nearSeen = -1;
    near.hooks.set(near.physical(0x100, 0x20), (c) => {
      nearSeen = c.farArgument(0);
    });
    run(near, 4);
    expect(nearSeen).toBe(0x63);
    expect(near.r[4]).toBe(0x1000 - 2);

    const far = program([0xb8, 0x63, 0x00, 0x50, 0x9a, 0x20, 0x00, 0x00, 0x01]);
    let farSeen = -1;
    far.hooks.set(far.physical(0x100, 0x20), (c) => {
      farSeen = c.farArgument(0);
    });
    run(far, 3);
    expect(farSeen).toBe(0x63);
    expect(far.r[4]).toBe(0x1000 - 2);
  });
});
