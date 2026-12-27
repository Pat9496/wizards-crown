import { describe, expect, it } from 'vitest';
import { dataSegment } from '../src/game/dosMachine.ts';
import { dungeonTexts, installDungeonTexts, readText, TEXT_LAYOUT } from '../src/game/dungeon/texts.ts';

const HEADER_PARAGRAPHS = 2;
const DATA_START = 0x2225 * 16;
const SEGMENT_BYTES = 0x10000;

function program(marker: (offset: number) => string): Uint8Array {
  const exe = new Uint8Array(HEADER_PARAGRAPHS * 16 + DATA_START + SEGMENT_BYTES);
  exe.set([0x4d, 0x5a], 0);
  exe[8] = HEADER_PARAGRAPHS;
  const image = HEADER_PARAGRAPHS * 16 + DATA_START;
  const leaves: number[] = [];
  const collect = (layout: unknown): void => {
    if (typeof layout === 'number') leaves.push(layout);
    else if (Array.isArray(layout)) layout.forEach(collect);
    else Object.values(layout as object).forEach(collect);
  };
  collect(TEXT_LAYOUT);
  for (const offset of leaves)
    exe.set(
      Array.from(marker(offset), (c) => c.charCodeAt(0)),
      image + offset,
    );
  return exe;
}

function leavesOf(texts: unknown): string[] {
  if (typeof texts === 'string') return [texts];
  if (Array.isArray(texts)) return texts.flatMap(leavesOf);
  return Object.values(texts as object).flatMap(leavesOf);
}

function count(layout: unknown): number {
  if (typeof layout === 'number') return 1;
  if (Array.isArray(layout)) return layout.reduce<number>((total, item) => total + count(item), 0);
  return Object.values(layout as object).reduce<number>((total, item) => total + count(item), 0);
}

describe('the dungeon text table', () => {
  it('reads a text up to the first byte that is zero without its high bit, without control codes 0 to 2, trimmed', () => {
    const image = Uint8Array.from([0x20, 0xc1, 0x02, 0x42, 0x01, 0x43, 0x20, 0x00, 0x44, 0x20, 0x80, 0x45]);
    expect(readText(image, 0)).toBe('ABC');
    expect(readText(image, 8)).toBe('D');
    expect(readText(image, 11)).toBe('E');
  });

  it('stops at the end of the image and after 500 bytes', () => {
    expect(readText(Uint8Array.from([0x41, 0x42]), 1)).toBe('B');
    expect(readText(new Uint8Array(600).fill(0x41), 0)).toHaveLength(500);
  });

  it('cuts the data segment out of the program image after the header', () => {
    const exe = program(() => 'x');
    expect(dataSegment(exe)).toHaveLength(SEGMENT_BYTES);
    expect(() => dataSegment(Uint8Array.of(1, 2, 3))).toThrow('MZ');
  });

  it('fills every slot of the layout from the program and again when another program is installed', () => {
    const letter = (offset: number): string => String.fromCharCode(0x41 + (offset % 26));
    const lower = (offset: number): string => String.fromCharCode(0x61 + (offset % 26));
    const matches = (layout: unknown, texts: unknown, mark: (offset: number) => string): boolean => {
      if (typeof layout === 'number') return texts === mark(layout);
      if (Array.isArray(layout)) return layout.every((item, k) => matches(item, (texts as unknown[])[k], mark));
      return Object.entries(layout as object).every(([key, item]) => matches(item, (texts as Record<string, unknown>)[key], mark));
    };
    installDungeonTexts(program(letter));
    const camp = dungeonTexts.camp;
    expect(matches(TEXT_LAYOUT, dungeonTexts, letter)).toBe(true);
    expect(leavesOf(dungeonTexts)).toHaveLength(count(TEXT_LAYOUT));
    installDungeonTexts(program(lower));
    expect(dungeonTexts.camp).toBe(camp);
    expect(matches(TEXT_LAYOUT, dungeonTexts, lower)).toBe(true);
    expect(dungeonTexts.help).toHaveLength(TEXT_LAYOUT.help.length);
  });
});
