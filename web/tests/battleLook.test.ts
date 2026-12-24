import { describe, expect, it } from 'vitest';
import { BOARD_COLUMNS, renderBattle, tileIndex, type LookSets } from '../src/ui/battleLook.ts';
import { TILE_SIZE, type TileSet } from '../src/data/shapes.ts';
import { SCREEN_WIDTH, SCREEN_HEIGHT } from '../src/game/tacticalBattle.ts';

const filled = (value: number) => new Uint8Array(TILE_SIZE * TILE_SIZE).fill(value);
const set = (values: number[], palette: [number, number, number][]): TileSet => ({ palette, tiles: values.map(filled) });

const original: LookSets = {
  bat: set(
    [1, 2],
    [
      [0, 0, 0],
      [1, 1, 1],
      [2, 2, 2],
      [3, 3, 3],
    ],
  ),
  char: set(
    [3],
    [
      [0, 0, 0],
      [1, 1, 1],
      [2, 2, 2],
      [3, 3, 3],
    ],
  ),
  alt: set([], [[0, 0, 0]]),
};
const richer: LookSets = {
  bat: set(
    [5, 6],
    Array.from({ length: 8 }, (_, n) => [n * 30, 0, 0] as [number, number, number]),
  ),
  char: set(
    [7],
    Array.from({ length: 8 }, (_, n) => [0, n * 30, 0] as [number, number, number]),
  ),
  alt: set([], [[0, 0, 0]]),
};

describe('renderBattle', () => {
  const pixels = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
  for (let y = 0; y < TILE_SIZE; y++) for (let x = 0; x < TILE_SIZE; x++) pixels[y * SCREEN_WIDTH + x] = 1;
  for (let y = 0; y < TILE_SIZE; y++) for (let x = 0; x < TILE_SIZE; x++) pixels[y * SCREEN_WIDTH + TILE_SIZE + x] = 3;
  it('knows each original tile by its pixels, from whichever set holds it', () => {
    expect(tileIndex(original).get(String.fromCharCode(...filled(3)))).toEqual({ kind: 'char', index: 0 });
  });
  it('redraws known tiles with the chosen look and leaves the rest in the original colours', () => {
    const rgba = renderBattle(pixels, original, { label: 'rich', sets: richer });
    expect([...rgba.subarray(0, 3)]).toEqual([150, 0, 0]);
    const unknown = (SCREEN_WIDTH * 5 + 2 * TILE_SIZE) * 4;
    expect([...rgba.subarray(unknown, unknown + 3)]).toEqual([0, 0, 0]);
  });
  it('recolours board cells that match no tile with the colours the look gives the same original colour', () => {
    const odd = new Uint8Array(SCREEN_WIDTH * SCREEN_HEIGHT);
    odd[2 * TILE_SIZE] = 2;
    odd[2 * TILE_SIZE + 1] = 1;
    const rgba = renderBattle(odd, original, { label: 'rich', sets: richer });
    expect([...rgba.subarray(2 * TILE_SIZE * 4, 2 * TILE_SIZE * 4 + 3)]).toEqual([180, 0, 0]);
    expect([...rgba.subarray((2 * TILE_SIZE + 1) * 4, (2 * TILE_SIZE + 1) * 4 + 3)]).toEqual([150, 0, 0]);
  });
  it('shows the plain picture when the look has no tiles', () => {
    const rgba = renderBattle(pixels, original, { label: 'DOS', sets: undefined });
    expect([...rgba.subarray(0, 3)]).toEqual([85, 255, 255]);
    expect(BOARD_COLUMNS).toBe(20);
  });
});
