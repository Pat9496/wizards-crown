export const DUNGEON_EVENTS: Readonly<Record<number, number>> = { 16: 0, 21: 1, 25: 3, 26: 6 };

export function dungeonForEvent(event: number): number | undefined {
  return DUNGEON_EVENTS[event];
}
