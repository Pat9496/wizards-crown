import type { GameImages } from '../data/images.ts';
import type { DungeonEntry, GameData } from '../game/model.ts';
import { GRID_SIZE } from '../game/model.ts';
import { withChosenMonsters } from '../game/monsterFiles.ts';
import { fightGroup } from '../game/fightGroup.ts';
import { applyFighters, characterIndexes, newSession } from '../game/session.ts';
import { keepChange, withChanges } from '../game/dungeonChanges.ts';
import { DungeonLoop, type LoopSnapshot } from '../game/dungeonLoop.ts';
import { DungeonMachine, type BattlePositions, type Event as MachineEvent } from '../game/dungeonMachine.ts';
import { LiveBoard } from '../game/dungeon/liveBoard.ts';
import { LiveFights } from '../game/dungeon/liveFights.ts';
import { Draws, LiveRoutines } from '../game/dungeon/routines/live.ts';
import { RoutineWatch, Shadow, frameOf } from './dungeonShadow.ts';
import { boardScripts, quickScripts, routineScripts } from './routineScripts.ts';
import {
  boardShown,
  facingName,
  followDungeon,
  foldLog,
  resumeEntry,
  robbedIn,
  savesDungeon,
  trackDungeon,
  withPosition,
} from './dungeonExplore.ts';
import type { PlayState } from './playState.ts';
import type { RulesState } from './rulesState.ts';
import type { WalkState } from './walkState.ts';

export interface ExploreBoxes {
  walk: HTMLInputElement;
  delve: HTMLInputElement;
  tactical: HTMLInputElement;
  inline: HTMLInputElement;
  routines: HTMLInputElement;
  quick: HTMLInputElement;
  board: HTMLInputElement;
  robbed: HTMLInputElement;
}

export interface ExploreDeps {
  data: GameData;
  images: GameImages;
  play: PlayState;
  walk: WalkState;
  rules: RulesState;
  boxes: ExploreBoxes;
  shadowBox: { checked: boolean };
  delveLog: HTMLElement;
  info: HTMLElement;
  fightLines: string[];
  itemEffects: () => unknown;
  partyNames: string[];
  monstersNow: () => Parameters<typeof fightGroup>[3];
  giveRewards: (records: Uint8Array[], defeated: Uint8Array[]) => string[];
  random: (most: number) => number;
  chosenMonsterStats: () => readonly Uint8Array[] | undefined;
  showShadow: () => void;
  showLive: () => void;
  showParty: () => void;
  apply: () => void;
  checkEnd: (events: readonly MachineEvent[]) => void;
  name: () => string;
  autosave: (triggers: { left: boolean; fought: boolean; saved: boolean }) => void;
  startBattle: () => void;
}

export interface Explore {
  startDelve: (keep: boolean, resume?: DungeonEntry) => void;
  enterDungeon: (dungeon: number, base: string) => string;
  returnOutside: () => boolean;
  runRoutine: (routine: number, type: number) => string;
  keepDungeon: (dungeon: number, machine: DungeonMachine) => void;
  afterLoop: (snapshot: LoopSnapshot) => void;
  pressLoop: (code: number) => void;
  resumeInside: (dungeon: number) => boolean;
}

export function createExplore(deps: ExploreDeps): Explore {
  const {
    data,
    images,
    play,
    walk,
    rules,
    boxes,
    shadowBox,
    delveLog,
    info,
    fightLines,
    itemEffects,
    partyNames,
    monstersNow,
    giveRewards,
    random,
    chosenMonsterStats,
    showShadow,
    showLive,
    showParty,
    apply,
    checkEnd,
    name,
    autosave,
    startBattle,
  } = deps;
  const startDelve = (keep: boolean, resume?: DungeonEntry): void => {
    const letter = String.fromCharCode(65 + play.index);
    const base = data.dungeonEntries.dos?.[letter]?.[0];
    const entry = resume ?? base;
    const extras = data.dungeons[play.index].extras.dos;
    const settings = data.dungeons[play.index].settings.dos;
    const dos = data.dungeons[play.index].variants.dos;
    const start = data.startParty.dos;
    const exe = images.dos;
    if (!boxes.delve.checked || !entry || !extras || !settings || !dos || !start || !exe) {
      play.delve = undefined;
      boxes.delve.checked = false;
      apply();
      return;
    }
    boxes.walk.checked = false;
    walk.walker = undefined;
    const kept = keep && play.session ? play.session : newSession(start);
    if (kept !== play.session) {
      kept.dungeons = play.session?.dungeons ?? {};
      play.session = kept;
    }
    walk.source = 'dos';
    const lower = letter.toLowerCase();
    const files = withChanges(exe, kept.dungeons);
    const raw = files.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE);
    const startSettings = files.read(`ddat${lower}.src`).slice(0, settings.length);
    const fightHere = (monsters: number[], sizes: number[], fighting: DungeonMachine, positions: BattlePositions) => {
      if (boxes.tactical.checked) {
        play.pendingBattle = { monsters, sizes, positions };
        fightLines.push('The battle is fought on the board.');
        return;
      }
      if (!itemEffects()) {
        fightLines.push('A fight breaks out, but the weapon and armour data is missing.');
        return;
      }
      const all = kept.records.map((_, k) => fighting.record(k));
      const live = characterIndexes(all);
      const fought = fightGroup(
        live.map((k) => all[k]),
        live.map((k) => partyNames[k] ?? `character ${k}`),
        { monsters, sizes },
        monstersNow(),
        rules.itemTable,
        random,
        true,
      );
      applyFighters(all, fought.party, kept.poison);
      const loot = giveRewards(all, fought.defeated);
      all.forEach((record, k) => fighting.writeRecord(k, record));
      fightLines.push(
        ...fought.lines,
        fought.outcome === 'won' ? 'The party wins.' : fought.outcome === 'lost' ? 'The party is lost.' : 'The fight goes on.',
        ...loot,
      );
    };
    let loop: DungeonLoop | undefined;
    const inlineNow = boxes.inline.checked;
    const draws = new Draws(random);
    try {
      loop = new DungeonLoop({
        exe: exe.read('wc.exe'),
        letter: play.index,
        map: raw,
        extras: exe.read(`hardata${lower}.src`),
        settings: startSettings.slice(),
        records: kept.records,
        header: start.header,
        random: (most) => {
          const value = draws.next(most);
          rules.shadow?.record(most, value);
          return value;
        },
        files: withChosenMonsters(files, chosenMonsterStats),
        entry,
        inline: inlineNow,
        robbery: boxes.robbed.checked,
        battle: fightHere,
      });
    } catch {
      loop = undefined;
    }
    const machine: DungeonMachine =
      loop?.machine ??
      new DungeonMachine({
        exe: exe.read('wc.exe'),
        letter: play.index,
        map: raw,
        extras: exe.read(`hardata${lower}.src`),
        settings: startSettings.slice(),
        records: kept.records,
        header: start.header,
        random,
        ask: () => {
          const asked = [...machine.events].reverse().find((event) => event.kind === 'message');
          return window.confirm(asked?.kind === 'message' ? dungeonText(asked.index) : 'Yes?');
        },
        battle: fightHere,
      });
    play.delve = {
      x: entry.columns[0],
      y: entry.rows[0],
      raw,
      settings: startSettings.slice(),
      machine,
      log: [],
      held: { dungeon: play.index, loading: false },
      board: false,
      robbed: false,
      ...(loop ? { loop } : {}),
    };
    delveLog.textContent = '';
    rules.shadow = undefined;
    rules.live = undefined;
    rules.fights = undefined;
    rules.boardFights = undefined;
    rules.attachBoard = undefined;
    showShadow();
    showLive();
    showParty();
    apply();
    if (loop) {
      info.textContent = 'Exploring: the arrow keys move, < and > turn, ? shows the commands.';
      fightLines.length = 0;
      try {
        loop.start();
        const watched = loop;
        const party = kept.records.length;
        const scripts = routineScripts(exe, start);
        if (scripts) {
          rules.live = new LiveRoutines({
            loop: watched,
            script: scripts.script,
            dungeon: play.index,
            draws,
            record: (most, value) => rules.shadow?.record(most, value),
          });
          rules.live.enabled = boxes.routines.checked;
        }
        const quick = quickScripts(exe, start);
        if (quick) {
          rules.fights = new LiveFights({
            loop: watched,
            scripts: quick,
            draws,
            record: (most, value) => rules.shadow?.record(most, value),
          });
          rules.fights.enabled = boxes.quick.checked;
        }
        rules.attachBoard = () => {
          if (rules.boardFights || !boxes.board.checked) return;
          const lifted = boardScripts(exe, start);
          if (!lifted) return;
          rules.boardFights = new LiveBoard({
            loop: watched,
            scripts: lifted,
            draws,
            record: (most, value) => rules.shadow?.record(most, value),
          });
        };
        rules.attachBoard();
        rules.shadow = new Shadow({
          capture: () => frameOf(watched, party),
          extras: (dungeon) => data.dungeons[dungeon]?.extras.dos,
          dungeon: play.index,
          camp: inlineNow ? 'menu' : 'hook',
          routines: new RoutineWatch(watched, party, play.index),
          ...(scripts ? { scripts } : {}),
          ...(rules.live ? { live: rules.live } : {}),
        });
        showShadow();
        showLive();
        afterLoop(loop.snapshot());
      } catch (error) {
        if (play.delve) play.delve.log = [error instanceof Error ? error.message : 'The dungeon loop failed.'];
        delveLog.textContent = play.delve?.log.join('\n') ?? '';
      }
    } else info.textContent = 'Exploring: use the arrow keys.';
  };
  const enterDungeon = (dungeon: number, base: string): string => {
    if (!walk.walker) return base;
    walk.outside = { ...walk.walker };
    walk.kind = 'dungeon';
    play.index = dungeon;
    boxes.delve.checked = true;
    startDelve(true);
    if (play.delve) return `${base} The party enters dungeon ${String.fromCharCode(65 + dungeon)}.`;
    walk.kind = 'outdoor';
    play.index = walk.outside.map;
    boxes.delve.checked = false;
    walk.outside = undefined;
    apply();
    return `${base} The way cannot be followed with the files at hand.`;
  };
  const returnOutside = (): boolean => {
    if (!walk.outside) return false;
    walk.walker = walk.outside;
    walk.outside = undefined;
    walk.previous = undefined;
    walk.kind = 'outdoor';
    walk.source = 'default';
    play.index = walk.walker.map;
    boxes.walk.checked = true;
    if (play.session) {
      play.session.position = { ...walk.walker };
      walk.counters = play.session.counters;
    }
    return true;
  };
  const dungeonText = (n: number): string => {
    const texts = data.dungeons[play.index].texts;
    return (texts.dos ?? Object.values(texts)[0])?.[n] ?? `(message ${n})`;
  };
  const runRoutine = (routine: number, type: number): string => {
    if (!play.delve) return '';
    play.delve.machine.events.length = 0;
    fightLines.length = 0;
    play.delve.machine.loadState(play.delve.raw, play.delve.settings);
    play.delve.machine.place(play.delve.x, play.delve.y, 0);
    if (play.session) {
      play.session.records.forEach((record, k) => play.delve?.machine.writeRecord(k, record));
      play.delve.machine.loadStory(play.session.story);
      play.delve.machine.loadCounters(play.session.counters);
    }
    try {
      play.delve.machine.run(routine, type, 0);
    } catch (error) {
      return error instanceof Error ? error.message : 'The routine failed.';
    }
    play.delve.raw = play.delve.machine.map();
    play.delve.settings = play.delve.machine.settings();
    if (play.delve.machine.events.some((event) => event.kind === 'save')) keepDungeon(play.index, play.delve.machine);
    if (play.session) {
      const machine = play.delve.machine;
      play.session.records = play.session.records.map((_, k) => machine.record(k));
      play.session.story = machine.story();
      play.session.counters = machine.counters();
    }
    const lines = play.delve.machine.events.flatMap((event): string[] => {
      switch (event.kind) {
        case 'message':
          return [dungeonText(event.index)];
        case 'text':
          return event.text ? [event.text] : [];
        case 'question':
          return [event.answer ? 'You say yes.' : 'You say no.'];
        case 'leave':
          return ['You leave the dungeon.'];
        case 'ending':
          return ['The game ends here.'];
        default:
          return [];
      }
    });
    lines.push(...fightLines);
    showParty();
    checkEnd(play.delve.machine.events);
    if (play.pendingBattle) startBattle();
    if (play.delve.machine.events.some((event) => event.kind === 'leave' || event.kind === 'ending')) {
      play.delve = undefined;
      boxes.delve.checked = false;
      returnOutside();
    }
    autosave({
      left: play.delve === undefined,
      fought: fightLines.length > 0,
      saved: play.delve?.machine.events.some((event) => event.kind === 'save') ?? false,
    });
    return lines.join('\n');
  };
  const keepDungeon = (dungeon: number, machine: DungeonMachine) => {
    const file = images.dos?.read(`ddat${String.fromCharCode(97 + dungeon)}.src`);
    if (!play.session || !file) return;
    play.session.dungeons = keepChange(play.session.dungeons, dungeon, machine.map(), machine.settings(file.length));
  };
  const afterLoop = (snapshot: LoopSnapshot) => {
    if (!play.delve?.loop) return;
    const loop = play.delve.loop;
    const machine = play.delve.machine;
    const boardBefore = play.delve.board;
    const squareSaved = savesDungeon(play.delve.held, snapshot.events);
    play.delve.held = trackDungeon(play.delve.held, snapshot);
    play.index = followDungeon(play.delve.held, play.index);
    play.delve.x = snapshot.column;
    play.delve.y = snapshot.row;
    play.delve.raw = machine.map();
    play.delve.settings = loop.settings();
    if (play.session) {
      play.session.records = play.session.records.map((_, k) => machine.record(k));
      play.session.story = machine.story();
      play.session.counters = machine.counters();
    }
    play.delve.board = boardShown(play.delve.board, snapshot.events);
    if (robbedIn(snapshot.events)) play.delve.robbed = true;
    play.delve.log = foldLog(play.delve.log, snapshot.events, dungeonText);
    const fought = fightLines.length > 0 || (boardBefore && !play.delve.board);
    play.delve.log.push(...fightLines);
    fightLines.length = 0;
    delveLog.textContent = play.delve.log.join('\n');
    info.textContent = `${name()}, column ${snapshot.column + 1}, row ${snapshot.row + 1}, facing ${facingName(snapshot.facing)}.`;
    showParty();
    checkEnd(snapshot.events);
    if (play.pendingBattle) startBattle();
    const robbed = play.delve.robbed;
    const left = loop.finished || snapshot.events.some((event) => event.kind === 'leave' || event.kind === 'ending');
    let returned = false;
    if (left) {
      play.delve = undefined;
      boxes.delve.checked = false;
      returned = returnOutside();
    }
    apply();
    if (left && robbed) info.textContent = 'The characters are robbed and leave the dungeon.';
    else if (returned) info.textContent = 'The party leaves the dungeon and stands outside again.';
    autosave({ left: returned, fought, saved: squareSaved });
  };
  const pressLoop = (code: number) => {
    if (!play.delve?.loop) return;
    const machine = play.delve.machine;
    if (play.session) {
      play.session.records = play.session.records.map((record, k) => withPosition(record, machine.record(k)));
      play.session.records.forEach((record, k) => machine.writeRecord(k, record));
      machine.loadStory(play.session.story);
      machine.loadCounters(play.session.counters);
    }
    fightLines.length = 0;
    const held = play.delve.held;
    play.delve.loop.robbery = boxes.robbed.checked;
    const checking = shadowBox.checked ? rules.shadow : undefined;
    checking?.begin(code);
    play.delve.loop.press(code);
    const snapshot = play.delve.loop.snapshot();
    rules.live?.follow(snapshot);
    checking?.finish(snapshot);
    showShadow();
    showLive();
    if (savesDungeon(held, snapshot.events)) keepDungeon(held.dungeon, machine);
    afterLoop(snapshot);
  };
  const resumeInside = (dungeon: number): boolean => {
    if (!play.session || !images.dos) return false;
    walk.outside = { ...play.session.position };
    walk.kind = 'dungeon';
    play.index = dungeon;
    boxes.delve.checked = true;
    startDelve(true, resumeEntry(play.session.records));
    if (play.delve) return true;
    walk.kind = 'outdoor';
    play.index = walk.outside.map;
    boxes.delve.checked = false;
    walk.outside = undefined;
    return false;
  };
  return { startDelve, enterDungeon, returnOutside, runRoutine, keepDungeon, afterLoop, pressLoop, resumeInside };
}
