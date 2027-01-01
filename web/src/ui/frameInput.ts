import {
  COLUMN_RIGHT,
  COLUMN_X,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  ICON_HEIGHT,
  ICON_PITCH_X,
  ICON_PITCH_Y,
  ICON_WIDTH,
  ICON_X,
  ICON_Y,
  dungeonSlotTop,
  fightSlotTop,
  FIGHT_HELP_KEY,
  FIGHT_HELP_TOP,
  FIGHT_SLOT_HEIGHT,
  type FightSlot,
  slotTop,
  type CommandSlot,
} from './outdoorFrame.ts';

export interface ScreenRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface FramePoint {
  x: number;
  y: number;
}

export type FrameHit = { kind: 'command'; key: string } | { kind: 'direction'; dx: number; dy: number };

const SLOT_HEIGHT = 12;

const ROSETTE: readonly (readonly [number, number] | undefined)[] = [
  [-1, -1],
  [0, -1],
  [1, -1],
  [-1, 0],
  undefined,
  [1, 0],
  [-1, 1],
  [0, 1],
  [1, 1],
];

export function frameCoordinates(clientX: number, clientY: number, rect: ScreenRect): FramePoint | undefined {
  if (!(rect.width > 0) || !(rect.height > 0)) return undefined;
  const x = Math.floor(((clientX - rect.left) * FRAME_WIDTH) / rect.width);
  const y = Math.floor(((clientY - rect.top) * FRAME_HEIGHT) / rect.height);
  if (!Number.isFinite(x) || !Number.isFinite(y) || x < 0 || y < 0 || x >= FRAME_WIDTH || y >= FRAME_HEIGHT) return undefined;
  return { x, y };
}

export function hitTest(point: FramePoint, commands: readonly CommandSlot[]): FrameHit | undefined {
  if (point.x >= COLUMN_X && point.x <= COLUMN_RIGHT) {
    const index = commands.findIndex((_, n) => point.y >= slotTop(n) && point.y < slotTop(n) + SLOT_HEIGHT);
    if (index >= 0) return { kind: 'command', key: commands[index].key };
  }
  return iconHit(point);
}

export function dungeonHitTest(point: FramePoint, commands: readonly CommandSlot[]): FrameHit | undefined {
  if (point.x >= COLUMN_X && point.x <= COLUMN_RIGHT) {
    const index = commands.findIndex((_, n) => point.y >= dungeonSlotTop(n) && point.y < dungeonSlotTop(n) + SLOT_HEIGHT);
    if (index >= 0) return { kind: 'command', key: commands[index].key };
  }
  return iconHit(point);
}

export function fightHitTest(point: FramePoint, commands: readonly FightSlot[]): FrameHit | undefined {
  if (point.x >= COLUMN_X && point.x <= COLUMN_RIGHT) {
    const index = commands.findIndex((_, n) => point.y >= fightSlotTop(n) && point.y < fightSlotTop(n) + FIGHT_SLOT_HEIGHT);
    if (index >= 0) return { kind: 'command', key: commands[index].key };
    if (point.y >= FIGHT_HELP_TOP && point.y < FIGHT_HELP_TOP + FIGHT_SLOT_HEIGHT) return { kind: 'command', key: FIGHT_HELP_KEY };
  }
  return iconHit(point);
}

function iconHit(point: FramePoint): FrameHit | undefined {
  const column = Math.floor((point.x - ICON_X) / ICON_PITCH_X);
  const row = Math.floor((point.y - ICON_Y) / ICON_PITCH_Y);
  if (column < 0 || column > 2 || row < 0 || row > 2) return undefined;
  if (point.x - ICON_X - column * ICON_PITCH_X >= ICON_WIDTH || point.y - ICON_Y - row * ICON_PITCH_Y >= ICON_HEIGHT) return undefined;
  const way = ROSETTE[row * 3 + column];
  return way ? { kind: 'direction', dx: way[0], dy: way[1] } : undefined;
}
