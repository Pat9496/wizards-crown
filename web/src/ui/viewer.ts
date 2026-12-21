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
import { createBattle, playRound, type Report } from '../game/battleRun.ts';
import { eventKind } from '../game/events.ts';
import { characterFighter, monsterFighter, type FighterItem } from '../game/fighters.ts';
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
    const rgba = renderMap(current(), looks[kind][look], {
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
  };

  const apply = () => {
    look = Math.min(look, looks[kind].length - 1);
    refresh();
    draw();
  };

  kindSelect.addEventListener('change', () => {
    kind = kindSelect.value === 'dungeon' ? 'dungeon' : 'outdoor';
    index = 0;
    source = 'default';
    apply();
  });
  mapSelect.addEventListener('change', () => {
    index = Number(mapSelect.value);
    source = 'default';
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
      kind = 'outdoor';
      source = 'default';
      walker = { map: CITY_MAP, x: 15, y: 28 };
      counters = startHeader ? startHeader.slice(60, 165) : new Uint8Array(0);
      index = walker.map;
      info.textContent = 'Walking: use the arrow keys, and S to search.';
    } else {
      walker = undefined;
    }
    apply();
  });
  controls.append(walkLabel);

  const encounterRules = Object.values(data.encounterRules)[0];
  const encounterZones = Object.values(data.encounterZones)[0];
  const encounterGroups = Object.values(data.encounterGroups)[0];
  const startHeader = Object.values(data.startParty)[0]?.header;
  let counters = new Uint8Array(0);
  const random = (most: number) => Math.floor(Math.random() * (most + 1));
  const describe = (found: Outcome): string => {
    if (found.kind === 'event') return ` You are at ${eventKind(found.event)} (event ${found.event}).`;
    const group = encounterGroups?.[found.group];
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

  const DIRECTIONS: Record<string, [number, number]> = {
    ArrowUp: [0, -1],
    ArrowDown: [0, 1],
    ArrowLeft: [-1, 0],
    ArrowRight: [1, 0],
  };

  window.onkeydown = (event) => {
    if (event.target instanceof HTMLSelectElement) return;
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
    const items: FighterItem[] = data.items.map((item, k) => ({ category: item.category, ...effects[k] }));
    const names: string[] = startMembers.map((member) => member.name);
    const monsters = group.monsters.flatMap((id, k) =>
      id === 255
        ? []
        : Array.from({ length: Math.max(1, group.sizes[k] >> 1) }, () => {
            names.push(data.monsters[id].name);
            return monsterFighter(data.monsters[id].stats, items);
          }),
    );
    const battle = createBattle(
      startMembers.map((member) => characterFighter(member.record, items)),
      monsters.slice(0, 24),
      true,
    );
    const log: Report[] = [];
    let result = playRound(battle, random, 0, undefined, log);
    for (let round = 1; round < 60 && result === 'going'; round++) result = playRound(battle, random, 0, undefined, log);
    const label = (slot: number) => names[slot < 8 ? slot : startMembers.length + slot - 8];
    battleLog.textContent = [
      ...log.map((entry) => {
        const what =
          entry.result.kind === 'miss'
            ? 'misses'
            : entry.result.kind === 'blocked'
              ? 'is stopped by protection'
              : `hits for ${entry.result.damage}${entry.result.down ? ' and puts it down' : ''}`;
        return `${label(entry.attacker)} attacks ${label(entry.defender)} and ${what}.`;
      }),
      result === 'won' ? 'The party wins.' : result === 'lost' ? 'The party is lost.' : 'The fight goes on.',
    ].join('\n');
  });
  const battleControls = element('div', '', { class: 'controls' });
  battleControls.append(field('Group', battleSelect), battleButton);

  root.append(heading, versions, controls, canvas, info);
  root.append(rulesHeading, rulesControls, rulesTable);
  root.append(battleHeading, battleControls, battleLog);
  if (hasFigures) root.append(sheetHeading, sheetControls, sheetCanvas);
  apply();
  if (hasFigures) fillFigureLooks();
}
