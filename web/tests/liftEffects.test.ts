import { describe, expect, it } from 'vitest';
import { findImages } from '../src/data/files.ts';
import { functionClobbers } from '../src/game/dungeon/routines/extract.ts';

const PROLOGUE_ONLY_RESTORES_BX = 0x6ef;
const SAVES_NOTHING = 0x713;
const SCRATCH = 0x8b0;

describe.skipIf(!findImages().dos)('the registers a callee changes, read from the program', () => {
  const exe = findImages().dos?.read('wc.exe');
  const header = exe ? ((exe[8] | (exe[9] << 8)) * 16) | 0 : 0;
  const image = exe?.subarray(header);

  it('keeps a register that the callee saves first and restores before every return', () => {
    const clobbers = functionClobbers(image!, PROLOGUE_ONLY_RESTORES_BX);
    expect(clobbers).toBeDefined();
    expect(clobbers).not.toContain('bx');
    expect(clobbers).toEqual(expect.arrayContaining(['ax', 'cx', 'dx']));
  });

  it('reports a register that the callee changes without saving it', () => {
    expect(functionClobbers(image!, SAVES_NOTHING)).toContain('ax');
  });

  const patched = (code: number[]): Uint8Array => {
    const copy = image!.slice();
    copy.set(code, SCRATCH);
    return copy;
  };

  it('keeps both registers when they are restored in the reverse of the order they were saved', () => {
    const clobbers = functionClobbers(patched([0x53, 0x51, 0xbb, 0x01, 0x00, 0x59, 0x5b, 0xc3]), SCRATCH);
    expect(clobbers).toEqual([]);
  });

  it('reports the register that the callee changes when they are restored in the order they were saved', () => {
    const clobbers = functionClobbers(patched([0x53, 0x51, 0xbb, 0x01, 0x00, 0x5b, 0x59, 0xc3]), SCRATCH);
    expect(clobbers).toContain('bx');
  });
});
