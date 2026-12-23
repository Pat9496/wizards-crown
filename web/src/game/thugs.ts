import { LORD_DONE, LORD_FLAG } from './mayor.ts';

export const THUGS_EVENT = 22;
export const THUGS_GROUP = 0x2f;
export const HELPED = 1;

export type ThugsChoice = 'help' | 'ignore';

export type ThugsResult = { kind: 'none' } | { kind: 'fight'; group: number; lines: string[] } | { kind: 'ignored' };

export function thugs(choice: ThugsChoice, story: Uint8Array): ThugsResult {
  if (story[LORD_FLAG] !== 0) return { kind: 'none' };
  if (choice === 'ignore') {
    story[LORD_FLAG] = LORD_DONE;
    return { kind: 'ignored' };
  }
  story[LORD_FLAG] = HELPED;
  return {
    kind: 'fight',
    group: THUGS_GROUP,
    lines: [
      'The thugs see the party and prepare to fight letting the girl escape.',
      'As she gets away she yells "I live in Mansion out of Town to the northeast."',
    ],
  };
}
