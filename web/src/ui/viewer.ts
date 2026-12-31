import { unavailableLoops } from '../data/availability.ts';
import { loadGameData } from '../data/load.ts';
import type { GameImages, Version } from '../data/images.ts';
import {
  alternateTileSets,
  characterTileSets,
  dungeonTileSets,
  outdoorTileSets,
  plainTiles,
  type FigureTiles,
  type MapTiles,
} from '../data/tilesets.ts';
import type { FileSource } from '../game/dosEnvironment.ts';
import { withChosenMonsters, withMonsterStats } from '../game/monsterFiles.ts';
import {
  defaultBattleRules,
  DUNGEON_COUNT,
  GRID_SIZE,
  itemRecord,
  MAP_COUNT,
  monsterStats,
  rulesVersions,
  type MapData,
} from '../game/model.ts';
import { outcome, roll, search, type Outcome } from '../game/encounter.ts';
import { PRAYER_NAMES, TREAT_POISON_SKILL, curePoison, firstAid, leaveCamp, pray, skillValue } from '../game/camp.ts';
import { CARAVAN_EVENT, caravan, type CaravanChoice } from '../game/caravan.ts';
import { THUGS_EVENT, thugs, type ThugsChoice } from '../game/thugs.ts';
import { addDays, addHours, restUntilMorningOrNight } from '../game/clock.ts';
import { GATE_EVENTS, hasGateKey } from '../game/gate.ts';
import { TEMPLE_DOOR_EVENT, gateOpens, restInTemple, templeOpens } from '../game/temple.ts';
import { BONES_EVENT, bones } from '../game/bones.ts';
import { CROWD_EVENT, crowd } from '../game/crowd.ts';
import { PICTURE_HEIGHT, PICTURE_WIDTH } from '../data/picture.ts';
import { titlePictures } from '../data/title.ts';
import { OLD_MAN_EVENT, oldMan } from '../game/oldMan.ts';
import { LORD_EVENT, MAYOR_EVENT, lordReward, mayorReward } from '../game/mayor.ts';
import { IMPROVEMENT_PRICE, WIZARD_EVENT, improve, wizardOffer } from '../game/wizardShop.ts';
import { SKILL_OFFSET, TRAINING_EVENT, canTrain, train, trainingPrice } from '../game/training.ts';
import { ALCHEMIST_EVENT, POTION_PRICES, POTION_SPELLS, brew } from '../game/alchemist.ts';
import { MARKET_PENALTY, type Prices, haggleFactor, sellItem, sellValue } from '../game/market.ts';
import { COIN_NAMES, carriedSlots, characterSheet } from '../game/partyView.ts';
import { applyRewards, collectRewards } from '../game/rewards.ts';
import { fightGroup, fightLabel, fightRound, finishFight, MAX_ROUNDS, startFight, type Fight } from '../game/fightGroup.ts';
import { opponents, type Commands } from '../game/battleRun.ts';
import { attemptSpell, castable } from '../game/magic.ts';
import { magicSlots, spendCharge } from '../game/spells.ts';
import type { DungeonEntry, EncounterGroup } from '../game/model.ts';
import {
  applyBattle,
  applyFighters,
  load,
  characterIndexes,
  characters,
  newSession,
  partyLost,
  BOARD_DEFAULT,
  QUICK_DEFAULT,
  ROUTINES_DEFAULT,
  save,
  type CreatureRules,
  type Session,
} from '../game/session.ts';
import {
  ITEM_BYTES,
  ITEM_OFFSET,
  MARKET_EVENT,
  MONEYCHANGER_EVENT,
  MONEYCHANGER_FEE,
  buy,
  changeMoney,
  shopGoods,
  temple,
  tavern,
} from '../game/town.ts';
import { canEnter } from '../game/board.ts';
import { CGA_HEIGHT, CGA_WIDTH, cgaRgba } from '../game/cga.ts';
import { keepChange, withChanges } from '../game/dungeonChanges.ts';
import { DungeonLoop, type LoopSnapshot } from '../game/dungeonLoop.ts';
import { DungeonMachine, type BattlePositions, type Event as MachineEvent } from '../game/dungeonMachine.ts';
import { LiveBoard } from '../game/dungeon/liveBoard.ts';
import { LiveFights } from '../game/dungeon/liveFights.ts';
import { Draws, LiveRoutines } from '../game/dungeon/routines/live.ts';
import { RoutineWatch, Shadow, frameOf } from './dungeonShadow.ts';
import { boardScripts, quickScripts, routineScripts } from './routineScripts.ts';
import { nearSquares } from '../game/formation.ts';
import { SCREEN_HEIGHT, SCREEN_WIDTH, TacticalBattle } from '../game/tacticalBattle.ts';
import {
  boardShown,
  facingName,
  followDungeon,
  endState,
  foldLog,
  loopKey,
  resumeEntry,
  robbedIn,
  savesDungeon,
  autosaveDue,
  trackDungeon,
  withPosition,
  type EndState,
  type Held,
} from './dungeonExplore.ts';
import { gameContext, lastPromptLine } from './gamepad.ts';
import { setGameContext } from './gamepadView.ts';
import { keyHint, type HintSituation } from './keyHint.ts';
import { gameKey } from './keys.ts';
import { battleLooks, renderBattle } from './battleLook.ts';
import { enterSquare, squareRoutine } from '../game/dungeonSquares.ts';
import { eventKind } from '../game/events.ts';
import { activeServices, type ServiceKey, type ServiceState } from './services.ts';
import { dungeonForEvent } from '../game/dungeonEntrances.ts';
import { type FighterItem } from '../game/fighters.ts';
import { CITY_MAP, step, tileAt, type Position } from '../game/world.ts';
import { MAP_PIXELS, renderMap, renderSheet, SHEET_PIXELS } from './render.ts';

const FIELD_COLUMNS = 10;
const FIELD_ROWS = 6;
const VERSION_NAMES: Record<Version, string> = { dos: 'DOS', 'atari-st': 'Atari ST', c64: 'Commodore 64' };

type Kind = 'outdoor' | 'dungeon';

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  text = '',
  attributes: Record<string, string> = {},
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.textContent = text;
  for (const [name, value] of Object.entries(attributes)) node.setAttribute(name, value);
  return node;
}

export type StartMode = 'viewer' | 'new' | 'continue';

export function showViewer(
  root: HTMLElement,
  images: GameImages,
  onChange: () => void,
  mode: StartMode = 'viewer',
  onTitle?: () => void,
  imported?: string,
): void {
  let pendingImport = imported;
  const playing = mode !== 'viewer';
  root.classList.toggle('play', playing);
  let over: EndState | undefined;
  const data = loadGameData(images);
  const looks: Record<Kind, MapTiles[]> = {
    outdoor: outdoorTileSets(images),
    dungeon: dungeonTileSets(images),
  };
  for (const kind of ['outdoor', 'dungeon'] as const) if (looks[kind].length === 0) looks[kind] = [plainTiles()];
  const count: Record<Kind, number> = { outdoor: MAP_COUNT, dungeon: DUNGEON_COUNT };
  let kind: Kind = 'outdoor';
  let index = 0;
  let look = 0;
  let source: Version | 'default' = 'default';
  let zones = false;
  let marks = false;
  let walker: Position | undefined;
  let previous: Position | undefined;
  let outside: Position | undefined;
  let session: Session | undefined;
  const fightLines: string[] = [];
  let tactical: TacticalBattle | undefined;
  let shadow: Shadow | undefined;
  let live: LiveRoutines | undefined;
  let fights: LiveFights | undefined;
  let boardFights: LiveBoard | undefined;
  let attachBoard: (() => void) | undefined;
  let pendingBattle: { monsters: number[]; sizes: number[]; positions: BattlePositions } | undefined;
  let delve:
    | {
        x: number;
        y: number;
        raw: Uint8Array;
        settings: Uint8Array;
        machine: DungeonMachine;
        loop?: DungeonLoop;
        log: string[];
        held: Held;
        board: boolean;
        robbed: boolean;
      }
    | undefined;

  root.replaceChildren();
  const heading = element('h1', "Wizard's Crown");
  const versions = element('p', `Versions included: ${data.versions.map((v) => VERSION_NAMES[v]).join(', ')}.`);
  const canvas = element('canvas', '', { width: String(MAP_PIXELS), height: String(MAP_PIXELS), 'aria-label': 'The map' });
  const info = element('p', 'Move over the map to read a square.', { 'aria-live': 'polite', class: 'panel' });
  const hint = element('p', '', { class: 'hint' });
  hint.hidden = true;
  const controls = element('div', '', { class: 'controls' });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw on a canvas');

  const name = (): string => (kind === 'outdoor' ? `Map ${index + 1}` : `Dungeon ${String.fromCharCode(65 + index)}`);
  const current = (): MapData => {
    if (kind === 'outdoor') return data.maps[index];
    const dungeon = data.dungeons[index];
    return (source !== 'default' && dungeon.variants[source]) || dungeon.map;
  };

  const kindSelect = element('select', '', { 'aria-label': 'Kind of map' });
  kindSelect.append(element('option', 'Maps', { value: 'outdoor' }), element('option', 'Dungeons', { value: 'dungeon' }));
  const mapSelect = element('select', '', { 'aria-label': 'Which map' });
  const lookSelect = element('select', '', { 'aria-label': 'Tiles from' });
  const sourceSelect = element('select', '', { 'aria-label': 'Map data from' });
  const sourceBox = element('label', 'Map data from ');
  sourceBox.append(sourceSelect);
  const zoneBox = element('input', '', { type: 'checkbox' });
  const zoneLabel = element('label');
  zoneLabel.append(zoneBox, ' Encounter zones');

  const fill = (select: HTMLSelectElement, options: [string, string][], chosen: string) => {
    select.replaceChildren(...options.map(([value, text]) => element('option', text, { value })));
    select.value = chosen;
  };

  const refresh = () => {
    fill(
      mapSelect,
      Array.from({ length: count[kind] }, (_, n): [string, string] => [
        String(n),
        kind === 'outdoor' ? `Map ${n + 1}` : `Dungeon ${String.fromCharCode(65 + n)}`,
      ]),
      String(index),
    );
    fill(
      lookSelect,
      looks[kind].map((tiles, n): [string, string] => [String(n), tiles.label]),
      String(look),
    );
    const variants = kind === 'dungeon' ? Object.keys(data.dungeons[index].variants) : [];
    sourceBox.hidden = variants.length < 2;
    fill(sourceSelect, [['default', 'Default'], ...variants.map((v): [string, string] => [v, VERSION_NAMES[v as Version]])], source);
    zoneLabel.hidden = kind !== 'outdoor';
  };

  const draw = () => {
    const shown = delve && kind === 'dungeon' ? { ...current(), tiles: delve.raw.map((value) => value & 0x7f) } : current();
    const rgba = renderMap(shown, looks[kind][look], {
      encounters: kind === 'outdoor' && zones ? data.encounters[index] : undefined,
      marks,
    });
    const image = context.createImageData(MAP_PIXELS, MAP_PIXELS);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
    if (walker && walker.map === index && kind === 'outdoor') {
      const size = MAP_PIXELS / GRID_SIZE;
      context.lineWidth = 2;
      context.strokeStyle = '#ffff00';
      context.strokeRect(walker.x * size + 1, walker.y * size + 1, size - 2, size - 2);
    }
    if (delve && kind === 'dungeon') {
      const size = MAP_PIXELS / GRID_SIZE;
      context.lineWidth = 2;
      context.strokeStyle = '#ffff00';
      context.strokeRect(delve.x * size + 1, delve.y * size + 1, size - 2, size - 2);
    }
  };

  const delveCanvas = element('canvas', '', { width: String(CGA_WIDTH), height: String(CGA_HEIGHT), 'aria-label': 'The dungeon view' });
  delveCanvas.style.width = `${CGA_WIDTH * 2}px`;
  delveCanvas.style.imageRendering = 'pixelated';
  delveCanvas.hidden = true;
  const delveContext = delveCanvas.getContext('2d');
  if (!delveContext) throw new Error('The browser cannot draw on a canvas');

  const paintDelve = () => {
    const loop = delve?.loop;
    delveCanvas.hidden = !loop;
    if (!loop) return;
    const image = delveContext.createImageData(CGA_WIDTH, CGA_HEIGHT);
    const board = delve?.board ? battle.looks[Number(battleLookSelect.value)] : undefined;
    image.data.set(board && battle.original ? renderBattle(loop.pixels(), battle.original, board) : cgaRgba(loop.pixels()));
    delveContext.putImageData(image, 0, 0);
  };

  const apply = () => {
    look = Math.min(look, looks[kind].length - 1);
    refresh();
    draw();
    paintDelve();
    refreshServices();
    showHint();
  };

  kindSelect.addEventListener('change', () => {
    kind = kindSelect.value === 'dungeon' ? 'dungeon' : 'outdoor';
    delve = undefined;
    delveBox.checked = false;
    index = 0;
    source = 'default';
    apply();
  });
  mapSelect.addEventListener('change', () => {
    index = Number(mapSelect.value);
    source = 'default';
    delve = undefined;
    delveBox.checked = false;
    apply();
  });
  lookSelect.addEventListener('change', () => {
    look = Number(lookSelect.value);
    draw();
  });
  sourceSelect.addEventListener('change', () => {
    source = sourceSelect.value as Version | 'default';
    draw();
  });
  zoneBox.addEventListener('change', () => {
    zones = zoneBox.checked;
    draw();
  });

  const marksBox = element('input', '', { type: 'checkbox' });
  marksBox.addEventListener('change', () => {
    marks = marksBox.checked;
    draw();
  });
  const marksLabel = element('label');
  marksLabel.append(marksBox, ' Marked squares');
  const change = element('button', 'Use other game files', { type: 'button' });
  change.addEventListener('click', onChange);

  const field = (label: string, select: HTMLSelectElement) => {
    const wrapper = element('label', `${label} `);
    wrapper.append(select);
    return wrapper;
  };
  controls.append(
    field('Show', kindSelect),
    field('', mapSelect),
    field('Tiles from', lookSelect),
    sourceBox,
    zoneLabel,
    marksLabel,
    change,
  );

  canvas.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    const x = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * GRID_SIZE)));
    const y = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * GRID_SIZE)));
    const cell = y * GRID_SIZE + x;
    const map = current();
    const group = kind === 'outdoor' ? data.encounters[index][cell] : 255;
    const parts = [`${name()}, column ${x + 1}, row ${y + 1}: tile ${map.tiles[cell]}`];
    if (map.marked[cell]) parts.push('marked');
    if (kind === 'outdoor') parts.push(group === 255 ? 'no encounters' : `encounter group ${group}`);
    info.textContent = parts.join(', ');
  });

  const walkBox = element('input', '', { type: 'checkbox' });
  const walkLabel = element('label');
  walkLabel.append(walkBox, ' Walk (arrow keys, S to search)');
  walkBox.addEventListener('change', () => {
    activeFight = undefined;
    commandBox.replaceChildren();
    if (walkBox.checked) {
      delve = undefined;
      delveBox.checked = false;
      kind = 'outdoor';
      source = 'default';
      const start = Object.values(data.startParty)[0];
      session = start ? newSession(start) : undefined;
      walker = session ? session.position : { map: CITY_MAP, x: 15, y: 28 };
      counters = session ? session.counters : new Uint8Array(0);
      showParty();
      index = walker.map;
      info.textContent = 'Walking: use the arrow keys, and S to search.';
    } else {
      walker = undefined;
      session = undefined;
      showParty();
    }
    apply();
  });
  controls.append(walkLabel);

  const delveBox = element('input', '', { type: 'checkbox' });
  const delveLabel = element('label');
  delveLabel.append(delveBox, ' Explore (keys)');
  const startDelve = (keep: boolean, resume?: DungeonEntry): void => {
    const letter = String.fromCharCode(65 + index);
    const base = data.dungeonEntries.dos?.[letter]?.[0];
    const entry = resume ?? base;
    const extras = data.dungeons[index].extras.dos;
    const settings = data.dungeons[index].settings.dos;
    const dos = data.dungeons[index].variants.dos;
    const start = data.startParty.dos;
    const exe = images.dos;
    if (!delveBox.checked || !entry || !extras || !settings || !dos || !start || !exe) {
      delve = undefined;
      delveBox.checked = false;
      apply();
      return;
    }
    walkBox.checked = false;
    walker = undefined;
    const kept = keep && session ? session : newSession(start);
    if (kept !== session) {
      kept.dungeons = session?.dungeons ?? {};
      session = kept;
    }
    source = 'dos';
    const lower = letter.toLowerCase();
    const files = withChanges(exe, kept.dungeons);
    const raw = files.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE);
    const startSettings = files.read(`ddat${lower}.src`).slice(0, settings.length);
    const fightHere = (monsters: number[], sizes: number[], fighting: DungeonMachine, positions: BattlePositions) => {
      if (tacticalBox.checked) {
        pendingBattle = { monsters, sizes, positions };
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
        itemTable,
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
    const inlineNow = inlineBox.checked;
    const draws = new Draws(random);
    try {
      loop = new DungeonLoop({
        exe: exe.read('wc.exe'),
        letter: index,
        map: raw,
        extras: exe.read(`hardata${lower}.src`),
        settings: startSettings.slice(),
        records: kept.records,
        header: start.header,
        random: (most) => {
          const value = draws.next(most);
          shadow?.record(most, value);
          return value;
        },
        files: withChosenMonsters(files, chosenMonsterStats),
        entry,
        inline: inlineNow,
        robbery: robbedBox.checked,
        battle: fightHere,
      });
    } catch {
      loop = undefined;
    }
    const machine: DungeonMachine =
      loop?.machine ??
      new DungeonMachine({
        exe: exe.read('wc.exe'),
        letter: index,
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
    delve = {
      x: entry.columns[0],
      y: entry.rows[0],
      raw,
      settings: startSettings.slice(),
      machine,
      log: [],
      held: { dungeon: index, loading: false },
      board: false,
      robbed: false,
      ...(loop ? { loop } : {}),
    };
    delveLog.textContent = '';
    shadow = undefined;
    live = undefined;
    fights = undefined;
    boardFights = undefined;
    attachBoard = undefined;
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
          live = new LiveRoutines({
            loop: watched,
            script: scripts.script,
            dungeon: index,
            draws,
            record: (most, value) => shadow?.record(most, value),
          });
          live.enabled = routinesBox.checked;
        }
        const quick = quickScripts(exe, start);
        if (quick) {
          fights = new LiveFights({
            loop: watched,
            scripts: quick,
            draws,
            record: (most, value) => shadow?.record(most, value),
          });
          fights.enabled = quickBox.checked;
        }
        attachBoard = () => {
          if (boardFights || !boardBox.checked) return;
          const lifted = boardScripts(exe, start);
          if (!lifted) return;
          boardFights = new LiveBoard({
            loop: watched,
            scripts: lifted,
            draws,
            record: (most, value) => shadow?.record(most, value),
          });
        };
        attachBoard();
        shadow = new Shadow({
          capture: () => frameOf(watched, party),
          extras: (dungeon) => data.dungeons[dungeon]?.extras.dos,
          dungeon: index,
          camp: inlineNow ? 'menu' : 'hook',
          routines: new RoutineWatch(watched, party, index),
          ...(scripts ? { scripts } : {}),
          ...(live ? { live } : {}),
        });
        showShadow();
        showLive();
        afterLoop(loop.snapshot());
      } catch (error) {
        if (delve) delve.log = [error instanceof Error ? error.message : 'The dungeon loop failed.'];
        delveLog.textContent = delve?.log.join('\n') ?? '';
      }
    } else info.textContent = 'Exploring: use the arrow keys.';
  };
  delveBox.addEventListener('change', () => startDelve(false));
  const enterDungeon = (dungeon: number, base: string): string => {
    if (!walker) return base;
    outside = { ...walker };
    kind = 'dungeon';
    index = dungeon;
    delveBox.checked = true;
    startDelve(true);
    if (delve) return `${base} The party enters dungeon ${String.fromCharCode(65 + dungeon)}.`;
    kind = 'outdoor';
    index = outside.map;
    delveBox.checked = false;
    outside = undefined;
    apply();
    return `${base} The way cannot be followed with the files at hand.`;
  };
  const returnOutside = (): boolean => {
    if (!outside) return false;
    walker = outside;
    outside = undefined;
    previous = undefined;
    kind = 'outdoor';
    source = 'default';
    index = walker.map;
    walkBox.checked = true;
    if (session) {
      session.position = { ...walker };
      counters = session.counters;
    }
    return true;
  };
  const tacticalBox = element('input', '', { type: 'checkbox' });
  tacticalBox.checked = images.dos !== undefined;
  const tacticalLabel = element('label');
  tacticalLabel.append(tacticalBox, ' Original tactical battles');
  tacticalLabel.title = 'Dungeon fights use this only when the fights inside the dungeon loop are off';
  const inlineBox = element('input', '', { type: 'checkbox' });
  inlineBox.checked = images.dos !== undefined;
  let inlineWanted = true;
  inlineBox.addEventListener('change', () => {
    inlineWanted = inlineBox.checked;
  });
  const routinesBox = element('input', '', { type: 'checkbox' });
  let routinesWanted = ROUTINES_DEFAULT;
  routinesBox.checked = routinesWanted && images.dos !== undefined;
  routinesBox.addEventListener('change', () => {
    routinesWanted = routinesBox.checked;
    if (live) live.enabled = routinesBox.checked;
    showLive();
  });
  const quickBox = element('input', '', { type: 'checkbox' });
  let quickWanted = QUICK_DEFAULT;
  quickBox.checked = quickWanted && images.dos !== undefined;
  quickBox.addEventListener('change', () => {
    quickWanted = quickBox.checked;
    if (fights) fights.enabled = quickBox.checked;
    showLive();
  });
  const boardBox = element('input', '', { type: 'checkbox' });
  let boardWanted = BOARD_DEFAULT;
  boardBox.checked = boardWanted && images.dos !== undefined;
  boardBox.addEventListener('change', () => {
    boardWanted = boardBox.checked;
    if (boardFights) boardFights.enabled = boardBox.checked;
    else attachBoard?.();
    showLive();
  });
  const boardLabel = element('label');
  boardLabel.append(boardBox, ' Board fights in the engine');
  boardLabel.title =
    'Off by default: the ported engine plays the fight board when you answer n, and the board is drawn exactly as the DOS program draws it, but every key replays the fight from its start, so long fights get slower; the set-up before the board and the steps after the fight stay with the DOS program';
  const quickLabel = element('label');
  quickLabel.append(quickBox, ' Quick combat in the engine');
  quickLabel.title =
    'The ported engine plays the quick combat when you answer y; board fights, camps and the steps after a fight stay with the DOS program';
  const routinesLabel = element('label');
  routinesLabel.append(routinesBox, ' Square routines in the engine');
  routinesLabel.title = 'The ported engine runs the square routines it can; board fights, camps and file loads stay with the DOS program';
  const inlineLabel = element('label');
  inlineLabel.append(inlineBox, ' Fights inside the dungeon loop');
  inlineLabel.title = 'Read when Explore is switched on';
  const robbedBox = element('input', '', { type: 'checkbox' });
  robbedBox.checked = true;
  const robbedLabel = element('label');
  robbedLabel.append(robbedBox, ' Lost fights rob the party');
  const battleLookSelect = element('select', '', { 'aria-label': 'Battle look' });
  const battle = battleLooks(images);
  battle.looks.forEach((entry, n) => battleLookSelect.append(new Option(entry.label, String(n))));
  battleLookSelect.addEventListener('change', () => {
    drawTactical();
    paintDelve();
  });
  const tacticalCanvas = element('canvas', '', { width: String(SCREEN_WIDTH), height: String(SCREEN_HEIGHT), 'aria-label': 'The battle' });
  tacticalCanvas.style.width = `${SCREEN_WIDTH * 3}px`;
  tacticalCanvas.style.imageRendering = 'pixelated';
  tacticalCanvas.hidden = true;
  const tacticalContext = tacticalCanvas.getContext('2d');
  if (!tacticalContext) throw new Error('The browser cannot draw on a canvas');
  const drawTactical = () => {
    if (!tactical) return;
    const image = tacticalContext.createImageData(SCREEN_WIDTH, SCREEN_HEIGHT);
    const look = battle.looks[Number(battleLookSelect.value)];
    image.data.set(battle.original && look ? renderBattle(tactical.pixels(), battle.original, look) : tactical.screen());
    tacticalContext.putImageData(image, 0, 0);
  };
  const endTactical = () => {
    if (!tactical || !session) return;
    const battle = tactical;
    const robbed = battle.robbed;
    const result = battle.result();
    session.records = session.records.map((_, k) => result.records[k] ?? session!.records[k]);
    session.story = battle.machine.story();
    session.counters = battle.machine.counters();
    if (delve?.loop) {
      const machine = delve.machine;
      session.records = session.records.map((record, k) => withPosition(record, machine.record(k)));
      machine.loadStory(session.story);
      machine.loadCounters(session.counters);
    }
    session.records.forEach((record, k) => delve?.machine.writeRecord(k, record));
    tactical = undefined;
    tacticalCanvas.hidden = true;
    showParty();
    if (robbed && delve) {
      delve.log.push('The characters are robbed and leave the dungeon.');
      delveLog.textContent = delve.log.join('\n');
      delve = undefined;
      delveBox.checked = false;
      apply();
      info.textContent = 'The characters are robbed and leave the dungeon.';
      return;
    }
    info.textContent = 'The battle is over.';
    autosave({ left: false, fought: true, saved: false });
  };
  const startTactical = () => {
    const pending = pendingBattle;
    pendingBattle = undefined;
    const exe = images.dos;
    const start = data.startParty.dos;
    const extras = data.dungeons[index].extras.dos;
    if (!pending || !delve || !session || !exe || !start || !extras) return;
    const letter = String.fromCharCode(97 + index);
    const taken = new Set<number>();
    const party = characterIndexes(session.records);
    const spots = nearSquares(delve.raw, GRID_SIZE, { x: delve.x, y: delve.y }, party.length);
    spots.forEach((spot) => taken.add(spot.y * GRID_SIZE + spot.x));
    const records = session.records.map((record) => record.slice());
    party.forEach((character, k) => {
      const spot = spots[k] ?? { x: delve!.x, y: delve!.y };
      records[character][79] = spot.x;
      records[character][80] = spot.y;
      records[character][81] = 2;
    });
    const lit = delve.raw.slice();
    for (let y = Math.max(0, delve.y - FIELD_ROWS); y <= Math.min(GRID_SIZE - 1, delve.y + FIELD_ROWS); y++)
      for (let x = Math.max(0, delve.x - FIELD_COLUMNS); x <= Math.min(GRID_SIZE - 1, delve.x + FIELD_COLUMNS); x++)
        lit[y * GRID_SIZE + x] &= 0xbf;
    const total = pending.sizes.reduce((sum, size) => sum + size, 0);
    const placed = pending.positions.x.slice(0, total).every((x, k) => {
      const y = pending.positions.y[k];
      return x < GRID_SIZE && y < GRID_SIZE && canEnter(delve!.raw[y * GRID_SIZE + x] & 0x3f, false) && !taken.has(y * GRID_SIZE + x);
    });
    const around = placed
      ? pending.positions
      : (() => {
          const free = nearSquares(delve.raw, GRID_SIZE, { x: delve.x, y: delve.y }, total + party.length + 6, taken).slice(-total);
          return { x: free.map((spot) => spot.x), y: free.map((spot) => spot.y) };
        })();
    const battle = new TacticalBattle({
      exe: exe.read('wc.exe'),
      letter: index,
      map: lit,
      extras: exe.read(`hardata${letter}.src`),
      settings: delve.settings,
      records,
      header: start.header,
      random,
      files: tacticalFiles(exe),
      group: { monsters: pending.monsters, sizes: pending.sizes },
      positions: around,
      terrain: exe.read('batterr.dst'),
      column: delve.x,
      row: delve.y,
      defeat: robbedBox.checked ? 1 : 0,
    });
    battle.machine.loadStory(session.story);
    battle.machine.loadCounters(session.counters);
    tactical = battle;
    tacticalCanvas.hidden = false;
    try {
      battle.start();
      drawTactical();
    } catch (error) {
      tactical = undefined;
      tacticalCanvas.hidden = true;
      info.textContent = error instanceof Error ? error.message : 'The battle could not start.';
    }
  };
  const startOutdoor = (group: number): boolean => {
    const exe = images.dos;
    const start = data.startParty.dos;
    if (!tacticalBox.checked || !exe || !start || !session || !walker) return false;
    const battle = new TacticalBattle({
      exe: exe.read('wc.exe'),
      letter: 0,
      map: exe.read('dmapa.src'),
      extras: exe.read('hardataa.src'),
      settings: exe.read('ddata.src'),
      records: session.records.map((record) => record.slice()),
      header: start.header,
      random,
      files: tacticalFiles(exe),
      group: { monsters: [], sizes: [] },
      positions: { x: [], y: [] },
      terrain: exe.read('batterr.dst'),
      column: walker.x,
      row: walker.y,
      outdoor: { map: walker.map, group },
    });
    battle.machine.loadStory(session.story);
    battle.machine.loadCounters(session.counters);
    try {
      battle.start();
    } catch {
      return false;
    }
    tactical = battle;
    tacticalCanvas.hidden = false;
    drawTactical();
    return true;
  };
  const delveLog = element('pre', '', { class: 'panel' });
  const delvePanel = element('div');
  delvePanel.style.display = 'flex';
  delvePanel.style.gap = '1em';
  delvePanel.style.alignItems = 'flex-start';
  const shadowBox = element('input', '', { type: 'checkbox' });
  shadowBox.checked = true;
  const shadowLabel = element('label');
  shadowLabel.append(shadowBox, ' Check the engine alongside');
  shadowLabel.title =
    'Runs the ported dungeon engine on the same keys and shows where it differs from the DOS program; play is not changed';
  const shadowStatus = element('p');
  const shadowLog = element('pre');
  shadowLog.style.maxHeight = '12em';
  shadowLog.style.overflow = 'auto';
  const shadowView = element('div');
  shadowView.append(shadowStatus, shadowLog);
  const showShadow = () => {
    shadowView.hidden = !shadowBox.checked || !shadow;
    shadowStatus.textContent = shadow ? [shadow.summary(), shadow.skips()].filter((part) => part !== '').join('. ') : '';
    shadowLog.textContent = shadow?.lines().join('\n') ?? '';
  };
  shadowBox.addEventListener('change', () => {
    if (shadowBox.checked) shadow?.resume();
    showShadow();
  });
  const liveStatus = element('p');
  const showLive = () => {
    liveStatus.hidden =
      (!live || !routinesBox.checked) && (!fights?.installed || !quickBox.checked) && (!boardFights?.installed || !boardBox.checked);
    const parts: string[] = [];
    if (live && routinesBox.checked) {
      const left = Object.values(live.declined).reduce((sum, count) => sum + count, 0);
      parts.push(
        `Square routines in the engine: ${live.ran} run${live.pending ? ', waiting for a key' : ''}${left > 0 ? `, ${left} left to the DOS program` : ''}`,
      );
    }
    if (fights?.installed && quickBox.checked) {
      const left = Object.values(fights.declined).reduce((sum, count) => sum + count, 0);
      parts.push(
        `Quick combat in the engine: ${fights.ran} played${fights.pending ? ', waiting for a key' : ''}${left > 0 ? `, ${left} left to the DOS program` : ''}`,
      );
    }
    if (boardFights?.installed && boardBox.checked) {
      const left = Object.values(boardFights.declined).reduce((sum, count) => sum + count, 0);
      parts.push(
        `Board fights in the engine: ${boardFights.ran} played${boardFights.pending ? ', waiting for a key' : ''}${left > 0 ? `, ${left} left to the DOS program` : ''}`,
      );
    }
    liveStatus.textContent = parts.length > 0 ? `${parts.join('. ')}.` : '';
  };
  delvePanel.append(delveCanvas, delveLog, shadowView, liveStatus);
  controls.append(
    delveLabel,
    inlineLabel,
    routinesLabel,
    quickLabel,
    boardLabel,
    shadowLabel,
    tacticalLabel,
    robbedLabel,
    field('Battle look', battleLookSelect),
  );

  const encounterRules = Object.values(data.encounterRules)[0];
  const encounterZones = Object.values(data.encounterZones)[0];
  const encounterGroups = Object.values(data.encounterGroups)[0];
  let counters: Uint8Array = new Uint8Array(0);
  const random = (most: number) => Math.floor(Math.random() * (most + 1));
  const rulesAvailable = rulesVersions(data);
  let battleRulesFrom: Version = defaultBattleRules(data);
  let creatureRulesFrom: CreatureRules = 'default';
  const creatureVersion = (): Version | undefined => (creatureRulesFrom === 'default' ? undefined : creatureRulesFrom);
  const monstersNow = () => data.monsters.map((monster) => ({ name: monster.name, stats: monsterStats(monster, creatureVersion()) }));
  const itemAt = (k: number) => {
    const item = data.items[k];
    return item ? itemRecord(item, creatureVersion()) : undefined;
  };
  const chosenMonsterStats = (): Uint8Array[] | undefined => {
    const version = creatureVersion();
    return version === undefined || version === 'dos' ? undefined : data.monsters.map((monster) => monsterStats(monster, version));
  };
  const tacticalFiles = (exe: FileSource): FileSource => {
    const stats = chosenMonsterStats();
    return stats ? withMonsterStats(exe, stats) : exe;
  };
  const itemEffects = () => data.itemEffects[battleRulesFrom];
  const spellRulesNow = () => data.spellRules[battleRulesFrom] ?? [];
  const spellNamesNow = () => data.spellNames[battleRulesFrom] ?? data.spellNames.dos ?? Object.values(data.spellNames)[0];
  const buildItemTable = (): FighterItem[] =>
    data.items.map((_, k) => ({
      category: itemAt(k)?.category ?? 0,
      damage: 0,
      kind: 0,
      protection: [0, 0, 0, 0, 0],
      ...itemEffects()?.[k],
    }));
  let itemTable = buildItemTable();
  const giveRewards = (records: Uint8Array[], defeated: Uint8Array[]): string[] => {
    const found = collectRewards(defeated, records, random);
    const left = applyRewards(records, found, (item) => itemAt(item)?.hands ?? 0);
    const lines = found.coins.map(
      (gift) => `${partyNames[gift.character] ?? `character ${gift.character}`} finds ${gift.count} ${COIN_NAMES[gift.kind]} coins.`,
    );
    const taken = found.items.filter((item) => !left.includes(item));
    if (taken.length > 0) lines.push(`Loot: ${taken.map((item) => itemAt(item)?.name ?? `item ${item}`).join(', ')}.`);
    if (left.length > 0) lines.push('The party cannot carry everything.');
    return lines;
  };
  const partyNames = (Object.values(data.startParty)[0]?.characters ?? []).map((character) => character.name);
  const partyBox = element('pre', '', { class: 'panel' });
  const delveRecords = (machine: DungeonMachine): Uint8Array[] => Array.from({ length: partyNames.length }, (_, k) => machine.record(k));
  const endPanel = element('div', '', { role: 'alert', class: 'panel' });
  endPanel.hidden = true;
  const endMessage = element('p');
  const endContinue = element('button', 'Continue', { type: 'button' });
  const endTitle = element('button', 'Title', { type: 'button' });
  endPanel.append(endMessage, endContinue, endTitle);
  const checkEnd = (events: readonly MachineEvent[]) => {
    if (!playing || over) return;
    const records = session ? session.records : delve ? delveRecords(delve.machine) : undefined;
    const state = records ? endState(records, events) : undefined;
    if (!state) return;
    over = state;
    endMessage.textContent = state === 'ending' ? 'The game ends here.' : 'The party is lost.';
    endContinue.disabled = localStorage.getItem('wizards-crown-save') === null;
    endPanel.hidden = false;
    showHint();
  };
  const showParty = () => {
    const records = session ? session.records : delve ? delveRecords(delve.machine) : undefined;
    checkEnd([]);
    partyBox.textContent = records
      ? characterIndexes(records)
          .map((k) => {
            return characterSheet(records[k], partyNames[k] ?? `character ${k}`, (item) => itemAt(item)?.name ?? `item ${item}`);
          })
          .join('\n')
      : '';
  };
  const TAVERNS = new Set([1, 12, 15, 17]);
  let shop: ServiceState | undefined;
  const serviceSections = new Map<ServiceKey, HTMLElement>();
  const refreshServices = () => {
    const open = new Set(activeServices(shop, walker));
    serviceSections.forEach((section, key) => {
      section.style.display = open.has(key) ? 'flex' : 'none';
    });
  };
  const setShop = (value: ServiceState | undefined) => {
    shop = value;
    refreshServices();
  };
  const describe = (found: Outcome): string => {
    if (found.kind === 'event') {
      const base = ` You are at ${eventKind(found.event)} (event ${found.event}).`;
      if (!session) return base;
      const dungeon = dungeonForEvent(found.event);
      if (dungeon !== undefined && walker && images.dos) return enterDungeon(dungeon, base);
      if (TAVERNS.has(found.event)) {
        const result = tavern(session.records, random);
        restUntilMorningOrNight(session.clock);
        showParty();
        return `${base} The party rests and pays.${result.rumour === undefined ? '' : ` Rumour ${result.rumour + 1}.`}`;
      }
      if (found.event === LORD_EVENT) {
        const gift = lordReward(session.records, session.story);
        showParty();
        return `${base} ${gift.kind === 'given' ? `The Lord of the Manor gives a magic sword to ${partyNames[gift.character] ?? `character ${gift.character}`}.` : gift.kind === 'full' ? 'The Lord will hold the sword until the party can carry it.' : 'The Lord of the Manor has nothing for you now.'}`;
      }
      if (found.event === MAYOR_EVENT) {
        const paid = mayorReward(session.records, session.counters, session.story);
        showParty();
        return `${base} ${paid ? 'The Town Mayor gives the reward for cleaning up our town: two gold sovereigns each.' : 'The Town Mayor has nothing for you.'}`;
      }
      if (found.event === WIZARD_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, wizard: true });
        const offer = wizardOffer(session.records);
        wizardSelect.replaceChildren(
          ...(offer === 'poor'
            ? []
            : offer.candidates.map(
                (c) =>
                  new Option(
                    `${partyNames[c.character] ?? `character ${c.character}`}: ${itemLabel(session!.records[c.character][ITEM_OFFSET + c.slot * ITEM_BYTES])}`,
                    `${c.character},${c.slot}`,
                  ),
              )),
        );
        return offer === 'poor'
          ? `${base} We can not help you, you do not have enough gold.`
          : offer.candidates.length === 0
            ? `${base} We cannot change any of your weapons.`
            : `${base} The Wizards improve a magical item for ${IMPROVEMENT_PRICE} gold: pick it and press Improve.`;
      }
      if (found.event === TRAINING_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, training: true });
        refreshSkills();
        return `${base} A trainer teaches skills: pick the character and the skill, then press Train.`;
      }
      if (found.event === ALCHEMIST_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, alchemist: true });
        const names = spellNamesNow();
        potionSelect.replaceChildren(
          ...POTION_SPELLS.map((spell, k) => new Option(`${names?.[spell] ?? `spell ${spell}`} (${POTION_PRICES[k]} copper)`, String(k))),
        );
        return `${base} The Proprietor rents out his equipment: pick a potion and press Brew.`;
      }
      if (found.event === THUGS_EVENT && walker && session.story[8] === 0) {
        setShop({ goods: [], at: { ...walker }, thugs: true });
        return `${base} The Party sees some thugs chasing a young girl: choose Help or Ignore, then press Thugs.`;
      }
      if (found.event === CARAVAN_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, caravan: true });
        return `${base} Some merchants with guards: choose Attack, Talk or Leave, then press Caravan.`;
      }
      if (found.event === MARKET_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, market: true });
        refreshSlots();
        return `${base} A caravan merchant buys items: pick the seller and the item, then Evaluate or Sell.`;
      }
      if (found.event === MONEYCHANGER_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, changer: true });
        return `${base} The Moneychanger charges ${MONEYCHANGER_FEE} copper: press Change money.`;
      }
      const goods = shopGoods(found.event);
      if (goods.length > 0 && walker) {
        setShop({ goods, at: { ...walker } });
        goodsSelect.replaceChildren(
          ...goods.map(
            (item) => new Option(`${itemAt(item)?.name ?? `item ${item}`} (${itemAt(item)?.value ?? '?'} copper)`, String(item)),
          ),
        );
        return `${base} A shop is open: pick the goods and press Buy.`;
      }
      if (found.event === OLD_MAN_EVENT && images.dos && walker) {
        const old = oldMan(images.dos.read('wc.exe'), session.clock.day, session.story);
        if (old.heard) return `${base} ${old.intro.join(' ')}`;
        setShop({ goods: [], at: { ...walker }, tale: old.story });
        return `${base} ${old.intro.join(' ')} Press Old man to stay and listen.`;
      }
      if (found.event === CROWD_EVENT && images.dos) return `${base} ${crowd(images.dos.read('wc.exe'), random).join(' ')}`;
      if (found.event === BONES_EVENT && images.dos) {
        const result = bones(session.records, session.story, images.dos.read('wc.exe'), random);
        showParty();
        if (!result.taken) return base;
        return `${base} Old weapons and equipment lie among the bones: the party takes ${result.found.length - result.left.length} items${result.left.length > 0 ? ` and leaves ${result.left.length} behind` : ''}.`;
      }
      if (found.event === TEMPLE_DOOR_EVENT && walker) {
        setShop({ goods: [], at: { ...walker }, door: true });
        return `${base} You are at the temple's magical front door: press Temple door and speak the guard word.`;
      }
      if (GATE_EVENTS.has(found.event) && walker) {
        setShop({ goods: [], at: { ...walker }, gate: found.event });
        return `${base} Before you lies a massive magic gate: press Magic gate and speak the word.`;
      }
      if (found.event === 3) {
        temple(session.records);
        showParty();
        return `${base} The party's power is restored.`;
      }
      return base;
    }
    const group = encounterGroups?.[found.group];
    if (startOutdoor(found.group)) return ' The battle is fought on the board.';
    if (session && group && itemEffects()) return beginFight(group);
    const names = group
      ? group.monsters.map((m, i) => `${data.monsters[m]?.name ?? `monster ${m}`} (about ${group.sizes[i]})`).join(', ')
      : '';
    return ` An encounter: group ${found.group}${names ? `: ${names}` : ''}.`;
  };
  const zoneAt = (position: Position): number => {
    const zone = data.encounters[position.map][position.y * GRID_SIZE + position.x];
    return encounterZones && zone < encounterZones.length ? zone : -1;
  };
  const encounterText = (position: Position): string => {
    const zone = zoneAt(position);
    if (!encounterRules || !encounterZones || counters.length === 0 || zone < 0) return '';
    const result = roll(encounterRules, counters, zone, false, random);
    if (!result.fired) return '';
    counters[zone] = result.counter;
    return describe(outcome(encounterZones[zone], false, random));
  };
  const searchText = (position: Position): string => {
    const zone = zoneAt(position);
    if (!encounterRules || !encounterZones || counters.length === 0 || zone < 0) return ' Nothing is found.';
    const result = search(encounterRules, counters, zone, false, encounterZones, random);
    counters[zone] = result.counter;
    return result.kind === 'nothing' ? ' Nothing is found.' : describe(result.outcome);
  };

  const dungeonText = (n: number): string => {
    const texts = data.dungeons[index].texts;
    return (texts.dos ?? Object.values(texts)[0])?.[n] ?? `(message ${n})`;
  };
  const runRoutine = (routine: number, type: number): string => {
    if (!delve) return '';
    delve.machine.events.length = 0;
    fightLines.length = 0;
    delve.machine.loadState(delve.raw, delve.settings);
    delve.machine.place(delve.x, delve.y, 0);
    if (session) {
      session.records.forEach((record, k) => delve?.machine.writeRecord(k, record));
      delve.machine.loadStory(session.story);
      delve.machine.loadCounters(session.counters);
    }
    try {
      delve.machine.run(routine, type, 0);
    } catch (error) {
      return error instanceof Error ? error.message : 'The routine failed.';
    }
    delve.raw = delve.machine.map();
    delve.settings = delve.machine.settings();
    if (delve.machine.events.some((event) => event.kind === 'save')) keepDungeon(index, delve.machine);
    if (session) {
      const machine = delve.machine;
      session.records = session.records.map((_, k) => machine.record(k));
      session.story = machine.story();
      session.counters = machine.counters();
    }
    const lines = delve.machine.events.flatMap((event): string[] => {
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
    checkEnd(delve.machine.events);
    if (pendingBattle) startTactical();
    if (delve.machine.events.some((event) => event.kind === 'leave' || event.kind === 'ending')) {
      delve = undefined;
      delveBox.checked = false;
      returnOutside();
    }
    autosave({
      left: delve === undefined,
      fought: fightLines.length > 0,
      saved: delve?.machine.events.some((event) => event.kind === 'save') ?? false,
    });
    return lines.join('\n');
  };

  const keepDungeon = (dungeon: number, machine: DungeonMachine) => {
    const file = images.dos?.read(`ddat${String.fromCharCode(97 + dungeon)}.src`);
    if (!session || !file) return;
    session.dungeons = keepChange(session.dungeons, dungeon, machine.map(), machine.settings(file.length));
  };

  const afterLoop = (snapshot: LoopSnapshot) => {
    if (!delve?.loop) return;
    const loop = delve.loop;
    const machine = delve.machine;
    const boardBefore = delve.board;
    const squareSaved = savesDungeon(delve.held, snapshot.events);
    delve.held = trackDungeon(delve.held, snapshot);
    index = followDungeon(delve.held, index);
    delve.x = snapshot.column;
    delve.y = snapshot.row;
    delve.raw = machine.map();
    delve.settings = loop.settings();
    if (session) {
      session.records = session.records.map((_, k) => machine.record(k));
      session.story = machine.story();
      session.counters = machine.counters();
    }
    delve.board = boardShown(delve.board, snapshot.events);
    if (robbedIn(snapshot.events)) delve.robbed = true;
    delve.log = foldLog(delve.log, snapshot.events, dungeonText);
    const fought = fightLines.length > 0 || (boardBefore && !delve.board);
    delve.log.push(...fightLines);
    fightLines.length = 0;
    delveLog.textContent = delve.log.join('\n');
    info.textContent = `${name()}, column ${snapshot.column + 1}, row ${snapshot.row + 1}, facing ${facingName(snapshot.facing)}.`;
    showParty();
    checkEnd(snapshot.events);
    if (pendingBattle) startTactical();
    const robbed = delve.robbed;
    const left = loop.finished || snapshot.events.some((event) => event.kind === 'leave' || event.kind === 'ending');
    let returned = false;
    if (left) {
      delve = undefined;
      delveBox.checked = false;
      returned = returnOutside();
    }
    apply();
    if (left && robbed) info.textContent = 'The characters are robbed and leave the dungeon.';
    else if (returned) info.textContent = 'The party leaves the dungeon and stands outside again.';
    autosave({ left: returned, fought, saved: squareSaved });
  };
  const pressLoop = (code: number) => {
    if (!delve?.loop) return;
    const machine = delve.machine;
    if (session) {
      session.records = session.records.map((record, k) => withPosition(record, machine.record(k)));
      session.records.forEach((record, k) => machine.writeRecord(k, record));
      machine.loadStory(session.story);
      machine.loadCounters(session.counters);
    }
    fightLines.length = 0;
    const held = delve.held;
    delve.loop.robbery = robbedBox.checked;
    const checking = shadowBox.checked ? shadow : undefined;
    checking?.begin(code);
    delve.loop.press(code);
    const snapshot = delve.loop.snapshot();
    live?.follow(snapshot);
    checking?.finish(snapshot);
    showShadow();
    showLive();
    if (savesDungeon(held, snapshot.events)) keepDungeon(held.dungeon, machine);
    afterLoop(snapshot);
  };

  setGameContext(() => {
    if (over) return gameContext({ kind: 'idle' });
    if (tactical || delve?.board) return gameContext({ kind: 'tactical' });
    if (delve?.loop && kind === 'dungeon' && !activeFight) return gameContext({ kind: 'dungeon', prompt: lastPromptLine(delve.log) });
    if (walker && !activeFight) return gameContext({ kind: 'walk' });
    return gameContext({ kind: 'idle' });
  });

  const hintSituation = (): HintSituation => {
    if (over) return { kind: 'over' };
    if (tactical || delve?.board) return { kind: 'tactical' };
    if (delve?.loop && kind === 'dungeon' && !activeFight) return { kind: 'dungeon', prompt: lastPromptLine(delve.log) };
    if (walker && !activeFight) return { kind: 'walk' };
    return { kind: 'idle' };
  };
  const showHint = () => {
    if (!playing) return;
    const text = keyHint(hintSituation());
    hint.textContent = text;
    hint.hidden = text === '';
  };

  const DIRECTIONS: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  };

  const handleKey = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLSelectElement) return;
    if (over) return;
    if (tactical) {
      const code = gameKey(event.key);
      if (code === undefined) return;
      event.preventDefault();
      try {
        tactical.press(code);
        drawTactical();
        if (tactical.finished) endTactical();
      } catch (error) {
        tactical = undefined;
        tacticalCanvas.hidden = true;
        info.textContent = error instanceof Error ? error.message : 'The battle stopped.';
      }
      return;
    }
    if (delve?.loop && kind === 'dungeon' && !activeFight && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const code = loopKey(event.key, delve.board);
      if (code === undefined) return;
      event.preventDefault();
      try {
        pressLoop(code);
      } catch (error) {
        info.textContent = error instanceof Error ? error.message : 'The dungeon loop stopped.';
      }
      return;
    }
    const way = DIRECTIONS[event.key];
    if (way && activeFight) {
      event.preventDefault();
      info.textContent = 'Finish the fight first.';
      return;
    }
    const extras = data.dungeons[index].extras.dos;
    if (delve && kind === 'dungeon' && way && extras) {
      event.preventDefault();
      const x = delve.x + way[0];
      const y = delve.y + way[1];
      if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) {
        info.textContent = 'You cannot go further.';
        return;
      }
      const tile = delve.raw[y * GRID_SIZE + x] & 0x3f;
      if (!canEnter(tile, false)) {
        info.textContent = `Blocked by tile ${tile}.`;
        return;
      }
      delve.x = x;
      delve.y = y;
      const found = enterSquare(delve.raw, extras, delve.settings, x, y);
      const routine = squareRoutine(extras, delve.settings, x, y, false);
      info.textContent = `${name()}, column ${x + 1}, row ${y + 1}: tile ${tile}.${found ? ' New ground is uncovered.' : ''}${routine === undefined ? '' : ` Square routine ${routine}.`}`;
      delveLog.textContent = routine === undefined ? '' : runRoutine(routine, extras.layers[0][y * GRID_SIZE + x]);
      draw();
      return;
    }
    if (walker && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      info.textContent = `${name()}, column ${walker.x + 1}, row ${walker.y + 1}.${searchText(walker)}`;
      return;
    }
    const direction = DIRECTIONS[event.key];
    if (walker && direction) {
      event.preventDefault();
      const result = step(data.maps, walker, direction[0], direction[1]);
      if (result.kind === 'moved') previous = walker;
      walker = result.position;
      if (session) session.position = { ...walker };
      index = walker.map;
      const tile = tileAt(data.maps, walker);
      info.textContent =
        result.kind === 'moved'
          ? `${name()}, column ${walker.x + 1}, row ${walker.y + 1}: tile ${tile}.${encounterText(walker)}`
          : result.kind === 'blocked'
            ? `Blocked by tile ${result.tile}.`
            : 'You cannot go further.';
      apply();
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      index = (index + (event.key === 'ArrowRight' ? 1 : count[kind] - 1)) % count[kind];
      source = 'default';
      apply();
    }
  };

  window.onkeydown = (event) => {
    handleKey(event);
    showHint();
  };

  const figureSets: Record<string, FigureTiles[]> = {
    character: characterTileSets(images),
    alternate: alternateTileSets(images),
  };
  const sheetCanvas = element('canvas', '', {
    width: String(SHEET_PIXELS),
    height: String(SHEET_PIXELS),
    'aria-label': 'The figure tiles',
  });
  const sheetContext = sheetCanvas.getContext('2d');
  if (!sheetContext) throw new Error('The browser cannot draw on a canvas');
  const sheetControls = element('div', '', { class: 'controls' });
  const figureSelect = element('select', '', { 'aria-label': 'Which figures' });
  figureSelect.append(
    element('option', 'Characters', { value: 'character' }),
    element('option', 'Alternate poses', { value: 'alternate' }),
  );
  const figureLookSelect = element('select', '', { 'aria-label': 'Figures from' });
  const drawSheet = () => {
    const sets = figureSets[figureSelect.value] ?? [];
    const chosen = sets[Number(figureLookSelect.value)];
    if (!chosen) return;
    const image = sheetContext.createImageData(SHEET_PIXELS, SHEET_PIXELS);
    image.data.set(renderSheet(chosen.set));
    sheetContext.putImageData(image, 0, 0);
  };
  const fillFigureLooks = () => {
    const sets = figureSets[figureSelect.value] ?? [];
    fill(
      figureLookSelect,
      sets.map((s, n): [string, string] => [String(n), s.label]),
      '0',
    );
    drawSheet();
  };
  figureSelect.addEventListener('change', fillFigureLooks);
  figureLookSelect.addEventListener('change', drawSheet);
  sheetControls.append(field('Figures', figureSelect), field('from', figureLookSelect));
  const sheetHeading = element('h2', 'Figures');
  const hasFigures = Object.values(figureSets).some((sets) => sets.length > 0);

  const titles = titlePictures(images);
  const titleHeading = element('h2', 'Title screen');
  const titleCanvas = element('canvas', '', {
    width: String(PICTURE_WIDTH),
    height: String(PICTURE_HEIGHT),
    'aria-label': 'The title screen',
  });
  const titleContext = titleCanvas.getContext('2d');
  if (!titleContext) throw new Error('The browser cannot draw on a canvas');
  const titleSelect = element('select', '', { 'aria-label': 'Title screen from' });
  fill(
    titleSelect,
    titles.map((t, n): [string, string] => [String(n), t.label]),
    '0',
  );
  const drawTitle = () => {
    const chosen = titles[Number(titleSelect.value)];
    if (!chosen) return;
    const image = titleContext.createImageData(PICTURE_WIDTH, PICTURE_HEIGHT);
    chosen.picture.pixels.forEach((colour, i) => {
      const [r, g, b] = chosen.picture.palette[colour];
      image.data.set([r, g, b, 255], i * 4);
    });
    titleContext.putImageData(image, 0, 0);
  };
  titleSelect.addEventListener('change', drawTitle);
  const titleControls = element('div', '', { class: 'controls' });
  titleControls.append(field('Title screen from', titleSelect));

  const rulesHeading = element('h2', 'Rules');
  const rulesSelect = element('select', '', { 'aria-label': 'Rules from' });
  fill(rulesSelect, [['default', 'Default'], ...data.versions.map((v): [string, string] => [v, VERSION_NAMES[v]])], 'default');
  const rulesControls = element('div', '', { class: 'controls' });
  rulesControls.append(field('Rules from', rulesSelect));
  const rulesTable = element('table', '', { class: 'rules' });
  const drawRules = () => {
    const from = rulesSelect.value === 'default' ? undefined : (rulesSelect.value as Version);
    const row = (cells: string[], tag: 'td' | 'th' = 'td') => {
      const tr = element('tr');
      tr.append(...cells.map((text) => element(tag, text)));
      return tr;
    };
    rulesTable.replaceChildren(
      row(['Monster', 'Stats'], 'th'),
      ...data.monsters.map((m) => row([m.name, [...monsterStats(m, from)].join(' ')])),
      row(['Item', 'Hands', 'Value', 'Category', 'Power'], 'th'),
      ...data.items.map((item) => {
        const r = itemRecord(item, from);
        return row([r.name, String(r.hands), String(r.value), String(r.category), String(r.power)]);
      }),
    );
  };
  rulesSelect.addEventListener('change', () => {
    creatureRulesFrom = rulesSelect.value as CreatureRules;
    itemTable = buildItemTable();
    drawRules();
    info.textContent = `Monster and item numbers now follow ${creatureRulesFrom === 'default' ? 'the default' : `the ${VERSION_NAMES[creatureRulesFrom]} version`}.`;
  });
  drawRules();

  const battleHeading = element('h2', 'Battle');
  const battleSelect = element('select', '', { 'aria-label': 'Encounter group' });
  const battleGroups = Object.values(data.encounterGroups)[0] ?? [];
  const effects = itemEffects();
  const startCharacters = (Object.values(data.startParty)[0]?.characters ?? []).filter((character) => character.record[31] > 0);
  fill(
    battleSelect,
    battleGroups.map((group, n): [string, string] => [
      String(n),
      `${n}: ${group.monsters
        .filter((m) => m !== 255)
        .map((m) => data.monsters[m]?.name ?? `monster ${m}`)
        .join(', ')}`,
    ]),
    '0',
  );
  const battleButton = element('button', 'Fight with the starting party', { type: 'button' });
  const battleLog = element('pre', effects ? '' : 'Battles need the weapon and armour data of one of the versions.');
  let activeFight: { fight: Fight; live: number[] } | undefined;
  const commandBox = element('div', '', { class: 'controls' });
  const commandRows: { slot: number; select: HTMLSelectElement; target: HTMLSelectElement }[] = [];
  const roundButton = element('button', 'Round', { type: 'button' });
  const spellName = (spell: number) => spellNamesNow()?.[spell] ?? `spell ${spell}`;
  const buildCommands = () => {
    commandBox.replaceChildren();
    commandRows.length = 0;
    if (!activeFight || !session) return;
    const { fight, live } = activeFight;
    fight.battle.party.forEach((fighter, slot) => {
      if (fighter.dead || fighter.down) return;
      const name = fightLabel(fight, slot);
      const select = element('select', '', { 'aria-label': `Command for ${name}` });
      select.append(new Option('Attack', 'attack'), new Option('Wait', 'wait'));
      magicSlots(session!.records[live[slot]]).forEach((magic) =>
        select.append(new Option(`Cast ${spellName(magic.spell)}`, String(magic.slot))),
      );
      castable(session!.records[live[slot]], spellRulesNow()).forEach((spell) =>
        select.append(new Option(`Magic ${spellName(spell)}`, `m${spell}`)),
      );
      const target = element('select', '', { 'aria-label': `Target of ${name}` });
      opponents(fight.battle, slot).forEach((foe) => target.append(new Option(fightLabel(fight, foe), String(foe))));
      commandRows.push({ slot, select, target });
      commandBox.append(field(name, select), field('at', target));
    });
    commandBox.append(roundButton);
  };
  const beginFight = (group: EncounterGroup): string => {
    if (!session || !itemEffects()) return '';
    const live = characters(session);
    const fight = startFight(
      live.map((k) => session!.records[k]),
      live.map((k) => partyNames[k] ?? `character ${k}`),
      group,
      monstersNow(),
      itemTable,
      random,
      false,
      live.map((k) => session!.poison[k]),
    );
    activeFight = { fight, live };
    battleLog.textContent = '';
    buildCommands();
    return ' A fight begins: choose a command for each character and press Round.';
  };
  roundButton.addEventListener('click', () => {
    if (!activeFight || !session) return;
    const { fight, live } = activeFight;
    const commands: Commands = (slot) => {
      const row = commandRows.find((entry) => entry.slot === slot);
      if (!row) return undefined;
      const target = row.target.value === '' ? undefined : Number(row.target.value);
      if (row.select.value === 'attack') return target === undefined ? { kind: 'attack' } : { kind: 'attack', target };
      if (row.select.value === 'wait') return { kind: 'wait' };
      if (row.select.value.startsWith('m')) {
        const spell = Number(row.select.value.slice(1));
        const tried = attemptSpell(session!.records[live[slot]], fight.battle.party[slot], spell, spellRulesNow(), random);
        if (tried === 'poor') return { kind: 'wait' };
        const fizzle = tried === 'fizzle';
        return target === undefined ? { kind: 'cast', spell, fizzle } : { kind: 'cast', spell, target, fizzle };
      }
      const spell = spendCharge(session!.records[live[slot]], Number(row.select.value));
      if (spell === undefined) return { kind: 'wait' };
      return target === undefined ? { kind: 'cast', spell } : { kind: 'cast', spell, target };
    };
    const lines = fightRound(fight, random, commands, spellNamesNow());
    const shown = [...(battleLog.textContent ? [battleLog.textContent] : []), ...lines];
    if (fight.outcome === 'going' && fight.rounds < MAX_ROUNDS) {
      battleLog.textContent = shown.join('\n');
      buildCommands();
      showParty();
      return;
    }
    const result = finishFight(fight, spellNamesNow());
    applyBattle(session, result.party);
    const loot = giveRewards(session.records, result.defeated);
    activeFight = undefined;
    buildCommands();
    showParty();
    battleLog.textContent = [...shown, ...loot].join('\n');
    info.textContent = `The fight is over: ${result.outcome === 'won' ? 'the party wins' : result.outcome === 'lost' || partyLost(session) ? 'the party is lost' : 'nobody wins'}.`;
  });
  battleButton.addEventListener('click', () => {
    const group = battleGroups[Number(battleSelect.value)];
    if (!effects || !group) return;
    const result = fightGroup(
      startCharacters.map((character) => character.record),
      startCharacters.map((character) => character.name),
      group,
      monstersNow(),
      itemTable,
      random,
    );
    battleLog.textContent = [
      ...result.lines,
      result.outcome === 'won' ? 'The party wins.' : result.outcome === 'lost' ? 'The party is lost.' : 'The fight goes on.',
    ].join('\n');
  });
  const resumeInside = (dungeon: number): boolean => {
    if (!session || !images.dos) return false;
    outside = { ...session.position };
    kind = 'dungeon';
    index = dungeon;
    delveBox.checked = true;
    startDelve(true, resumeEntry(session.records));
    if (delve) return true;
    kind = 'outdoor';
    index = outside.map;
    delveBox.checked = false;
    outside = undefined;
    return false;
  };
  const saveButton = element('button', 'Save game', { type: 'button' });
  const loadButton = element('button', 'Load game', { type: 'button' });
  const saveBlocked = (): boolean =>
    delve !== undefined && (delve.held.loading || tactical !== undefined || delve.board || activeFight !== undefined);
  const storeSave = (): string => {
    if (!session) return 'There is no game to save.';
    const size = Object.values(data.startParty)[0]?.characters[0]?.record.length;
    const before = session.inside;
    if (delve?.loop) {
      keepDungeon(delve.held.dungeon, delve.machine);
      session.inside = delve.held.dungeon;
    } else session.inside = undefined;
    session.rules = {
      creatures: creatureRulesFrom,
      battle: battleRulesFrom,
      robbed: robbedBox.checked,
      inline: inlineWanted,
      routines: routinesWanted,
      quick: quickWanted,
      board: boardWanted,
    };
    try {
      const text = save(session);
      if (size) load(text, size);
      localStorage.setItem('wizards-crown-save', text);
    } catch {
      session.inside = before;
      return 'The game could not be saved.';
    }
    return 'Game saved.';
  };
  const autosave = (triggers: { left: boolean; fought: boolean; saved: boolean }) => {
    if (!autosaveDue({ playing, over: over !== undefined, busy: saveBlocked(), ...triggers })) return;
    const message = storeSave();
    if (message !== 'Game saved.') info.textContent = message;
  };
  saveButton.addEventListener('click', () => {
    if (!session) return;
    if (saveBlocked()) {
      info.textContent = 'The game cannot be saved in the middle of a fight or while a dungeon is loading.';
      return;
    }
    info.textContent = storeSave();
  });
  loadButton.addEventListener('click', () => {
    const fromFile = pendingImport;
    pendingImport = undefined;
    const text = fromFile ?? localStorage.getItem('wizards-crown-save');
    const size = Object.values(data.startParty)[0]?.characters[0]?.record.length;
    if (!text || !size) {
      info.textContent = 'There is no saved game.';
      return;
    }
    try {
      session = load(text, size);
    } catch (error) {
      info.textContent = fromFile
        ? `That file is not a saved game, so your saved game was kept (${error instanceof Error ? error.message : 'it could not be read'}).`
        : error instanceof Error
          ? error.message
          : 'The saved game could not be read.';
      return;
    }
    if (fromFile) localStorage.setItem('wizards-crown-save', fromFile);
    creatureRulesFrom =
      session.rules.creatures === 'default' || data.versions.includes(session.rules.creatures) ? session.rules.creatures : 'default';
    if (rulesAvailable.includes(session.rules.battle)) battleRulesFrom = session.rules.battle;
    rulesSelect.value = creatureRulesFrom;
    robbedBox.checked = session.rules.robbed;
    inlineWanted = session.rules.inline;
    inlineBox.checked = inlineWanted && images.dos !== undefined;
    routinesWanted = session.rules.routines;
    routinesBox.checked = routinesWanted && images.dos !== undefined;
    if (live) live.enabled = routinesBox.checked;
    quickWanted = session.rules.quick;
    quickBox.checked = quickWanted && images.dos !== undefined;
    if (fights) fights.enabled = quickBox.checked;
    boardWanted = session.rules.board;
    boardBox.checked = boardWanted && images.dos !== undefined;
    if (boardFights) boardFights.enabled = boardBox.checked;
    else attachBoard?.();
    battleRulesSelect.value = battleRulesFrom;
    itemTable = buildItemTable();
    drawRules();
    walkBox.checked = true;
    kind = 'outdoor';
    source = 'default';
    walker = session.position;
    counters = session.counters;
    index = walker.map;
    showParty();
    info.textContent = 'Game loaded.';
    apply();
    if (session.inside !== undefined) {
      const dungeon = session.inside;
      info.textContent = resumeInside(dungeon)
        ? `Game loaded. The party is back in dungeon ${String.fromCharCode(65 + dungeon)}.`
        : 'Game loaded, but the dungeon cannot be entered with the files at hand, so the party stands outside.';
    }
  });
  controls.append(saveButton, loadButton);
  const healerSelect = element('select', '', { 'aria-label': 'First aid given by' });
  const patientSelect = element('select', '', { 'aria-label': 'First aid given to' });
  partyNames.forEach((name, k) => {
    healerSelect.append(new Option(name, String(k)));
    patientSelect.append(new Option(name, String(k)));
  });
  const aidButton = element('button', 'First aid', { type: 'button' });
  aidButton.addEventListener('click', () => {
    if (!session) {
      info.textContent = 'First aid needs a running game: switch on Walk first.';
      return;
    }
    const healer = session.records[Number(healerSelect.value)];
    const patient = session.records[Number(patientSelect.value)];
    if (!healer || !patient) return;
    const result = firstAid(healer, patient, (item) => itemAt(item)?.category ?? 0, random);
    showParty();
    info.textContent =
      result.kind === 'noSkill'
        ? 'You have no skill at firstaid.'
        : result.kind === 'noBandages'
          ? 'You have no bandages.'
          : `The wounds are bound (${result.amount}).${result.usedUp ? ' Some bandages have been used up.' : ''}`;
  });
  const prayerSelect = element('select', '', { 'aria-label': 'Prayer' });
  PRAYER_NAMES.forEach((prayerName, k) => prayerSelect.append(new Option(prayerName, String(k))));
  const prayButton = element('button', 'Pray', { type: 'button' });
  prayButton.addEventListener('click', () => {
    if (!session) {
      info.textContent = 'Prayer needs a running game: switch on Walk first.';
      return;
    }
    const healer = session.records[Number(healerSelect.value)];
    const patient = session.records[Number(patientSelect.value)];
    if (!healer || !patient) return;
    const result = pray(healer, patient, Number(prayerSelect.value));
    showParty();
    info.textContent = result.kind === 'unable' ? 'Unable to pray.' : `The prayer is answered (power ${result.cost}).`;
  });
  const cureButton = element('button', 'Cure poison', { type: 'button' });
  cureButton.addEventListener('click', () => {
    if (!session) {
      info.textContent = 'Curing poison needs a running game: switch on Walk first.';
      return;
    }
    const healer = session.records[Number(healerSelect.value)];
    const patient = Number(patientSelect.value);
    if (!healer || !session.poison[patient]) return;
    const result = curePoison(session.poison[patient], skillValue(healer, TREAT_POISON_SKILL), random);
    info.textContent = `${partyNames[patient] ?? `character ${patient}`}${result === 'cured' ? ' is unpoisoned.' : ' is still poisoned.'}`;
  });
  const goodsSelect = element('select', '', { 'aria-label': 'Goods' });
  const buyButton = element('button', 'Buy', { type: 'button' });
  buyButton.addEventListener('click', () => {
    if (!session || !walker || !shop || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no shop here.';
      return;
    }
    const buyer = session.records[Number(patientSelect.value)];
    const item = Number(goodsSelect.value);
    const goods = itemAt(item);
    if (!buyer || !goods) return;
    info.textContent = buy(buyer, item, goods.hands, goods.value)
      ? `${partyNames[Number(patientSelect.value)] ?? 'The buyer'} buys ${goods.name} for ${goods.value} copper.`
      : 'The buyer cannot pay, or has no room to carry it.';
    showParty();
  });
  const changeButton = element('button', 'Change money', { type: 'button' });
  changeButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.changer || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no Moneychanger here.';
      return;
    }
    const customer = session.records[Number(patientSelect.value)];
    if (!customer) return;
    info.textContent = changeMoney(customer) ? 'The coins are changed up.' : 'The Moneychanger wants his fee.';
    showParty();
  });
  const slotSelect = element('select', '', { 'aria-label': 'Item to sell' });
  const itemLabel = (item: number) => itemAt(item)?.name ?? `item ${item}`;
  const refreshSlots = () => {
    const record = session?.records[Number(patientSelect.value)];
    slotSelect.replaceChildren(
      ...(record ? carriedSlots(record, itemLabel) : []).map((entry) => new Option(entry.label, String(entry.slot))),
    );
  };
  patientSelect.addEventListener('change', refreshSlots);
  const merchant = (): { prices: Prices; seller: number; slot: number } | undefined => {
    const spells = data.spellPrices[battleRulesFrom] ?? data.spellPrices.dos;
    if (!session || !walker || !shop?.market || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y || !spells) {
      info.textContent = 'There is no merchant here, or the DOS program is missing.';
      return undefined;
    }
    return {
      prices: { items: data.items.map((_, k) => itemAt(k)?.value ?? 0), spells },
      seller: Number(patientSelect.value),
      slot: Number(slotSelect.value),
    };
  };
  const evaluateButton = element('button', 'Evaluate', { type: 'button' });
  evaluateButton.addEventListener('click', () => {
    const offer = merchant();
    const record = offer && session?.records[offer.seller];
    if (!offer || !session || !record || slotSelect.value === '') return;
    const at = ITEM_OFFSET + offer.slot * ITEM_BYTES;
    info.textContent = `The merchant offers ${sellValue(record.subarray(at, at + ITEM_BYTES), offer.prices, haggleFactor(session.records), session.story[MARKET_PENALTY])} copper.`;
  });
  const sellButton = element('button', 'Sell', { type: 'button' });
  sellButton.addEventListener('click', () => {
    const offer = merchant();
    if (!offer || !session || slotSelect.value === '') return;
    const price = sellItem(session.records, offer.seller, offer.slot, offer.prices, session.story[MARKET_PENALTY]);
    info.textContent = price === undefined ? 'There is nothing to sell there.' : `Sold for ${price} copper.`;
    showParty();
    refreshSlots();
  });
  const potionSelect = element('select', '', { 'aria-label': 'Potion' });
  const brewButton = element('button', 'Brew', { type: 'button' });
  brewButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.alchemist || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no alchemist here.';
      return;
    }
    const maker = session.records[Number(patientSelect.value)];
    if (!maker || potionSelect.value === '') return;
    const result = brew(maker, Number(potionSelect.value), random);
    info.textContent =
      result.kind === 'noSkill'
        ? 'I will not rent my equipment to those without the proper skills.'
        : result.kind === 'full'
          ? 'You are carrying too many items.'
          : result.kind === 'poor'
            ? 'Not enough money for the ingredients.'
            : result.kind === 'failed'
              ? 'The potion is a failure.'
              : `The potion is a success: a vial of ${spellNamesNow()?.[result.spell] ?? `spell ${result.spell}`}.`;
    showParty();
    refreshSlots();
  });
  const skillSelect = element('select', '', { 'aria-label': 'Skill to train' });
  const refreshSkills = () => {
    const skills = data.skills[battleRulesFrom] ?? data.skills.dos;
    const record = session?.records[Number(patientSelect.value)];
    skillSelect.replaceChildren(
      ...(skills && record
        ? skills.names.flatMap((skillName, k) =>
            canTrain(record, k)
              ? [new Option(`${skillName} ${record[SKILL_OFFSET + k]} (${trainingPrice(record, k, skills.costs)} copper)`, String(k))]
              : [],
          )
        : []),
    );
  };
  patientSelect.addEventListener('change', refreshSkills);
  const trainButton = element('button', 'Train', { type: 'button' });
  trainButton.addEventListener('click', () => {
    const skills = data.skills[battleRulesFrom] ?? data.skills.dos;
    if (
      !session ||
      !walker ||
      !shop?.training ||
      shop.at.map !== walker.map ||
      shop.at.x !== walker.x ||
      shop.at.y !== walker.y ||
      !skills
    ) {
      info.textContent = 'There is no trainer here, or the DOS program is missing.';
      return;
    }
    const pupil = session.records[Number(patientSelect.value)];
    if (!pupil || skillSelect.value === '') return;
    const result = train(pupil, Number(skillSelect.value), skills.costs);
    info.textContent =
      result === 'trained'
        ? 'The skill improves by one.'
        : result === 'poor'
          ? 'Not enough money to buy it.'
          : 'That skill cannot be trained.';
    showParty();
    refreshSkills();
  });
  const wizardSelect = element('select', '', { 'aria-label': 'Item to improve' });
  const improveButton = element('button', 'Improve', { type: 'button' });
  improveButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.wizard || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no Wizard shop here.';
      return;
    }
    const offer = wizardOffer(session.records);
    const [character, slot] = wizardSelect.value.split(',').map(Number);
    if (offer === 'poor' || character === undefined || slot === undefined) {
      info.textContent = 'We can not help you, you do not have enough gold.';
      return;
    }
    const improved = improve(session.records, offer, { character, slot });
    if (improved) addDays(session.clock, 1);
    info.textContent = improved ? 'The Wizards return the improved weapon.' : 'That item cannot be improved.';
    showParty();
    wizardSelect.replaceChildren();
  });
  const leaveButton = element('button', 'Leave camp', { type: 'button' });
  leaveButton.addEventListener('click', () => {
    if (!session) {
      info.textContent = 'Leaving camp needs a running game: switch on Walk first.';
      return;
    }
    const current = session;
    const hurt = characterIndexes(current.records).filter((k) => leaveCamp(current.records[k], current.poison[k]));
    showParty();
    info.textContent =
      hurt.length === 0
        ? 'The party breaks camp.'
        : `The party breaks camp. Look at: ${hurt.map((k) => partyNames[k] ?? `character ${k}`).join(', ')}.`;
  });
  const caravanSelect = element('select', '', { 'aria-label': 'Caravan choice' });
  (['attack', 'talk', 'leave'] as const).forEach((choice) => caravanSelect.append(new Option(choice, choice)));
  const caravanButton = element('button', 'Caravan', { type: 'button' });
  caravanButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.caravan || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no caravan here.';
      return;
    }
    const result = caravan(caravanSelect.value as CaravanChoice, session.story, random);
    const fight = result.kind === 'fight' ? describe({ kind: 'group', group: result.group }) : '';
    info.textContent = [...result.lines, fight.trim()].filter((line) => line !== '').join(' ');
    showParty();
  });
  const thugsSelect = element('select', '', { 'aria-label': 'Thugs choice' });
  (['help', 'ignore'] as const).forEach((choice) => thugsSelect.append(new Option(choice, choice)));
  const thugsButton = element('button', 'Thugs', { type: 'button' });
  thugsButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.thugs || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There are no thugs here.';
      return;
    }
    const result = thugs(thugsSelect.value as ThugsChoice, session.story);
    setShop(undefined);
    const fight = result.kind === 'fight' ? describe({ kind: 'group', group: result.group }) : '';
    const lines = result.kind === 'fight' ? result.lines : [];
    info.textContent = [...lines, fight.trim()].filter((line) => line !== '').join(' ');
    showParty();
  });
  const taleButton = element('button', 'Old man', { type: 'button' });
  taleButton.addEventListener('click', () => {
    if (!walker || !shop?.tale || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no old man here.';
      return;
    }
    info.textContent = shop.tale.join(' ');
    setShop(undefined);
  });
  const gateButton = element('button', 'Magic gate', { type: 'button' });
  gateButton.addEventListener('click', () => {
    if (!session || !walker || shop?.gate === undefined || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no magic gate here.';
      return;
    }
    if (!hasGateKey(session.records)) {
      if (previous) walker = previous;
      setShop(undefined);
      info.textContent = 'None of your items can open the lock. The party steps back.';
      apply();
      return;
    }
    const spoken = window.prompt('As you turn your key you say ?') ?? '';
    info.textContent = gateOpens(shop.gate, spoken) ? 'The Gate opens.' : 'The Gate remains closed.';
  });
  const doorButton = element('button', 'Temple door', { type: 'button' });
  doorButton.addEventListener('click', () => {
    if (!session || !walker || !shop?.door || shop.at.map !== walker.map || shop.at.x !== walker.x || shop.at.y !== walker.y) {
      info.textContent = 'There is no temple door here.';
      return;
    }
    const spoken = window.prompt('Guard word ?') ?? '';
    if (!templeOpens(spoken)) {
      info.textContent = 'The door stays shut.';
      return;
    }
    restInTemple(session.records);
    addHours(session.clock, 1);
    info.textContent = 'You are in the Temple. You spend an hour resting and meditating ...';
    showParty();
  });
  const battleRulesSelect = element('select', '', { 'aria-label': 'Battle rules from' });
  rulesAvailable.forEach((version) => battleRulesSelect.append(new Option(VERSION_NAMES[version], version)));
  battleRulesSelect.addEventListener('change', () => {
    battleRulesFrom = battleRulesSelect.value as Version;
    itemTable = buildItemTable();
    info.textContent = `Weapon, armour and spell rules now follow the ${VERSION_NAMES[battleRulesFrom]} version.`;
  });
  if (rulesAvailable.length > 1) controls.append(field('Battle rules from', battleRulesSelect));
  controls.append(
    doorButton,
    gateButton,
    taleButton,
    field('Thugs', thugsSelect),
    thugsButton,
    field('Caravan', caravanSelect),
    caravanButton,
    field('Healer', healerSelect),
    field('Patient', patientSelect),
    aidButton,
    field('Prayer', prayerSelect),
    prayButton,
    cureButton,
    leaveButton,
  );
  const battleControls = element('div', '', { class: 'controls' });
  battleControls.append(field('Group', battleSelect), battleButton);

  const unavailable = unavailableLoops(data, images);
  const unavailableList = element('ul', '', { role: 'status' });
  for (const line of unavailable) unavailableList.append(element('li', line));
  const extras: HTMLElement[] = [rulesHeading, rulesControls, rulesTable, battleHeading, battleControls, commandBox, battleLog];
  if (hasFigures) extras.push(sheetHeading, sheetControls, sheetCanvas);
  if (titles.length > 0) extras.push(titleHeading, titleControls, titleCanvas);
  const options = element('details');
  options.append(element('summary', 'Viewer and options'), controls, ...extras);
  const back = element('button', 'Title', { type: 'button' });
  back.addEventListener('click', () => onTitle?.());
  endTitle.addEventListener('click', () => onTitle?.());
  endContinue.addEventListener('click', () => {
    const before = session;
    delve = undefined;
    delveBox.checked = false;
    tactical = undefined;
    tacticalCanvas.hidden = true;
    activeFight = undefined;
    loadButton.click();
    if (session === before) return;
    over = undefined;
    endPanel.hidden = true;
  });
  const servicePanel = element('div', '', { class: 'panel' });
  if (playing) {
    const section = (key: ServiceKey | undefined, ...nodes: Node[]) => {
      const box = element('div', '', { class: 'controls' });
      box.append(...nodes);
      if (key) {
        box.style.display = 'none';
        serviceSections.set(key, box);
      }
      servicePanel.append(box);
    };
    section(
      undefined,
      field('Healer', healerSelect),
      field('Patient', patientSelect),
      aidButton,
      field('Prayer', prayerSelect),
      prayButton,
      cureButton,
      leaveButton,
    );
    section('shop', field('Goods', goodsSelect), buyButton);
    section('changer', changeButton);
    section('market', field('Item to sell', slotSelect), evaluateButton, sellButton);
    section('alchemist', field('Potion', potionSelect), brewButton);
    section('training', field('Skill to train', skillSelect), trainButton);
    section('wizard', field('Item to improve', wizardSelect), improveButton);
    section('caravan', field('Caravan', caravanSelect), caravanButton);
    section('thugs', field('Thugs', thugsSelect), thugsButton);
    section('door', doorButton);
    section('gate', gateButton);
    section('tale', taleButton);
  }
  if (playing) {
    root.append(
      ...(unavailable.length > 0 ? [unavailableList] : []),
      back,
      endPanel,
      canvas,
      tacticalCanvas,
      hint,
      info,
      servicePanel,
      delvePanel,
      partyBox,
      options,
    );
  } else {
    root.append(
      heading,
      ...(unavailable.length > 0 ? [unavailableList] : []),
      versions,
      controls,
      canvas,
      tacticalCanvas,
      info,
      delvePanel,
      partyBox,
    );
    root.append(...extras);
  }
  apply();
  if (mode === 'new') {
    walkBox.checked = true;
    walkBox.dispatchEvent(new Event('change'));
  } else if (mode === 'continue') {
    loadButton.click();
  }
  if (hasFigures) fillFigureLooks();
  if (titles.length > 0) drawTitle();
}
