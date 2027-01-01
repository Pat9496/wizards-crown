import { promptKind } from './gamepad.ts';

export type HintSituation =
  | { kind: 'idle' }
  | { kind: 'walk' }
  | { kind: 'tactical' }
  | { kind: 'over' }
  | { kind: 'dungeon'; prompt: string };

const DUNGEON = 'Arrow keys move. < and > turn. Letter keys give the commands. Enter and Escape are passed on.';
const TACTICAL = 'Arrow keys, letter keys, Enter and Escape go to the battle.';
const WALK = 'Arrow keys step. S searches the square. C shows the party.';
const OVER = 'Choose Continue or Title.';

export function keyHint(situation: HintSituation): string {
  switch (situation.kind) {
    case 'idle':
      return '';
    case 'walk':
      return WALK;
    case 'tactical':
      return TACTICAL;
    case 'over':
      return OVER;
    case 'dungeon':
      switch (promptKind(situation.prompt)) {
        case 'yesno':
          return 'Y answers yes. N answers no.';
        case 'options':
          return 'Press the key shown in the prompt. Escape goes back.';
        case 'text':
          return 'Type the answer and press Enter.';
        default:
          return DUNGEON;
      }
  }
}
