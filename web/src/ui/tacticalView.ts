import type { GameImages } from '../data/images.ts';
import { canEnter } from '../game/board.ts';
import type { FileSource } from '../game/dosEnvironment.ts';
import { characterIndexes } from '../game/session.ts';
import { GRID_SIZE, type GameData } from '../game/model.ts';
import { nearSquares } from '../game/formation.ts';
import { SCREEN_HEIGHT, SCREEN_WIDTH, TacticalBattle } from '../game/tacticalBattle.ts';
import { renderBattle, type BattleLooks } from './battleLook.ts';
import { withPosition } from './dungeonExplore.ts';
import type { PlayState } from './playState.ts';

const FIELD_COLUMNS = 10;
const FIELD_ROWS = 6;

export interface TacticalDeps {
  play: PlayState;
  images: GameImages;
  data: GameData;
  battle: BattleLooks;
  battleLookSelect: HTMLSelectElement;
  tacticalCanvas: HTMLCanvasElement;
  tacticalContext: CanvasRenderingContext2D;
  robbedBox: HTMLInputElement;
  delveBox: HTMLInputElement;
  delveLog: HTMLElement;
  info: HTMLElement;
  random: (most: number) => number;
  tacticalFiles: (exe: FileSource) => FileSource;
  showParty: () => void;
  apply: () => void;
  autosave: (triggers: { left: boolean; fought: boolean; saved: boolean }) => void;
  painted?: () => void;
  framed?: (battle: TacticalBattle) => boolean;
}

export interface TacticalView {
  draw: () => void;
  end: () => void;
  start: () => void;
}

export function createTacticalView(deps: TacticalDeps): TacticalView {
  const {
    play,
    images,
    data,
    battle,
    battleLookSelect,
    tacticalCanvas,
    tacticalContext,
    robbedBox,
    delveBox,
    delveLog,
    info,
    random,
    tacticalFiles,
    showParty,
    apply,
    autosave,
    painted,
    framed,
  } = deps;
  const drawTactical = () => {
    if (!play.tactical) return;
    if (framed?.(play.tactical)) {
      tacticalCanvas.hidden = true;
      painted?.();
      return;
    }
    tacticalCanvas.hidden = false;
    const image = tacticalContext.createImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
    const look = battle.looks[Number(battleLookSelect.value)];
    image.data.set(battle.original && look ? renderBattle(play.tactical.pixels(), battle.original, look) : play.tactical.screen());
    tacticalContext.putImageData(image, 0, 0);
    painted?.();
  };
  const endTactical = () => {
    if (!play.tactical || !play.session) return;
    const battle = play.tactical;
    const robbed = battle.robbed;
    const result = battle.result();
    play.session.records = play.session.records.map((_, k) => result.records[k] ?? play.session!.records[k]);
    play.session.story = battle.machine.story();
    play.session.counters = battle.machine.counters();
    if (play.delve?.loop) {
      const machine = play.delve.machine;
      play.session.records = play.session.records.map((record, k) => withPosition(record, machine.record(k)));
      machine.loadStory(play.session.story);
      machine.loadCounters(play.session.counters);
    }
    play.session.records.forEach((record, k) => play.delve?.machine.writeRecord(k, record));
    play.tactical = undefined;
    tacticalCanvas.hidden = true;
    showParty();
    if (robbed && play.delve) {
      play.delve.log.push('The characters are robbed and leave the dungeon.');
      delveLog.textContent = play.delve.log.join('\n');
      play.delve = undefined;
      delveBox.checked = false;
      apply();
      info.textContent = 'The characters are robbed and leave the dungeon.';
      return;
    }
    info.textContent = 'The battle is over.';
    autosave({ left: false, fought: true, saved: false });
  };
  const startTactical = () => {
    const pending = play.pendingBattle;
    play.pendingBattle = undefined;
    const exe = images.dos;
    const start = data.startParty.dos;
    const extras = data.dungeons[play.index].extras.dos;
    if (!pending || !play.delve || !play.session || !exe || !start || !extras) return;
    const letter = String.fromCharCode(97 + play.index);
    const taken = new Set<number>();
    const party = characterIndexes(play.session.records);
    const spots = nearSquares(play.delve.raw, GRID_SIZE, { x: play.delve.x, y: play.delve.y }, party.length);
    spots.forEach((spot) => taken.add(spot.y * GRID_SIZE + spot.x));
    const records = play.session.records.map((record) => record.slice());
    party.forEach((character, k) => {
      const spot = spots[k] ?? { x: play.delve!.x, y: play.delve!.y };
      records[character][79] = spot.x;
      records[character][80] = spot.y;
      records[character][81] = 2;
    });
    const lit = play.delve.raw.slice();
    for (let y = Math.max(0, play.delve.y - FIELD_ROWS); y <= Math.min(GRID_SIZE - 1, play.delve.y + FIELD_ROWS); y++)
      for (let x = Math.max(0, play.delve.x - FIELD_COLUMNS); x <= Math.min(GRID_SIZE - 1, play.delve.x + FIELD_COLUMNS); x++)
        lit[y * GRID_SIZE + x] &= 0xbf;
    const total = pending.sizes.reduce((sum, size) => sum + size, 0);
    const placed = pending.positions.x.slice(0, total).every((x, k) => {
      const y = pending.positions.y[k];
      return x < GRID_SIZE && y < GRID_SIZE && canEnter(play.delve!.raw[y * GRID_SIZE + x] & 0x3f, false) && !taken.has(y * GRID_SIZE + x);
    });
    const around = placed
      ? pending.positions
      : (() => {
          const free = nearSquares(play.delve.raw, GRID_SIZE, { x: play.delve.x, y: play.delve.y }, total + party.length + 6, taken).slice(
            -total,
          );
          return { x: free.map((spot) => spot.x), y: free.map((spot) => spot.y) };
        })();
    const battle = new TacticalBattle({
      exe: exe.read('wc.exe'),
      letter: play.index,
      map: lit,
      extras: exe.read(`hardata${letter}.src`),
      settings: play.delve.settings,
      records,
      header: start.header,
      random,
      files: tacticalFiles(exe),
      group: { monsters: pending.monsters, sizes: pending.sizes },
      positions: around,
      terrain: exe.read('batterr.dst'),
      column: play.delve.x,
      row: play.delve.y,
      defeat: robbedBox.checked ? 1 : 0,
    });
    battle.machine.loadStory(play.session.story);
    battle.machine.loadCounters(play.session.counters);
    play.tactical = battle;
    tacticalCanvas.hidden = false;
    try {
      battle.start();
      drawTactical();
    } catch (error) {
      play.tactical = undefined;
      tacticalCanvas.hidden = true;
      info.textContent = error instanceof Error ? error.message : 'The battle could not start.';
    }
  };
  return { draw: drawTactical, end: endTactical, start: startTactical };
}
