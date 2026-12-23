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
import { DUNGEON_COUNT, GRID_SIZE, itemRecord, MAP_COUNT, monsterStats, type MapData } from '../game/model.ts';
import { outcome, roll, search, type Outcome } from '../game/encounter.ts';
import { firstAid } from '../game/camp.ts';
import { memberSheet } from '../game/partyView.ts';
import { applyRewards, collectRewards } from '../game/rewards.ts';
import { fightGroup } from '../game/fightGroup.ts';
import { applyBattle, applyFighters, load, memberIndexes, members, newSession, partyLost, save, type Session } from '../game/session.ts';
import { temple, tavern } from '../game/town.ts';
import { canEnter } from '../game/board.ts';
import { DungeonMachine } from '../game/dungeonMachine.ts';
import { enterSquare, squareRoutine } from '../game/dungeonSquares.ts';
import { eventKind } from '../game/events.ts';
import { type FighterItem } from '../game/fighters.ts';
import { CITY_MAP, step, tileAt, type Position } from '../game/world.ts';
import { MAP_PIXELS, renderMap, renderSheet, SHEET_PIXELS } from './render.ts';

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

export function showViewer(root: HTMLElement, images: GameImages, onChange: () => void): void {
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
  let session: Session | undefined;
  const fightLines: string[] = [];
  let delve: { x: number; y: number; raw: Uint8Array; settings: Uint8Array; machine: DungeonMachine } | undefined;

  root.replaceChildren();
  const heading = element('h1', "Wizard's Crown");
  const versions = element('p', `Your copy: ${data.versions.map((v) => VERSION_NAMES[v]).join(', ')}.`);
  const canvas = element('canvas', '', { width: String(MAP_PIXELS), height: String(MAP_PIXELS), 'aria-label': 'The map' });
  const info = element('p', 'Move over the map to read a square.', { 'aria-live': 'polite' });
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

  const apply = () => {
    look = Math.min(look, looks[kind].length - 1);
    refresh();
    draw();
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
  delveLabel.append(delveBox, ' Explore (arrow keys)');
  delveBox.addEventListener('change', () => {
    const letter = String.fromCharCode(65 + index);
    const entry = data.dungeonEntries.dos?.[letter]?.[0];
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
    session = undefined;
    source = 'dos';
    const lower = letter.toLowerCase();
    const raw = exe.read(`dmap${lower}.src`).slice(0, GRID_SIZE * GRID_SIZE);
    const machine: DungeonMachine = new DungeonMachine({
      exe: exe.read('wc.exe'),
      letter: index,
      map: raw,
      extras: exe.read(`hardata${lower}.src`),
      settings: settings.slice(),
      records: start.characters.map((member) => member.record),
      header: start.header,
      random,
      ask: () => {
        const asked = [...machine.events].reverse().find((event) => event.kind === 'message');
        return window.confirm(asked?.kind === 'message' ? dungeonText(asked.index) : 'Yes?');
      },
      battle: (monsters, sizes, fighting) => {
        if (!data.itemEffects.dos) {
          fightLines.push('A fight breaks out, but the weapon and armour data is missing.');
          return;
        }
        const all = start.characters.map((_, k) => fighting.record(k));
        const live = memberIndexes(all);
        const fought = fightGroup(
          live.map((k) => all[k]),
          live.map((k) => partyNames[k] ?? `member ${k}`),
          { monsters, sizes },
          data.monsters,
          itemTable,
          random,
          true,
        );
        applyFighters(all, fought.party);
        const loot = giveRewards(all, fought.defeated);
        all.forEach((record, k) => fighting.writeRecord(k, record));
        fightLines.push(
          ...fought.lines,
          fought.outcome === 'won' ? 'The party wins.' : fought.outcome === 'lost' ? 'The party is lost.' : 'The fight goes on.',
          ...loot,
        );
      },
    });
    delve = { x: entry.columns[0], y: entry.rows[0], raw, settings: settings.slice(), machine };
    delveLog.textContent = '';
    showParty();
    info.textContent = 'Exploring: use the arrow keys.';
    apply();
  });
  const delveLog = element('pre');
  controls.append(delveLabel);

  const encounterRules = Object.values(data.encounterRules)[0];
  const encounterZones = Object.values(data.encounterZones)[0];
  const encounterGroups = Object.values(data.encounterGroups)[0];
  let counters: Uint8Array = new Uint8Array(0);
  const random = (most: number) => Math.floor(Math.random() * (most + 1));
  const itemTable: FighterItem[] = data.items.map((item, k) => ({
    category: item.category,
    damage: 0,
    kind: 0,
    protection: [0, 0, 0, 0, 0],
    ...data.itemEffects.dos?.[k],
  }));
  const giveRewards = (records: Uint8Array[], defeated: Uint8Array[]): string[] => {
    const found = collectRewards(defeated, records, random);
    const left = applyRewards(records, found, (item) => data.items[item]?.hands ?? 0);
    const lines = found.coins.map(
      (gift) =>
        `${partyNames[gift.member] ?? `member ${gift.member}`} finds ${gift.count} ${['copper', 'silver', 'gold', 'platinum'][gift.kind]} coins.`,
    );
    const taken = found.items.filter((item) => !left.includes(item));
    if (taken.length > 0) lines.push(`Loot: ${taken.map((item) => data.items[item]?.name ?? `item ${item}`).join(', ')}.`);
    if (left.length > 0) lines.push('The party cannot carry everything.');
    return lines;
  };
  const partyNames = (Object.values(data.startParty)[0]?.characters ?? []).map((member) => member.name);
  const partyBox = element('pre');
  const delveRecords = (machine: DungeonMachine): Uint8Array[] => Array.from({ length: partyNames.length }, (_, k) => machine.record(k));
  const showParty = () => {
    const records = session ? session.records : delve ? delveRecords(delve.machine) : undefined;
    partyBox.textContent = records
      ? memberIndexes(records)
          .map((k) => {
            return memberSheet(records[k], partyNames[k] ?? `member ${k}`, (item) => data.items[item]?.name ?? `item ${item}`);
          })
          .join('\n')
      : '';
  };
  const TAVERNS = new Set([1, 12, 15, 17]);
  const describe = (found: Outcome): string => {
    if (found.kind === 'event') {
      const base = ` You are at ${eventKind(found.event)} (event ${found.event}).`;
      if (!session) return base;
      if (TAVERNS.has(found.event)) {
        const result = tavern(session.records, random);
        showParty();
        return `${base} The party rests and pays.${result.rumour === undefined ? '' : ` Rumour ${result.rumour + 1}.`}`;
      }
      if (found.event === 3) {
        temple(session.records);
        showParty();
        return `${base} The party's power is restored.`;
      }
      return base;
    }
    const group = encounterGroups?.[found.group];
    if (session && group && data.itemEffects.dos) {
      const live = members(session);
      const fought = fightGroup(
        live.map((k) => session!.records[k]),
        live.map((k) => partyNames[k] ?? `member ${k}`),
        group,
        data.monsters,
        itemTable,
        random,
      );
      applyBattle(session, fought.party);
      const loot = giveRewards(session.records, fought.defeated);
      showParty();
      battleLog.textContent = [...fought.lines, ...loot].join('\n');
      return ` A fight: ${fought.outcome === 'won' ? 'the party wins' : fought.outcome === 'lost' || partyLost(session) ? 'the party is lost' : 'the fight goes on'}.`;
    }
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
    try {
      delve.machine.run(routine, type, 0);
    } catch (error) {
      return error instanceof Error ? error.message : 'The routine failed.';
    }
    delve.raw = delve.machine.map();
    delve.settings = delve.machine.settings();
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
    if (delve.machine.events.some((event) => event.kind === 'leave' || event.kind === 'ending')) {
      delve = undefined;
      delveBox.checked = false;
    }
    return lines.join('\n');
  };

  const DIRECTIONS: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  };

  window.onkeydown = (event) => {
    if (event.target instanceof HTMLSelectElement) return;
    const way = DIRECTIONS[event.key];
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
      walker = result.position;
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
  rulesSelect.addEventListener('change', drawRules);
  drawRules();

  const battleHeading = element('h2', 'Battle');
  const battleSelect = element('select', '', { 'aria-label': 'Encounter group' });
  const battleGroups = Object.values(data.encounterGroups)[0] ?? [];
  const effects = data.itemEffects.dos;
  const startMembers = (Object.values(data.startParty)[0]?.characters ?? []).filter((member) => member.record[31] > 0);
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
  const battleLog = element('pre', effects ? '' : 'Battles need the DOS version, which holds the weapon and armour data.');
  battleButton.addEventListener('click', () => {
    const group = battleGroups[Number(battleSelect.value)];
    if (!effects || !group) return;
    const result = fightGroup(
      startMembers.map((member) => member.record),
      startMembers.map((member) => member.name),
      group,
      data.monsters,
      itemTable,
      random,
    );
    battleLog.textContent = [
      ...result.lines,
      result.outcome === 'won' ? 'The party wins.' : result.outcome === 'lost' ? 'The party is lost.' : 'The fight goes on.',
    ].join('\n');
  });
  const saveButton = element('button', 'Save game', { type: 'button' });
  const loadButton = element('button', 'Load game', { type: 'button' });
  saveButton.addEventListener('click', () => {
    if (!session) return;
    localStorage.setItem('wizards-crown-save', save(session));
    info.textContent = 'Game saved.';
  });
  loadButton.addEventListener('click', () => {
    const text = localStorage.getItem('wizards-crown-save');
    const size = Object.values(data.startParty)[0]?.characters[0]?.record.length;
    if (!text || !size) {
      info.textContent = 'There is no saved game.';
      return;
    }
    try {
      session = load(text, size);
    } catch (error) {
      info.textContent = error instanceof Error ? error.message : 'The saved game could not be read.';
      return;
    }
    walkBox.checked = true;
    kind = 'outdoor';
    source = 'default';
    walker = session.position;
    counters = session.counters;
    index = walker.map;
    showParty();
    info.textContent = 'Game loaded.';
    apply();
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
    const result = firstAid(healer, patient, (item) => data.items[item]?.category ?? 0, random);
    showParty();
    info.textContent =
      result.kind === 'noSkill'
        ? 'You have no skill at firstaid.'
        : result.kind === 'noBandages'
          ? 'You have no bandages.'
          : `The wounds are bound (${result.amount}).${result.usedUp ? ' Some bandages have been used up.' : ''}`;
  });
  controls.append(field('Healer', healerSelect), field('Patient', patientSelect), aidButton);
  const battleControls = element('div', '', { class: 'controls' });
  battleControls.append(field('Group', battleSelect), battleButton);

  root.append(heading, versions, controls, canvas, info, delveLog, partyBox);
  root.append(rulesHeading, rulesControls, rulesTable);
  root.append(battleHeading, battleControls, battleLog);
  if (hasFigures) root.append(sheetHeading, sheetControls, sheetCanvas);
  apply();
  if (hasFigures) fillFigureLooks();
}
