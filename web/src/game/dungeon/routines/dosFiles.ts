import { ScriptError, type Environment } from './screens.ts';

const WORD = 0xffff;
const BYTE = 0xff;
const FIRST_HANDLE = 5;
const NAME_LIMIT = 80;
const DOS_ERROR = 0x59;
const DOS_FLAGS = 0x6d0b;
const DOS_FLAG_PENDING = 0x02;
const SEEK_START = 0;
const SEEK_HERE = 1;
const NOT_FOUND = 2;
const DOS_VERSION = 0x0a;
const EXTENDED_ERRORS = 3;
const ERROR_TABLE = 0x6d0c;
const LAST_ERROR = 0x6be2;

export interface DosFileSource {
  read(name: string): Uint8Array;
}

interface Handle {
  data: Uint8Array;
  position: number;
}

export class DosFiles {
  private readonly handles = new Map<number, Handle>();
  private next: number;
  secondary = 0;

  constructor(
    private readonly source: DosFileSource,
    first = FIRST_HANDLE,
  ) {
    this.next = first;
  }

  reserve(): void {
    this.next++;
  }

  open(env: Environment, name: number): number {
    let text = '';
    for (let k = 0; k < NAME_LIMIT; k++) {
      const byte = env.read((name + k) & WORD, 1);
      if (byte === 0) break;
      text += String.fromCharCode(byte);
    }
    const cleaned = text
      .toLowerCase()
      .replace(/^.*[\\/]/, '')
      .replace(/\.$/, '');
    let data: Uint8Array;
    try {
      data = this.source.read(cleaned);
    } catch {
      return this.refuse(env);
    }
    const handle = this.next++;
    this.handles.set(handle, { data, position: 0 });
    this.succeed(env);
    return handle;
  }

  close(env: Environment, handle: number): number {
    this.handles.delete(handle & WORD);
    this.succeed(env);
    this.secondary = 0;
    return 0;
  }

  discard(env: Environment): number {
    this.succeed(env);
    this.secondary = 0;
    return 0;
  }

  read(env: Environment, handle: number, buffer: number, count: number): number {
    const file = this.handles.get(handle & WORD);
    if (!file) throw new ScriptError('The program reads a file that is not open');
    const length = Math.min(count & WORD, file.data.length - file.position);
    for (let k = 0; k < length; k++) env.write((buffer + k) & WORD, 1, file.data[file.position + k]);
    file.position += length;
    this.succeed(env);
    return length & WORD;
  }

  seek(env: Environment, handle: number, low: number, high: number, origin: number): number {
    env.write(DOS_ERROR, 2, 0);
    const file = this.handles.get(handle & WORD);
    if (!file) throw new ScriptError('The program seeks in a file that is not open');
    const offset = ((high & WORD) << 16) | (low & WORD) | 0;
    const mode = origin & BYTE;
    file.position = Math.max(0, mode === SEEK_START ? offset : mode === SEEK_HERE ? file.position + offset : file.data.length + offset);
    this.secondary = file.position & WORD;
    return (file.position >>> 16) & WORD;
  }

  deviceInfo(env: Environment, target: number): number {
    env.write(target & WORD, 2, 0);
    this.succeed(env);
    this.secondary = 0;
    return 0;
  }

  private refuse(env: Environment): number {
    if ((env.read(DOS_FLAGS, 1) & DOS_FLAG_PENDING) !== 0) throw new ScriptError('The program reports a pending DOS error');
    if (env.read(DOS_VERSION, 1) >= EXTENDED_ERRORS) throw new ScriptError('The program asks DOS for the extended error');
    env.write(DOS_ERROR, 2, NOT_FOUND);
    const mapped = env.read(ERROR_TABLE + NOT_FOUND, 1);
    env.write(LAST_ERROR, 2, mapped === 0 ? WORD : mapped);
    this.secondary = WORD;
    return WORD;
  }

  private succeed(env: Environment): void {
    if ((env.read(DOS_FLAGS, 1) & DOS_FLAG_PENDING) !== 0) throw new ScriptError('The program reports a pending DOS error');
    env.write(DOS_ERROR, 2, 0);
  }
}

export function requireDos(env: Environment): DosFiles {
  if (!env.dos) throw new ScriptError('No files are available to the program');
  return env.dos;
}

export function notProvided(): number {
  throw new ScriptError('This DOS file call is not provided');
}
