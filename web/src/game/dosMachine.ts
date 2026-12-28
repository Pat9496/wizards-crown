import { Cpu } from './cpu86.ts';

const MAGIC = 0x5a4d;
const HEADER_PARAGRAPHS = 8;
const DATA_SEGMENT = 0x2225;
const STACK_SEGMENT = 0x2b02;
const STACK_POINTER = 0xfff0;
const RETURN_SEGMENT = 0;
const RETURN_OFFSET = 0;

function programImage(exe: Uint8Array): Uint8Array {
  const word = (at: number) => exe[at] | (exe[at + 1] << 8);
  if (exe.length < 0x20 || word(0) !== MAGIC) throw new Error('The DOS program is not an MZ executable');
  return exe.subarray(word(HEADER_PARAGRAPHS) * 16);
}

export function dataSegment(exe: Uint8Array): Uint8Array {
  const start = DATA_SEGMENT * 16;
  return programImage(exe).subarray(start, start + 0x10000);
}

export function loadMachine(exe: Uint8Array): Cpu {
  const image = programImage(exe);
  const cpu = new Cpu();
  if (image.length > cpu.memory.length) throw new Error('The DOS program image does not fit in memory');
  cpu.memory.set(image);
  cpu.s[3] = DATA_SEGMENT;
  cpu.s[0] = DATA_SEGMENT;
  cpu.s[2] = STACK_SEGMENT;
  cpu.r[4] = STACK_POINTER;
  return cpu;
}

export function callFar(cpu: Cpu, segment: number, offset: number, args: readonly number[], limit = 2_000_000): number {
  const saved = cpu.r[4];
  for (const arg of [...args].reverse()) cpu.push(arg);
  cpu.push(RETURN_SEGMENT);
  cpu.push(RETURN_OFFSET);
  const marker = cpu.r[4] + 4;
  cpu.s[1] = segment;
  cpu.ip = offset;
  cpu.runUntil(marker, limit);
  cpu.r[4] = saved;
  return cpu.r[0];
}

export function callNear(cpu: Cpu, segment: number, offset: number, args: readonly number[], limit = 2_000_000): number {
  const saved = cpu.r[4];
  for (const arg of [...args].reverse()) cpu.push(arg);
  cpu.push(RETURN_OFFSET);
  const marker = cpu.r[4] + 2;
  cpu.s[1] = segment;
  cpu.ip = offset;
  cpu.runUntil(marker, limit);
  cpu.r[4] = saved;
  return cpu.r[0];
}

export interface Call {
  saved: number;
  marker: number;
}

export function beginFar(cpu: Cpu, segment: number, offset: number, args: readonly number[]): Call {
  const saved = cpu.r[4];
  for (const arg of [...args].reverse()) cpu.push(arg);
  cpu.push(RETURN_SEGMENT);
  cpu.push(RETURN_OFFSET);
  const marker = cpu.r[4] + 4;
  cpu.s[1] = segment;
  cpu.ip = offset;
  return { saved, marker };
}

export function continueFar(cpu: Cpu, call: Call, limit = 20_000_000): boolean {
  const finished = cpu.runUntil(call.marker, limit);
  if (finished) cpu.r[4] = call.saved;
  return finished;
}
