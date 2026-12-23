export const CARAVAN_EVENT = 19;
export const CARAVAN_FIGHT = 5;
export const CARAVAN_ATTACKS = 6;
export const BRIGAND_GROUP = 0x30;
export const GUARD_GROUP = 0x2d;
export const BRIGAND_FLAG = 0xff;

export type CaravanChoice = 'attack' | 'talk' | 'leave';

export type CaravanResult = { kind: 'nothing'; lines: string[] } | { kind: 'fight'; group: number; brigands: boolean; lines: string[] };

export function caravan(choice: CaravanChoice, story: Uint8Array, random: (most: number) => number): CaravanResult {
  if (choice === 'talk') {
    return { kind: 'nothing', lines: ['A guild merchant warns you of brigands that patrol this road.'] };
  }
  if (choice === 'leave') return { kind: 'nothing', lines: [] };
  const attacks = story[CARAVAN_ATTACKS];
  if (random(7) < attacks) {
    story[CARAVAN_FIGHT] = BRIGAND_FLAG;
    return { kind: 'fight', group: BRIGAND_GROUP, brigands: true, lines: ['Suddenly the party realizes these are not merchants ...'] };
  }
  story[CARAVAN_ATTACKS] = (attacks + 1) & 0xff;
  story[CARAVAN_FIGHT] = attacks === 0 ? 1 : 0;
  return { kind: 'fight', group: GUARD_GROUP, brigands: false, lines: [] };
}
