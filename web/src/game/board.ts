export interface Square {
  x: number;
  y: number;
}

export const DIRECTIONS = 8;
export const TURN_COST = [0, 1, 2, 3, 4, 3, 2, 1];
export const STEPS: readonly Square[] = [
  { x: 0, y: -1 },
  { x: 1, y: -1 },
  { x: 1, y: 0 },
  { x: 1, y: 1 },
  { x: 0, y: 1 },
  { x: -1, y: 1 },
  { x: -1, y: 0 },
  { x: -1, y: -1 },
];

export function directionTo(from: Square, to: Square): number {
  const east = from.x < to.x;
  const sameColumn = from.x === to.x;
  const south = from.y < to.y;
  const sameRow = from.y === to.y;
  const code = (east ? 1 : 0) | (sameColumn ? 2 : 0) | (south ? 4 : 0) | (sameRow ? 8 : 0);
  const found = [2, 1, 9, 5, 6, 4, 8, 0].indexOf(code);
  return found < 0 ? DIRECTIONS : found;
}

export function turnAmount(facing: number, direction: number): number {
  return (facing + DIRECTIONS - direction) % DIRECTIONS;
}

export function turnCost(facing: number, direction: number): number {
  return TURN_COST[turnAmount(facing, direction)];
}

export const BLOCKING_TILES: ReadonlySet<number> = new Set([1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61, 62]);

export function canEnter(tile: number, occupied: boolean): boolean {
  return !occupied && !BLOCKING_TILES.has(tile & 0x3f);
}

export const BOARD_WIDTH = 20;
export const BOARD_HEIGHT = 10;

export interface Piece extends Square {
  facing: number;
}

export type Action =
  | { kind: 'attack'; target: number }
  | { kind: 'move'; to: Square; facing: number }
  | { kind: 'turn'; facing: number }
  | { kind: 'wait' };

export function neighbour(from: Square, direction: number): Square | undefined {
  const step = STEPS[direction];
  if (!step) return undefined;
  const x = from.x + step.x;
  const y = from.y + step.y;
  return x < 0 || y < 0 || x >= BOARD_WIDTH || y >= BOARD_HEIGHT ? undefined : { x, y };
}

export function chooseTarget(me: Piece, targets: readonly Square[]): number {
  let best = -1;
  let bestCost = Infinity;
  targets.forEach((target, k) => {
    const cost = turnCost(me.facing, directionTo(me, target));
    if (cost < bestCost) {
      best = k;
      bestCost = cost;
    }
  });
  return best;
}

export function decide(me: Piece, targets: readonly Square[], free: (square: Square) => boolean): Action {
  const k = chooseTarget(me, targets);
  if (k < 0) return { kind: 'wait' };
  const target = targets[k];
  const direction = directionTo(me, target);
  if (direction === DIRECTIONS) return { kind: 'wait' };
  if (me.facing !== direction) return { kind: 'turn', facing: direction };
  const ahead = neighbour(me, direction);
  if (ahead && ahead.x === target.x && ahead.y === target.y) return { kind: 'attack', target: k };
  if (ahead && free(ahead)) return { kind: 'move', to: ahead, facing: direction };
  for (const turn of [1, DIRECTIONS - 1]) {
    const side = (direction + turn) % DIRECTIONS;
    const square = neighbour(me, side);
    if (square && free(square)) return { kind: 'move', to: square, facing: side };
  }
  return { kind: 'wait' };
}
