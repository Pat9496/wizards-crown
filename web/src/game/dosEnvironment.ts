import type { Cpu } from './cpu86.ts';

const DS = 0x2225;
const DOS_INTERRUPT = 0x21;
const CODE_SEGMENT = 1;
const MALLOC = 0x21736;
const FIRST_HANDLE = 5;
const CARRY = 1;
const NOT_FOUND = 2;
const BAD_HANDLE = 6;
const NAME_LIMIT = 80;
const PRINT_END = 0x24;
const PRINT_LIMIT = 200;
const SEEK_START = 0;
const SEEK_HERE = 1;

export interface FileSource {
  read(name: string): Uint8Array;
}

interface Handle {
  data: Uint8Array;
  position: number;
}

export interface Heap {
  start: number;
  end: number;
}

export function installDosEnvironment(cpu: Cpu, files: FileSource, heap: Heap): void {
  const handles = new Map<number, Handle>();
  let next = FIRST_HANDLE;
  let top = heap.start;
  const previous = cpu.interrupt;

  const text = (offset: number, stop: (byte: number) => boolean, limit: number): string => {
    let out = '';
    for (let i = 0; i < limit; i++) {
      const byte = cpu.read8(DS, offset + i);
      if (stop(byte)) break;
      out += String.fromCharCode(byte);
    }
    return out;
  };

  const blocks = new Map<string, number>();
  cpu.hooks.set(MALLOC, (c) => {
    const size = (c.argument(0) + 1) & ~1;
    const caller = `${c.s[CODE_SEGMENT]}:${c.ip}:${size}`;
    if (top + size > heap.end) {
      c.r[0] = blocks.get(caller) ?? 0;
      return;
    }
    c.r[0] = top;
    blocks.set(caller, top);
    top += size;
  });

  cpu.interrupt = (c, number) => {
    const call = c.r[0] >> 8;
    if (number !== DOS_INTERRUPT) {
      previous?.(c, number);
      return;
    }
    const fail = (code: number) => {
      c.r[0] = code;
      c.flags |= CARRY;
    };
    const succeed = () => {
      c.flags &= ~CARRY;
    };
    switch (call) {
      case 0x3d: {
        const name = text(c.r[2], (byte) => byte === 0, NAME_LIMIT)
          .toLowerCase()
          .replace(/^.*[\\/]/, '')
          .replace(/\.$/, '');
        let data: Uint8Array;
        try {
          data = files.read(name);
        } catch {
          fail(NOT_FOUND);
          return;
        }
        const handle = next++;
        handles.set(handle, { data, position: 0 });
        c.r[0] = handle;
        succeed();
        return;
      }
      case 0x3e:
        handles.delete(c.r[3]);
        succeed();
        return;
      case 0x3f: {
        const handle = handles.get(c.r[3]);
        if (!handle) {
          fail(BAD_HANDLE);
          return;
        }
        const count = Math.min(c.r[1], handle.data.length - handle.position);
        for (let i = 0; i < count; i++) c.write8(DS, c.r[2] + i, handle.data[handle.position + i]);
        handle.position += count;
        c.r[0] = count;
        succeed();
        return;
      }
      case 0x42: {
        const handle = handles.get(c.r[3]);
        if (!handle) {
          fail(BAD_HANDLE);
          return;
        }
        const offset = (c.r[1] << 16) | c.r[2] | 0;
        const origin = c.r[0] & 0xff;
        handle.position = Math.max(
          0,
          origin === SEEK_START ? offset : origin === SEEK_HERE ? handle.position + offset : handle.data.length + offset,
        );
        c.r[2] = handle.position >>> 16;
        c.r[0] = handle.position & 0xffff;
        succeed();
        return;
      }
      case 0x44:
        c.r[2] = 0;
        succeed();
        return;
      case 0x09:
        throw new Error(`The program stopped: ${text(c.r[2], (byte) => byte === PRINT_END, PRINT_LIMIT)}`);
      default:
        previous?.(c, number);
    }
  };
}
