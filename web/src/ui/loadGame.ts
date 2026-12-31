import { load, type Session } from '../game/session.ts';
import type { Version } from '../data/images.ts';
import { applyLoadedRules, type RulesState } from './rulesState.ts';
import type { PlayState } from './playState.ts';

export type ReadResult = { session: Session } | { message: string };

export function readSave(fromFile: string | undefined, stored: string | null, size: number | undefined): ReadResult {
  const text = fromFile ?? stored;
  if (!text || !size) return { message: 'There is no saved game.' };
  try {
    return { session: load(text, size) };
  } catch (error) {
    return {
      message: fromFile
        ? `That file is not a saved game, so your saved game was kept (${error instanceof Error ? error.message : 'it could not be read'}).`
        : error instanceof Error
          ? error.message
          : 'The saved game could not be read.',
    };
  }
}

export function insideMessage(resumed: boolean, dungeon: number): string {
  return resumed
    ? `Game loaded. The party is back in dungeon ${String.fromCharCode(65 + dungeon)}.`
    : 'Game loaded, but the dungeon cannot be entered with the files at hand, so the party stands outside.';
}

interface Checkable {
  checked: boolean;
}

interface Valued {
  value: string;
}

export interface LoadGameDeps {
  play: PlayState;
  rules: RulesState;
  versions: readonly Version[];
  available: readonly Version[];
  dos: boolean;
  recordSize: number | undefined;
  takeImport: () => string | undefined;
  stored: () => string | null;
  store: (text: string) => void;
  rulesSelect: Valued;
  battleRulesSelect: () => Valued;
  robbedBox: Checkable;
  inlineBox: Checkable;
  routinesBox: Checkable;
  quickBox: Checkable;
  boardBox: Checkable;
  walkBox: Checkable;
  attachBoard: () => void;
  buildItemTable: () => RulesState['itemTable'];
  drawRules: () => void;
  placeOutside: (session: Session) => void;
  showParty: () => void;
  apply: () => void;
  resumeInside: (dungeon: number) => boolean;
  info: { textContent: string | null };
}

export function createLoader(deps: LoadGameDeps): () => void {
  const { play, rules, info } = deps;
  return () => {
    const fromFile = deps.takeImport();
    const result = readSave(fromFile, deps.stored(), deps.recordSize);
    if ('message' in result) {
      info.textContent = result.message;
      return;
    }
    play.session = result.session;
    if (fromFile) deps.store(fromFile);
    applyLoadedRules(rules, play.session.rules, deps.versions, deps.available);
    deps.rulesSelect.value = rules.creatures;
    deps.robbedBox.checked = play.session.rules.robbed;
    deps.inlineBox.checked = rules.inline && deps.dos;
    deps.routinesBox.checked = rules.routines && deps.dos;
    if (rules.live) rules.live.enabled = deps.routinesBox.checked;
    deps.quickBox.checked = rules.quick && deps.dos;
    if (rules.fights) rules.fights.enabled = deps.quickBox.checked;
    deps.boardBox.checked = rules.board && deps.dos;
    if (rules.boardFights) rules.boardFights.enabled = deps.boardBox.checked;
    else deps.attachBoard();
    deps.battleRulesSelect().value = rules.battle;
    rules.itemTable = deps.buildItemTable();
    deps.drawRules();
    deps.walkBox.checked = true;
    deps.placeOutside(play.session);
    deps.showParty();
    info.textContent = 'Game loaded.';
    deps.apply();
    if (play.session.inside !== undefined) {
      const dungeon = play.session.inside;
      info.textContent = insideMessage(deps.resumeInside(dungeon), dungeon);
    }
  };
}
