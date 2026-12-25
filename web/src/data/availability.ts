import type { GameData } from '../game/model.ts';
import type { GameImages } from './images.ts';

export function unavailableLoops(data: GameData, images: GameImages): string[] {
  const notes = [...data.missing];
  if (Object.keys(data.startParty).length === 0)
    notes.push(
      'Walk has no starting party: none of the files supplied or bundled holds one in a form that is read (DOS or Atari ST data is needed).',
    );
  if (!images.dos)
    notes.push(
      'Dungeon Explore, the original tactical battles and the road events need the DOS files, which neither your copy nor the bundled data holds.',
    );
  if (Object.keys(data.encounterZones).length === 0 || Object.keys(data.encounterRules).length === 0)
    notes.push('Encounters are unavailable: no version holds readable encounter tables.');
  if (Object.keys(data.skills).length === 0)
    notes.push('Skill costs, training and camp skills are unavailable: the skill table needs the DOS files.');
  return notes;
}
