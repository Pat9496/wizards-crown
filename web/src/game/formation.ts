import { canEnter } from './board.ts';

export interface Spot {
  x: number;
  y: number;
}

const NEIGHBOURS: readonly Spot[] = [
  { x: 0, y: -1 },
  { x: 1, y: 0 },
  { x: 0, y: 1 },
  { x: -1, y: 0 },
];

export function nearSquares(map: Uint8Array, width: number, origin: Spot, count: number, taken: ReadonlySet<number> = new Set()): Spot[] {
  const height = map.length / width;
  const seen = new Set<number>([origin.y * width + origin.x]);
  const queue: Spot[] = [origin];
  const found: Spot[] = [];
  while (queue.length > 0 && found.length < count) {
    const at = queue.shift()!;
    const key = at.y * width + at.x;
    if (canEnter(map[key] & 0x3f, false) && !taken.has(key)) found.push(at);
    for (const step of NEIGHBOURS) {
      const next = { x: at.x + step.x, y: at.y + step.y };
      if (next.x < 0 || next.y < 0 || next.x >= width || next.y >= height) continue;
      const nextKey = next.y * width + next.x;
      if (seen.has(nextKey) || !canEnter(map[nextKey] & 0x3f, false)) continue;
      seen.add(nextKey);
      queue.push(next);
    }
  }
  return found;
}
