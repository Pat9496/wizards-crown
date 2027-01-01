import { unavailableLoops } from '../data/availability.ts';
import { AtariStDisk } from '../data/atariSt.ts';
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
import { withMonsterStats } from '../game/monsterFiles.ts';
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
import { timeWord } from '../game/dungeon/camp.ts';
import { dungeonTexts, installDungeonTexts } from '../game/dungeon/texts.ts';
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
import { characterIndexes, newSession, type CreatureRules } from '../game/session.ts';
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
import { createPlayState } from './playState.ts';
import { createFightPanel } from './fightPanel.ts';
import { element, field } from './dom.ts';
import { createTacticalView } from './tacticalView.ts';
import { createExplore } from './exploreView.ts';
import { saveBlocked as saveBlockedBy, saveGame } from './saveGame.ts';
import { createLoader } from './loadGame.ts';
import { createRulesState, snapshotRules } from './rulesState.ts';
import { createWalkState, type Kind } from './walkState.ts';
import { engineStatus } from './liveStatus.ts';
import { DungeonMachine, type Event as MachineEvent } from '../game/dungeonMachine.ts';
import { SCREEN_HEIGHT, SCREEN_WIDTH, TacticalBattle } from '../game/tacticalBattle.ts';
import { fighterCommands, readFighters } from '../game/fightView.ts';
import { endState, loopKey, autosaveDue, type EndState } from './dungeonExplore.ts';
import { gameContext, lastPromptLine, WALK_COMMANDS } from './gamepad.ts';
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
import { createStageView } from './stageView.ts';
import { dungeonHitTest, fightHitTest, frameCoordinates, hitTest } from './frameInput.ts';
import {
  actingSlot,
  fightFigures,
  fightSlots,
  fightText,
  helpLabel,
  orderKeys,
  orderLabel,
  parseFightLabels,
  recordName,
  statusLines,
} from './fightFrame.ts';
import { canvasVisibility, lookAt } from './frameLook.ts';
import { directionKey, dungeonSlots, dungeonStatusLines, parseDungeonLabels } from './dungeonCommands.ts';
import { partyFigures, pickFigures, renderDungeonWindow } from './dungeonWindow.ts';
import { frameOf, stateOf } from './dungeonShadow.ts';
import { clockStatus } from './statusLine.ts';
import {
  commandSlots,
  composeFrame,
  type DungeonSlot,
  type FightSlot,
  FRAME_HEIGHT,
  FRAME_WIDTH,
  INK,
  renderWindow,
  WINDOW_COLUMNS,
  WINDOW_ROWS,
  windowOrigin,
} from './outdoorFrame.ts';
import { MAP_PIXELS, renderMap, renderSheet, SHEET_PIXELS } from './render.ts';

const MESSAGE_HISTORY = 20;

const VERSION_NAMES: Record<Version, string> = { dos: 'DOS', 'atari-st': 'Atari ST', c64: 'Commodore 64' };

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
  if (playing && images.dos?.exists('wc.exe')) installDungeonTexts(images.dos.read('wc.exe'));
  const walkSlots = commandSlots(WALK_COMMANDS);
  const looks: Record<Kind, MapTiles[]> = {
    outdoor: outdoorTileSets(images),
    dungeon: dungeonTileSets(images),
  };
  for (const kind of ['outdoor', 'dungeon'] as const) if (looks[kind].length === 0) looks[kind] = [plainTiles()];
  const count: Record<Kind, number> = { outdoor: MAP_COUNT, dungeon: DUNGEON_COUNT };
  let look = 0;
  let zones = false;
  let marks = false;
  const fightLines: string[] = [];
  const rules = createRulesState(defaultBattleRules(data));
  const play = createPlayState();
  const walk = createWalkState();
  const boxes = {
    walk: element('input', '', { type: 'checkbox' }),
    delve: element('input', '', { type: 'checkbox' }),
    tactical: element('input', '', { type: 'checkbox' }),
    inline: element('input', '', { type: 'checkbox' }),
    routines: element('input', '', { type: 'checkbox' }),
    quick: element('input', '', { type: 'checkbox' }),
    board: element('input', '', { type: 'checkbox' }),
    robbed: element('input', '', { type: 'checkbox' }),
  };

  root.replaceChildren();
  const heading = element('h1', "Wizard's Crown");
  const versions = element('p', `Versions included: ${data.versions.map((v) => VERSION_NAMES[v]).join(', ')}.`);
  const canvas = element('canvas', '', { width: String(MAP_PIXELS), height: String(MAP_PIXELS), 'aria-label': 'The map' });
  const info = element('p', 'Move over the map to read a square.', { 'aria-live': 'polite', class: 'panel' });
  const frameCanvas = element('canvas', '', {
    width: String(FRAME_WIDTH),
    height: String(FRAME_HEIGHT),
    class: 'frame',
    'aria-label': 'The game screen',
  });
  frameCanvas.hidden = true;
  const stageHooks = { repaint: () => {} };
  const frameContext = frameCanvas.getContext('2d');
  if (!frameContext) throw new Error('The browser cannot draw on a canvas');
  const messages: string[] = [];
  const hint = element('p', '', { class: 'hint' });
  hint.hidden = true;
  const controls = element('div', '', { class: 'controls' });
  const context = canvas.getContext('2d');
  if (!context) throw new Error('The browser cannot draw on a canvas');

  const name = (): string => (walk.kind === 'outdoor' ? `Map ${play.index + 1}` : `Dungeon ${String.fromCharCode(65 + play.index)}`);
  const current = (): MapData => {
    if (walk.kind === 'outdoor') return data.maps[play.index];
    const dungeon = data.dungeons[play.index];
    return (walk.source !== 'default' && dungeon.variants[walk.source]) || dungeon.map;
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
      Array.from({ length: count[walk.kind] }, (_, n): [string, string] => [
        String(n),
        walk.kind === 'outdoor' ? `Map ${n + 1}` : `Dungeon ${String.fromCharCode(65 + n)}`,
      ]),
      String(play.index),
    );
    fill(
      lookSelect,
      looks[walk.kind].map((tiles, n): [string, string] => [String(n), tiles.label]),
      String(look),
    );
    const variants = walk.kind === 'dungeon' ? Object.keys(data.dungeons[play.index].variants) : [];
    sourceBox.hidden = variants.length < 2;
    fill(sourceSelect, [['default', 'Default'], ...variants.map((v): [string, string] => [v, VERSION_NAMES[v as Version]])], walk.source);
    zoneLabel.hidden = walk.kind !== 'outdoor';
  };

  let dungeonColumn: DungeonSlot[] = [];
  let labelCache: string[] | undefined;
  let figureCache: FigureTiles[] | undefined;
  let fightColumn: FightSlot[] = [];
  let textxCache: Uint8Array | undefined;
  const textx = (): Uint8Array => {
    if (textxCache) return textxCache;
    try {
      textxCache = images.data ? new AtariStDisk(images.data).read('WIZARD.DAT/TEXTX.DAT') : new Uint8Array();
    } catch {
      textxCache = new Uint8Array();
    }
    return textxCache;
  };
  const dungeonLabels = (): string[] => (labelCache ??= parseDungeonLabels(textx()));
  const fightMachine = (): DungeonMachine | undefined => {
    if (!playing) return undefined;
    if (play.tactical) return play.tactical.phase === 'fight' ? play.tactical.machine : undefined;
    const delve = play.delve;
    return delve?.loop && delve.board && walk.kind === 'dungeon' && play.session ? delve.loop.machine : undefined;
  };
  const showFrame = (painted: boolean) => {
    const visible = canvasVisibility(painted);
    frameCanvas.hidden = visible.frameHidden;
    canvas.hidden = visible.plainHidden;
  };
  const paintFightFrame = (fighting: DungeonMachine): boolean => {
    const tiles = lookAt(looks.dungeon, look);
    if (!tiles) return false;
    const fighters = readFighters(fighting.cpu);
    const records = Array.from({ length: 8 }, (_, k) => fighting.record(k));
    const words = dungeonTexts.fight;
    const text = fightText(fighting.events, words.injury);
    const slot = actingSlot(text.name, records.map(recordName));
    const acting = slot === undefined ? undefined : fighters.find((fighter) => fighter.index === slot);
    const centre = acting ?? fighters.find((fighter) => fighter.index < 8) ?? { x: play.delve?.x ?? 0, y: play.delve?.y ?? 0 };
    const figures = fightFigures(fighters, slot);
    const origin = { x: windowOrigin(centre.x, WINDOW_COLUMNS, GRID_SIZE - 1), y: windowOrigin(centre.y, WINDOW_ROWS, GRID_SIZE - 1) };
    figureCache ??= characterTileSets(images);
    const available = slot === undefined ? undefined : new Set(fighterCommands(fighting.cpu, slot));
    fightColumn = fightSlots(parseFightLabels(textx()), available);
    const lines = text.name === undefined ? text.lines : statusLines(text.name, acting, words);
    const image = frameContext.createImageData(FRAME_WIDTH, FRAME_HEIGHT);
    image.data.set(
      composeFrame(
        renderDungeonWindow(fighting.map(), tiles, origin, figures, pickFigures(figureCache, tiles), GRID_SIZE),
        lines,
        [0, 0, 0],
        INK,
        {
          fight: fightColumn,
          textRows: 4,
          helpLabel: helpLabel(words),
          ...(text.name === undefined ? {} : { typeOrder: orderKeys(available), typeOrderLabel: orderLabel(words) }),
        },
      ),
    );
    frameContext.putImageData(image, 0, 0);
    return true;
  };
  const dungeonFramed = (): boolean => {
    const delve = play.delve;
    return playing && delve?.loop !== undefined && !delve.board && walk.kind === 'dungeon' && play.session !== undefined;
  };
  const paintDungeonFrame = (): boolean => {
    const delve = play.delve;
    const session = play.session;
    const extras = data.dungeons[play.index].extras.dos;
    const tiles = lookAt(looks.dungeon, look);
    if (!delve?.loop || !session || !extras || !tiles) return false;
    const frame = frameOf(delve.loop, session.records.length);
    const state = stateOf(frame, play.index, extras, undefined);
    const figures = partyFigures(state.records, state.active);
    const leader = figures[figures.length - 1] ?? { x: delve.x, y: delve.y };
    const origin = { x: windowOrigin(leader.x, WINDOW_COLUMNS, GRID_SIZE - 1), y: windowOrigin(leader.y, WINDOW_ROWS, GRID_SIZE - 1) };
    figureCache ??= characterTileSets(images);
    dungeonColumn = dungeonSlots(state, dungeonLabels());
    const lines = delve.log.length > 0 ? delve.log : dungeonStatusLines(state);
    const image = frameContext.createImageData(FRAME_WIDTH, FRAME_HEIGHT);
    image.data.set(
      composeFrame(
        renderDungeonWindow(delve.raw, tiles, origin, figures, pickFigures(figureCache, tiles), GRID_SIZE),
        lines,
        [0, 0, 0],
        INK,
        { dungeon: dungeonColumn },
      ),
    );
    frameContext.putImageData(image, 0, 0);
    return true;
  };

  const paintFrame = () => {
    const fighting = fightMachine();
    if (fighting) {
      showFrame(paintFightFrame(fighting));
      stageHooks.repaint();
      return;
    }
    if (dungeonFramed()) {
      showFrame(paintDungeonFrame());
      stageHooks.repaint();
      return;
    }
    const party = walk.walker;
    const framed = playing && walk.kind === 'outdoor' && party !== undefined && party.map === play.index && play.delve === undefined;
    frameCanvas.hidden = !framed;
    canvas.hidden = framed;
    if (!framed || !party) {
      stageHooks.repaint();
      return;
    }
    const tiles = looks[walk.kind][look];
    const origin = { x: windowOrigin(party.x, WINDOW_COLUMNS, GRID_SIZE - 1), y: windowOrigin(party.y, WINDOW_ROWS, GRID_SIZE - 1) };
    const image = frameContext.createImageData(FRAME_WIDTH, FRAME_HEIGHT);
    image.data.set(
      composeFrame(renderWindow(current(), tiles, origin, party, GRID_SIZE), messages, tiles.set.palette[0], INK, {
        commands: walkSlots,
        status: play.session ? clockStatus(play.session.clock, timeWord) : {},
      }),
    );
    frameContext.putImageData(image, 0, 0);
    stageHooks.repaint();
  };

  const draw = () => {
    const shown = play.delve && walk.kind === 'dungeon' ? { ...current(), tiles: play.delve.raw.map((value) => value & 0x7f) } : current();
    const rgba = renderMap(shown, looks[walk.kind][look], {
      encounters: walk.kind === 'outdoor' && zones ? data.encounters[play.index] : undefined,
      marks,
    });
    const image = context.createImageData(MAP_PIXELS, MAP_PIXELS);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
    if (walk.walker && walk.walker.map === play.index && walk.kind === 'outdoor') {
      const size = MAP_PIXELS / GRID_SIZE;
      context.lineWidth = 2;
      context.strokeStyle = '#ffff00';
      context.strokeRect(walk.walker.x * size + 1, walk.walker.y * size + 1, size - 2, size - 2);
    }
    if (play.delve && walk.kind === 'dungeon') {
      const size = MAP_PIXELS / GRID_SIZE;
      context.lineWidth = 2;
      context.strokeStyle = '#ffff00';
      context.strokeRect(play.delve.x * size + 1, play.delve.y * size + 1, size - 2, size - 2);
    }
    paintFrame();
  };

  const delveCanvas = element('canvas', '', { width: String(CGA_WIDTH), height: String(CGA_HEIGHT), 'aria-label': 'The dungeon view' });
  delveCanvas.style.width = `${CGA_WIDTH * 2}px`;
  delveCanvas.style.imageRendering = 'pixelated';
  delveCanvas.hidden = true;
  if (playing) delveCanvas.classList.add('frame');
  const delveContext = delveCanvas.getContext('2d');
  if (!delveContext) throw new Error('The browser cannot draw on a canvas');

  const paintDelve = () => {
    const loop = play.delve?.loop;
    const framed = dungeonFramed() || fightMachine() !== undefined;
    delveCanvas.hidden = !loop || framed;
    if (!loop) return;
    if (framed) {
      paintFrame();
      return;
    }
    const image = delveContext.createImageData(CGA_WIDTH, CGA_HEIGHT);
    const board = play.delve?.board ? battle.looks[Number(battleLookSelect.value)] : undefined;
    image.data.set(board && battle.original ? renderBattle(loop.pixels(), battle.original, board) : cgaRgba(loop.pixels()));
    delveContext.putImageData(image, 0, 0);
    stageHooks.repaint();
  };

  const apply = () => {
    look = Math.min(look, looks[walk.kind].length - 1);
    refresh();
    draw();
    paintDelve();
    refreshServices();
    showHint();
  };

  kindSelect.addEventListener('change', () => {
    walk.kind = kindSelect.value === 'dungeon' ? 'dungeon' : 'outdoor';
    play.delve = undefined;
    boxes.delve.checked = false;
    play.index = 0;
    walk.source = 'default';
    apply();
  });
  mapSelect.addEventListener('change', () => {
    play.index = Number(mapSelect.value);
    walk.source = 'default';
    play.delve = undefined;
    boxes.delve.checked = false;
    apply();
  });
  lookSelect.addEventListener('change', () => {
    look = Number(lookSelect.value);
    draw();
  });
  sourceSelect.addEventListener('change', () => {
    walk.source = sourceSelect.value as Version | 'default';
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
    const group = walk.kind === 'outdoor' ? data.encounters[play.index][cell] : 255;
    const parts = [`${name()}, column ${x + 1}, row ${y + 1}: tile ${map.tiles[cell]}`];
    if (map.marked[cell]) parts.push('marked');
    if (walk.kind === 'outdoor') parts.push(group === 255 ? 'no encounters' : `encounter group ${group}`);
    info.textContent = parts.join(', ');
  });

  const walkLabel = element('label');
  walkLabel.append(boxes.walk, ' Walk (arrow keys, S to search)');
  boxes.walk.addEventListener('change', () => {
    play.activeFight = undefined;
    commandBox.replaceChildren();
    if (boxes.walk.checked) {
      play.delve = undefined;
      boxes.delve.checked = false;
      walk.kind = 'outdoor';
      walk.source = 'default';
      const start = Object.values(data.startParty)[0];
      play.session = start ? newSession(start) : undefined;
      walk.walker = play.session ? play.session.position : { map: CITY_MAP, x: 15, y: 28 };
      walk.counters = play.session ? play.session.counters : new Uint8Array(0);
      showParty();
      play.index = walk.walker.map;
      info.textContent = 'Walking: use the arrow keys, and S to search.';
    } else {
      walk.walker = undefined;
      play.session = undefined;
      showParty();
    }
    apply();
  });
  controls.append(walkLabel);

  const delveLabel = element('label');
  delveLabel.append(boxes.delve, ' Explore (keys)');
  boxes.delve.addEventListener('change', () => explore.startDelve(false));
  boxes.tactical.checked = images.dos !== undefined;
  const tacticalLabel = element('label');
  tacticalLabel.append(boxes.tactical, ' Original tactical battles');
  tacticalLabel.title = 'Dungeon fights use this only when the fights inside the dungeon loop are off';
  boxes.inline.checked = images.dos !== undefined;
  boxes.inline.addEventListener('change', () => {
    rules.inline = boxes.inline.checked;
  });
  boxes.routines.checked = rules.routines && images.dos !== undefined;
  boxes.routines.addEventListener('change', () => {
    rules.routines = boxes.routines.checked;
    if (rules.live) rules.live.enabled = boxes.routines.checked;
    showLive();
  });
  boxes.quick.checked = rules.quick && images.dos !== undefined;
  boxes.quick.addEventListener('change', () => {
    rules.quick = boxes.quick.checked;
    if (rules.fights) rules.fights.enabled = boxes.quick.checked;
    showLive();
  });
  boxes.board.checked = rules.board && images.dos !== undefined;
  boxes.board.addEventListener('change', () => {
    rules.board = boxes.board.checked;
    if (rules.boardFights) rules.boardFights.enabled = boxes.board.checked;
    else rules.attachBoard?.();
    showLive();
  });
  const boardLabel = element('label');
  boardLabel.append(boxes.board, ' Board fights in the engine');
  boardLabel.title =
    'Off by default: the ported engine plays the fight board when you answer n, and the board is drawn exactly as the DOS program draws it, but every key replays the fight from its start, so long fights get slower; the set-up before the board and the steps after the fight stay with the DOS program';
  const quickLabel = element('label');
  quickLabel.append(boxes.quick, ' Quick combat in the engine');
  quickLabel.title =
    'The ported engine plays the quick combat when you answer y; board fights, camps and the steps after a fight stay with the DOS program';
  const routinesLabel = element('label');
  routinesLabel.append(boxes.routines, ' Square routines in the engine');
  routinesLabel.title = 'The ported engine runs the square routines it can; board fights, camps and file loads stay with the DOS program';
  const inlineLabel = element('label');
  inlineLabel.append(boxes.inline, ' Fights inside the dungeon loop');
  inlineLabel.title = 'Read when Explore is switched on';
  boxes.robbed.checked = true;
  const robbedLabel = element('label');
  robbedLabel.append(boxes.robbed, ' Lost fights rob the party');
  const battleLookSelect = element('select', '', { 'aria-label': 'Battle look' });
  const battle = battleLooks(images);
  battle.looks.forEach((entry, n) => battleLookSelect.append(new Option(entry.label, String(n))));
  battleLookSelect.addEventListener('change', () => {
    tacticalView.draw();
    paintDelve();
  });
  const tacticalCanvas = element('canvas', '', { width: String(SCREEN_WIDTH), height: String(SCREEN_HEIGHT), 'aria-label': 'The battle' });
  tacticalCanvas.style.width = `${SCREEN_WIDTH * 3}px`;
  tacticalCanvas.style.imageRendering = 'pixelated';
  tacticalCanvas.hidden = true;
  const tacticalContext = tacticalCanvas.getContext('2d');
  if (!tacticalContext) throw new Error('The browser cannot draw on a canvas');
  const delveLog = element('pre', '', { class: 'panel' });
  const tacticalView = createTacticalView({
    play,
    images,
    data,
    battle,
    battleLookSelect,
    tacticalCanvas,
    tacticalContext,
    painted: () => stageHooks.repaint(),
    framed: (battle) => {
      if (fightMachine() !== battle.machine) return false;
      paintFightFrame(battle.machine);
      return true;
    },
    robbedBox: boxes.robbed,
    delveBox: boxes.delve,
    delveLog,
    info,
    random: (most) => random(most),
    tacticalFiles: (exe) => tacticalFiles(exe),
    showParty: () => showParty(),
    apply,
    autosave: (triggers) => autosave(triggers),
  });
  const startOutdoor = (group: number): boolean => {
    const exe = images.dos;
    const start = data.startParty.dos;
    if (!boxes.tactical.checked || !exe || !start || !play.session || !walk.walker) return false;
    const battle = new TacticalBattle({
      exe: exe.read('wc.exe'),
      letter: 0,
      map: exe.read('dmapa.src'),
      extras: exe.read('hardataa.src'),
      settings: exe.read('ddata.src'),
      records: play.session.records.map((record) => record.slice()),
      header: start.header,
      random,
      files: tacticalFiles(exe),
      group: { monsters: [], sizes: [] },
      positions: { x: [], y: [] },
      terrain: exe.read('batterr.dst'),
      column: walk.walker.x,
      row: walk.walker.y,
      outdoor: { map: walk.walker.map, group },
    });
    battle.machine.loadStory(play.session.story);
    battle.machine.loadCounters(play.session.counters);
    try {
      battle.start();
    } catch {
      return false;
    }
    play.tactical = battle;
    tacticalCanvas.hidden = false;
    tacticalView.draw();
    return true;
  };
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
    shadowView.hidden = !shadowBox.checked || !rules.shadow;
    shadowStatus.textContent = rules.shadow ? [rules.shadow.summary(), rules.shadow.skips()].filter((part) => part !== '').join('. ') : '';
    shadowLog.textContent = rules.shadow?.lines().join('\n') ?? '';
  };
  shadowBox.addEventListener('change', () => {
    if (shadowBox.checked) rules.shadow?.resume();
    showShadow();
  });
  const liveStatus = element('p');
  const showLive = () => {
    const status = engineStatus({
      routines: rules.live,
      routinesOn: boxes.routines.checked,
      quick: rules.fights,
      quickOn: boxes.quick.checked,
      board: rules.boardFights,
      boardOn: boxes.board.checked,
    });
    liveStatus.hidden = status.hidden;
    liveStatus.textContent = status.text;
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
  const random = (most: number) => Math.floor(Math.random() * (most + 1));
  const rulesAvailable = rulesVersions(data);
  const creatureVersion = (): Version | undefined => (rules.creatures === 'default' ? undefined : rules.creatures);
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
  const itemEffects = () => data.itemEffects[rules.battle];
  const spellRulesNow = () => data.spellRules[rules.battle] ?? [];
  const spellNamesNow = () => data.spellNames[rules.battle] ?? data.spellNames.dos ?? Object.values(data.spellNames)[0];
  const buildItemTable = (): FighterItem[] =>
    data.items.map((_, k) => ({
      category: itemAt(k)?.category ?? 0,
      damage: 0,
      kind: 0,
      protection: [0, 0, 0, 0, 0],
      ...itemEffects()?.[k],
    }));
  rules.itemTable = buildItemTable();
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
    const records = play.session ? play.session.records : play.delve ? delveRecords(play.delve.machine) : undefined;
    const state = records ? endState(records, events) : undefined;
    if (!state) return;
    over = state;
    endMessage.textContent = state === 'ending' ? 'The game ends here.' : 'The party is lost.';
    endContinue.disabled = localStorage.getItem('wizards-crown-save') === null;
    endPanel.hidden = false;
    showHint();
  };
  const showParty = () => {
    const records = play.session ? play.session.records : play.delve ? delveRecords(play.delve.machine) : undefined;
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
    const open = new Set(activeServices(shop, walk.walker));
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
      if (!play.session) return base;
      const dungeon = dungeonForEvent(found.event);
      if (dungeon !== undefined && walk.walker && images.dos) return explore.enterDungeon(dungeon, base);
      if (TAVERNS.has(found.event)) {
        const result = tavern(play.session.records, random);
        restUntilMorningOrNight(play.session.clock);
        showParty();
        return `${base} The party rests and pays.${result.rumour === undefined ? '' : ` Rumour ${result.rumour + 1}.`}`;
      }
      if (found.event === LORD_EVENT) {
        const gift = lordReward(play.session.records, play.session.story);
        showParty();
        return `${base} ${gift.kind === 'given' ? `The Lord of the Manor gives a magic sword to ${partyNames[gift.character] ?? `character ${gift.character}`}.` : gift.kind === 'full' ? 'The Lord will hold the sword until the party can carry it.' : 'The Lord of the Manor has nothing for you now.'}`;
      }
      if (found.event === MAYOR_EVENT) {
        const paid = mayorReward(play.session.records, play.session.counters, play.session.story);
        showParty();
        return `${base} ${paid ? 'The Town Mayor gives the reward for cleaning up our town: two gold sovereigns each.' : 'The Town Mayor has nothing for you.'}`;
      }
      if (found.event === WIZARD_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, wizard: true });
        const offer = wizardOffer(play.session.records);
        wizardSelect.replaceChildren(
          ...(offer === 'poor'
            ? []
            : offer.candidates.map(
                (c) =>
                  new Option(
                    `${partyNames[c.character] ?? `character ${c.character}`}: ${itemLabel(play.session!.records[c.character][ITEM_OFFSET + c.slot * ITEM_BYTES])}`,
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
      if (found.event === TRAINING_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, training: true });
        refreshSkills();
        return `${base} A trainer teaches skills: pick the character and the skill, then press Train.`;
      }
      if (found.event === ALCHEMIST_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, alchemist: true });
        const names = spellNamesNow();
        potionSelect.replaceChildren(
          ...POTION_SPELLS.map((spell, k) => new Option(`${names?.[spell] ?? `spell ${spell}`} (${POTION_PRICES[k]} copper)`, String(k))),
        );
        return `${base} The Proprietor rents out his equipment: pick a potion and press Brew.`;
      }
      if (found.event === THUGS_EVENT && walk.walker && play.session.story[8] === 0) {
        setShop({ goods: [], at: { ...walk.walker }, thugs: true });
        return `${base} The Party sees some thugs chasing a young girl: choose Help or Ignore, then press Thugs.`;
      }
      if (found.event === CARAVAN_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, caravan: true });
        return `${base} Some merchants with guards: choose Attack, Talk or Leave, then press Caravan.`;
      }
      if (found.event === MARKET_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, market: true });
        refreshSlots();
        return `${base} A caravan merchant buys items: pick the seller and the item, then Evaluate or Sell.`;
      }
      if (found.event === MONEYCHANGER_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, changer: true });
        return `${base} The Moneychanger charges ${MONEYCHANGER_FEE} copper: press Change money.`;
      }
      const goods = shopGoods(found.event);
      if (goods.length > 0 && walk.walker) {
        setShop({ goods, at: { ...walk.walker } });
        goodsSelect.replaceChildren(
          ...goods.map(
            (item) => new Option(`${itemAt(item)?.name ?? `item ${item}`} (${itemAt(item)?.value ?? '?'} copper)`, String(item)),
          ),
        );
        return `${base} A shop is open: pick the goods and press Buy.`;
      }
      if (found.event === OLD_MAN_EVENT && images.dos && walk.walker) {
        const old = oldMan(images.dos.read('wc.exe'), play.session.clock.day, play.session.story);
        if (old.heard) return `${base} ${old.intro.join(' ')}`;
        setShop({ goods: [], at: { ...walk.walker }, tale: old.story });
        return `${base} ${old.intro.join(' ')} Press Old man to stay and listen.`;
      }
      if (found.event === CROWD_EVENT && images.dos) return `${base} ${crowd(images.dos.read('wc.exe'), random).join(' ')}`;
      if (found.event === BONES_EVENT && images.dos) {
        const result = bones(play.session.records, play.session.story, images.dos.read('wc.exe'), random);
        showParty();
        if (!result.taken) return base;
        return `${base} Old weapons and equipment lie among the bones: the party takes ${result.found.length - result.left.length} items${result.left.length > 0 ? ` and leaves ${result.left.length} behind` : ''}.`;
      }
      if (found.event === TEMPLE_DOOR_EVENT && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, door: true });
        return `${base} You are at the temple's magical front door: press Temple door and speak the guard word.`;
      }
      if (GATE_EVENTS.has(found.event) && walk.walker) {
        setShop({ goods: [], at: { ...walk.walker }, gate: found.event });
        return `${base} Before you lies a massive magic gate: press Magic gate and speak the word.`;
      }
      if (found.event === 3) {
        temple(play.session.records);
        showParty();
        return `${base} The party's power is restored.`;
      }
      return base;
    }
    const group = encounterGroups?.[found.group];
    if (startOutdoor(found.group)) return ' The battle is fought on the board.';
    if (play.session && group && itemEffects()) return fightPanel.begin(group);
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
    if (!encounterRules || !encounterZones || walk.counters.length === 0 || zone < 0) return '';
    const result = roll(encounterRules, walk.counters, zone, false, random);
    if (!result.fired) return '';
    walk.counters[zone] = result.counter;
    return describe(outcome(encounterZones[zone], false, random));
  };
  const searchText = (position: Position): string => {
    const zone = zoneAt(position);
    if (!encounterRules || !encounterZones || walk.counters.length === 0 || zone < 0) return ' Nothing is found.';
    const result = search(encounterRules, walk.counters, zone, false, encounterZones, random);
    walk.counters[zone] = result.counter;
    return result.kind === 'nothing' ? ' Nothing is found.' : describe(result.outcome);
  };

  setGameContext(() => {
    if (over) return gameContext({ kind: 'idle' });
    if (play.tactical || play.delve?.board) return gameContext({ kind: 'tactical' });
    if (play.delve?.loop && walk.kind === 'dungeon' && !play.activeFight)
      return gameContext({ kind: 'dungeon', prompt: lastPromptLine(play.delve.log) });
    if (walk.walker && !play.activeFight) return gameContext({ kind: 'walk' });
    return gameContext({ kind: 'idle' });
  });

  const hintSituation = (): HintSituation => {
    if (over) return { kind: 'over' };
    if (play.tactical || play.delve?.board) return { kind: 'tactical' };
    if (play.delve?.loop && walk.kind === 'dungeon' && !play.activeFight)
      return { kind: 'dungeon', prompt: lastPromptLine(play.delve.log) };
    if (walk.walker && !play.activeFight) return { kind: 'walk' };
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

  const moveWalker = (from: Position, dx: number, dy: number) => {
    const result = step(data.maps, from, dx, dy);
    if (result.kind === 'moved') walk.previous = from;
    walk.walker = result.position;
    if (play.session) play.session.position = { ...walk.walker };
    play.index = walk.walker.map;
    const tile = tileAt(data.maps, walk.walker);
    info.textContent =
      result.kind === 'moved'
        ? `${name()}, column ${walk.walker.x + 1}, row ${walk.walker.y + 1}: tile ${tile}.${encounterText(walk.walker)}`
        : result.kind === 'blocked'
          ? `Blocked by tile ${result.tile}.`
          : 'You cannot go further.';
    apply();
  };

  const handleKey = (event: KeyboardEvent) => {
    if (event.target instanceof HTMLSelectElement) return;
    if (over) return;
    if (play.tactical) {
      const code = gameKey(event.key);
      if (code === undefined) return;
      event.preventDefault();
      try {
        play.tactical.press(code);
        tacticalView.draw();
        if (play.tactical.finished) tacticalView.end();
      } catch (error) {
        play.tactical = undefined;
        tacticalCanvas.hidden = true;
        info.textContent = error instanceof Error ? error.message : 'The battle stopped.';
      }
      return;
    }
    if (play.delve?.loop && walk.kind === 'dungeon' && !play.activeFight && !event.ctrlKey && !event.metaKey && !event.altKey) {
      const code = loopKey(event.key, play.delve.board);
      if (code === undefined) return;
      event.preventDefault();
      try {
        explore.pressLoop(code);
      } catch (error) {
        info.textContent = error instanceof Error ? error.message : 'The dungeon loop stopped.';
      }
      return;
    }
    const way = DIRECTIONS[event.key];
    if (way && play.activeFight) {
      event.preventDefault();
      info.textContent = 'Finish the fight first.';
      return;
    }
    const extras = data.dungeons[play.index].extras.dos;
    if (play.delve && walk.kind === 'dungeon' && way && extras) {
      event.preventDefault();
      const x = play.delve.x + way[0];
      const y = play.delve.y + way[1];
      if (x < 0 || y < 0 || x >= GRID_SIZE || y >= GRID_SIZE) {
        info.textContent = 'You cannot go further.';
        return;
      }
      const tile = play.delve.raw[y * GRID_SIZE + x] & 0x3f;
      if (!canEnter(tile, false)) {
        info.textContent = `Blocked by tile ${tile}.`;
        return;
      }
      play.delve.x = x;
      play.delve.y = y;
      const found = enterSquare(play.delve.raw, extras, play.delve.settings, x, y);
      const routine = squareRoutine(extras, play.delve.settings, x, y, false);
      info.textContent = `${name()}, column ${x + 1}, row ${y + 1}: tile ${tile}.${found ? ' New ground is uncovered.' : ''}${routine === undefined ? '' : ` Square routine ${routine}.`}`;
      delveLog.textContent = routine === undefined ? '' : explore.runRoutine(routine, extras.layers[0][y * GRID_SIZE + x]);
      draw();
      return;
    }
    if (walk.walker && (event.key === 's' || event.key === 'S')) {
      event.preventDefault();
      info.textContent = `${name()}, column ${walk.walker.x + 1}, row ${walk.walker.y + 1}.${searchText(walk.walker)}`;
      return;
    }
    if (playing && walk.walker && (event.key === 'c' || event.key === 'C') && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      showParty();
      partyBox.scrollIntoView({ block: 'nearest' });
      info.textContent = 'The party is shown below the screen.';
      return;
    }
    const direction = DIRECTIONS[event.key];
    if (walk.walker && direction) {
      event.preventDefault();
      moveWalker(walk.walker, direction[0], direction[1]);
      return;
    }
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      play.index = (play.index + (event.key === 'ArrowRight' ? 1 : count[walk.kind] - 1)) % count[walk.kind];
      walk.source = 'default';
      apply();
    }
  };

  window.onkeydown = (event) => {
    handleKey(event);
    showHint();
  };

  if (playing)
    frameCanvas.addEventListener('click', (event) => {
      if (over) return;
      if (play.tactical || fightMachine()) {
        const spot = fightMachine() ? frameCoordinates(event.clientX, event.clientY, frameCanvas.getBoundingClientRect()) : undefined;
        const pressed = spot ? fightHitTest(spot, fightColumn) : undefined;
        const key = pressed?.kind === 'command' ? pressed.key : pressed ? directionKey(pressed.dx, pressed.dy) : undefined;
        if (key) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return;
      }
      if (dungeonFramed()) {
        const spot = frameCoordinates(event.clientX, event.clientY, frameCanvas.getBoundingClientRect());
        const pressed = spot ? dungeonHitTest(spot, dungeonColumn) : undefined;
        const key =
          pressed?.kind === 'command'
            ? dungeonColumn.find((slot) => slot.key === pressed.key)?.enabled
              ? pressed.key
              : undefined
            : pressed
              ? directionKey(pressed.dx, pressed.dy)
              : undefined;
        if (key) window.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        return;
      }
      if (play.delve || !walk.walker) return;
      const point = frameCoordinates(event.clientX, event.clientY, frameCanvas.getBoundingClientRect());
      const hit = point ? hitTest(point, walkSlots) : undefined;
      if (!hit) return;
      if (hit.kind === 'command') {
        window.dispatchEvent(new KeyboardEvent('keydown', { key: hit.key, bubbles: true, cancelable: true }));
        return;
      }
      if (play.activeFight) info.textContent = 'Finish the fight first.';
      else moveWalker(walk.walker, hit.dx, hit.dy);
      showHint();
    });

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
    rules.creatures = rulesSelect.value as CreatureRules;
    rules.itemTable = buildItemTable();
    drawRules();
    info.textContent = `Monster and item numbers now follow ${rules.creatures === 'default' ? 'the default' : `the ${VERSION_NAMES[rules.creatures]} version`}.`;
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
  const commandBox = element('div', '', { class: 'controls' });
  const fightPanel = createFightPanel({
    play,
    commandBox,
    battleLog,
    battleButton,
    battleSelect,
    battleGroups,
    effects,
    startCharacters,
    info,
    partyNames,
    random,
    itemTable: () => rules.itemTable,
    monstersNow,
    itemEffects,
    spellNamesNow,
    spellRulesNow,
    giveRewards,
    showParty,
  });
  const saveButton = element('button', 'Save game', { type: 'button' });
  const loadButton = element('button', 'Load game', { type: 'button' });
  const saveBlocked = (): boolean =>
    saveBlockedBy({
      exploring: play.delve ? { loading: play.delve.held.loading, board: play.delve.board } : undefined,
      tactical: play.tactical !== undefined,
      fight: play.activeFight !== undefined,
    });
  const storeSave = (): string =>
    saveGame({
      session: play.session,
      recordSize: Object.values(data.startParty)[0]?.characters[0]?.record.length,
      rules: snapshotRules(rules, boxes.robbed.checked),
      exploring: play.delve?.loop ? play.delve.held.dungeon : undefined,
      keepDungeon: (dungeon) => {
        if (play.delve) explore.keepDungeon(dungeon, play.delve.machine);
      },
      store: (text) => localStorage.setItem('wizards-crown-save', text),
    });
  const autosave = (triggers: { left: boolean; fought: boolean; saved: boolean }) => {
    if (!autosaveDue({ playing, over: over !== undefined, busy: saveBlocked(), ...triggers })) return;
    const message = storeSave();
    if (message !== 'Game saved.') info.textContent = message;
  };
  const explore = createExplore({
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
    startBattle: () => tacticalView.start(),
  });
  saveButton.addEventListener('click', () => {
    if (!play.session) return;
    if (saveBlocked()) {
      info.textContent = 'The game cannot be saved in the middle of a fight or while a dungeon is loading.';
      return;
    }
    info.textContent = storeSave();
  });
  loadButton.addEventListener(
    'click',
    createLoader({
      play,
      rules,
      versions: data.versions,
      available: rulesAvailable,
      dos: images.dos !== undefined,
      recordSize: Object.values(data.startParty)[0]?.characters[0]?.record.length,
      takeImport: () => {
        const taken = pendingImport;
        pendingImport = undefined;
        return taken;
      },
      stored: () => localStorage.getItem('wizards-crown-save'),
      store: (text) => localStorage.setItem('wizards-crown-save', text),
      rulesSelect,
      battleRulesSelect: () => battleRulesSelect,
      robbedBox: boxes.robbed,
      inlineBox: boxes.inline,
      routinesBox: boxes.routines,
      quickBox: boxes.quick,
      boardBox: boxes.board,
      walkBox: boxes.walk,
      attachBoard: () => rules.attachBoard?.(),
      buildItemTable,
      drawRules,
      placeOutside: (loaded) => {
        walk.kind = 'outdoor';
        walk.source = 'default';
        walk.walker = loaded.position;
        walk.counters = loaded.counters;
        play.index = walk.walker.map;
      },
      showParty,
      apply,
      resumeInside: explore.resumeInside,
      info,
    }),
  );
  controls.append(saveButton, loadButton);
  const healerSelect = element('select', '', { 'aria-label': 'First aid given by' });
  const patientSelect = element('select', '', { 'aria-label': 'First aid given to' });
  partyNames.forEach((name, k) => {
    healerSelect.append(new Option(name, String(k)));
    patientSelect.append(new Option(name, String(k)));
  });
  const aidButton = element('button', 'First aid', { type: 'button' });
  aidButton.addEventListener('click', () => {
    if (!play.session) {
      info.textContent = 'First aid needs a running game: switch on Walk first.';
      return;
    }
    const healer = play.session.records[Number(healerSelect.value)];
    const patient = play.session.records[Number(patientSelect.value)];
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
    if (!play.session) {
      info.textContent = 'Prayer needs a running game: switch on Walk first.';
      return;
    }
    const healer = play.session.records[Number(healerSelect.value)];
    const patient = play.session.records[Number(patientSelect.value)];
    if (!healer || !patient) return;
    const result = pray(healer, patient, Number(prayerSelect.value));
    showParty();
    info.textContent = result.kind === 'unable' ? 'Unable to pray.' : `The prayer is answered (power ${result.cost}).`;
  });
  const cureButton = element('button', 'Cure poison', { type: 'button' });
  cureButton.addEventListener('click', () => {
    if (!play.session) {
      info.textContent = 'Curing poison needs a running game: switch on Walk first.';
      return;
    }
    const healer = play.session.records[Number(healerSelect.value)];
    const patient = Number(patientSelect.value);
    if (!healer || !play.session.poison[patient]) return;
    const result = curePoison(play.session.poison[patient], skillValue(healer, TREAT_POISON_SKILL), random);
    info.textContent = `${partyNames[patient] ?? `character ${patient}`}${result === 'cured' ? ' is unpoisoned.' : ' is still poisoned.'}`;
  });
  const goodsSelect = element('select', '', { 'aria-label': 'Goods' });
  const buyButton = element('button', 'Buy', { type: 'button' });
  buyButton.addEventListener('click', () => {
    if (
      !play.session ||
      !walk.walker ||
      !shop ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no shop here.';
      return;
    }
    const buyer = play.session.records[Number(patientSelect.value)];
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
    if (
      !play.session ||
      !walk.walker ||
      !shop?.changer ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no Moneychanger here.';
      return;
    }
    const customer = play.session.records[Number(patientSelect.value)];
    if (!customer) return;
    info.textContent = changeMoney(customer) ? 'The coins are changed up.' : 'The Moneychanger wants his fee.';
    showParty();
  });
  const slotSelect = element('select', '', { 'aria-label': 'Item to sell' });
  const itemLabel = (item: number) => itemAt(item)?.name ?? `item ${item}`;
  const refreshSlots = () => {
    const record = play.session?.records[Number(patientSelect.value)];
    slotSelect.replaceChildren(
      ...(record ? carriedSlots(record, itemLabel) : []).map((entry) => new Option(entry.label, String(entry.slot))),
    );
  };
  patientSelect.addEventListener('change', refreshSlots);
  const merchant = (): { prices: Prices; seller: number; slot: number } | undefined => {
    const spells = data.spellPrices[rules.battle] ?? data.spellPrices.dos;
    if (
      !play.session ||
      !walk.walker ||
      !shop?.market ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y ||
      !spells
    ) {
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
    const record = offer && play.session?.records[offer.seller];
    if (!offer || !play.session || !record || slotSelect.value === '') return;
    const at = ITEM_OFFSET + offer.slot * ITEM_BYTES;
    info.textContent = `The merchant offers ${sellValue(record.subarray(at, at + ITEM_BYTES), offer.prices, haggleFactor(play.session.records), play.session.story[MARKET_PENALTY])} copper.`;
  });
  const sellButton = element('button', 'Sell', { type: 'button' });
  sellButton.addEventListener('click', () => {
    const offer = merchant();
    if (!offer || !play.session || slotSelect.value === '') return;
    const price = sellItem(play.session.records, offer.seller, offer.slot, offer.prices, play.session.story[MARKET_PENALTY]);
    info.textContent = price === undefined ? 'There is nothing to sell there.' : `Sold for ${price} copper.`;
    showParty();
    refreshSlots();
  });
  const potionSelect = element('select', '', { 'aria-label': 'Potion' });
  const brewButton = element('button', 'Brew', { type: 'button' });
  brewButton.addEventListener('click', () => {
    if (
      !play.session ||
      !walk.walker ||
      !shop?.alchemist ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no alchemist here.';
      return;
    }
    const maker = play.session.records[Number(patientSelect.value)];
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
    const skills = data.skills[rules.battle] ?? data.skills.dos;
    const record = play.session?.records[Number(patientSelect.value)];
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
    const skills = data.skills[rules.battle] ?? data.skills.dos;
    if (
      !play.session ||
      !walk.walker ||
      !shop?.training ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y ||
      !skills
    ) {
      info.textContent = 'There is no trainer here, or the DOS program is missing.';
      return;
    }
    const pupil = play.session.records[Number(patientSelect.value)];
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
    if (
      !play.session ||
      !walk.walker ||
      !shop?.wizard ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no Wizard shop here.';
      return;
    }
    const offer = wizardOffer(play.session.records);
    const [character, slot] = wizardSelect.value.split(',').map(Number);
    if (offer === 'poor' || character === undefined || slot === undefined) {
      info.textContent = 'We can not help you, you do not have enough gold.';
      return;
    }
    const improved = improve(play.session.records, offer, { character, slot });
    if (improved) addDays(play.session.clock, 1);
    info.textContent = improved ? 'The Wizards return the improved weapon.' : 'That item cannot be improved.';
    showParty();
    wizardSelect.replaceChildren();
  });
  const leaveButton = element('button', 'Leave camp', { type: 'button' });
  leaveButton.addEventListener('click', () => {
    if (!play.session) {
      info.textContent = 'Leaving camp needs a running game: switch on Walk first.';
      return;
    }
    const current = play.session;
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
    if (
      !play.session ||
      !walk.walker ||
      !shop?.caravan ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no caravan here.';
      return;
    }
    const result = caravan(caravanSelect.value as CaravanChoice, play.session.story, random);
    const fight = result.kind === 'fight' ? describe({ kind: 'group', group: result.group }) : '';
    info.textContent = [...result.lines, fight.trim()].filter((line) => line !== '').join(' ');
    showParty();
  });
  const thugsSelect = element('select', '', { 'aria-label': 'Thugs choice' });
  (['help', 'ignore'] as const).forEach((choice) => thugsSelect.append(new Option(choice, choice)));
  const thugsButton = element('button', 'Thugs', { type: 'button' });
  thugsButton.addEventListener('click', () => {
    if (
      !play.session ||
      !walk.walker ||
      !shop?.thugs ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There are no thugs here.';
      return;
    }
    const result = thugs(thugsSelect.value as ThugsChoice, play.session.story);
    setShop(undefined);
    const fight = result.kind === 'fight' ? describe({ kind: 'group', group: result.group }) : '';
    const lines = result.kind === 'fight' ? result.lines : [];
    info.textContent = [...lines, fight.trim()].filter((line) => line !== '').join(' ');
    showParty();
  });
  const taleButton = element('button', 'Old man', { type: 'button' });
  taleButton.addEventListener('click', () => {
    if (!walk.walker || !shop?.tale || shop.at.map !== walk.walker.map || shop.at.x !== walk.walker.x || shop.at.y !== walk.walker.y) {
      info.textContent = 'There is no old man here.';
      return;
    }
    info.textContent = shop.tale.join(' ');
    setShop(undefined);
  });
  const gateButton = element('button', 'Magic gate', { type: 'button' });
  gateButton.addEventListener('click', () => {
    if (
      !play.session ||
      !walk.walker ||
      shop?.gate === undefined ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no magic gate here.';
      return;
    }
    if (!hasGateKey(play.session.records)) {
      if (walk.previous) walk.walker = walk.previous;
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
    if (
      !play.session ||
      !walk.walker ||
      !shop?.door ||
      shop.at.map !== walk.walker.map ||
      shop.at.x !== walk.walker.x ||
      shop.at.y !== walk.walker.y
    ) {
      info.textContent = 'There is no temple door here.';
      return;
    }
    const spoken = window.prompt('Guard word ?') ?? '';
    if (!templeOpens(spoken)) {
      info.textContent = 'The door stays shut.';
      return;
    }
    restInTemple(play.session.records);
    addHours(play.session.clock, 1);
    info.textContent = 'You are in the Temple. You spend an hour resting and meditating ...';
    showParty();
  });
  const battleRulesSelect = element('select', '', { 'aria-label': 'Battle rules from' });
  rulesAvailable.forEach((version) => battleRulesSelect.append(new Option(VERSION_NAMES[version], version)));
  battleRulesSelect.addEventListener('change', () => {
    rules.battle = battleRulesSelect.value as Version;
    rules.itemTable = buildItemTable();
    info.textContent = `Weapon, armour and spell rules now follow the ${VERSION_NAMES[rules.battle]} version.`;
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
  const stageView = playing ? createStageView(root, [frameCanvas, canvas, delveCanvas, tacticalCanvas], localStorage) : undefined;
  if (stageView) stageHooks.repaint = () => stageView.repaint();
  if (playing && typeof MutationObserver !== 'undefined')
    new MutationObserver(() => {
      const text = (info.textContent ?? '').trim();
      if (!text || text === messages[messages.length - 1]) return;
      messages.push(text);
      if (messages.length > MESSAGE_HISTORY) messages.shift();
      paintFrame();
    }).observe(info, { childList: true, characterData: true, subtree: true });
  const options = element('details');
  options.append(element('summary', 'Viewer and options'), ...(stageView ? [stageView.selector] : []), controls, ...extras);
  const back = element('button', 'Title', { type: 'button' });
  back.addEventListener('click', () => onTitle?.());
  endTitle.addEventListener('click', () => onTitle?.());
  endContinue.addEventListener('click', () => {
    const before = play.session;
    play.delve = undefined;
    boxes.delve.checked = false;
    play.tactical = undefined;
    tacticalCanvas.hidden = true;
    play.activeFight = undefined;
    loadButton.click();
    if (play.session === before) return;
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
      ...(stageView ? [stageView.element] : []),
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
  stageView?.refresh();
  if (mode === 'new') {
    boxes.walk.checked = true;
    boxes.walk.dispatchEvent(new Event('change'));
  } else if (mode === 'continue') {
    loadButton.click();
  }
  if (hasFigures) fillFigureLooks();
  if (titles.length > 0) drawTitle();
}
