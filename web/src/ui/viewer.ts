import { loadGameData } from '../data/load.ts';
import type { GameImages, Version } from '../data/images.ts';
import { dungeonTileSets, outdoorTileSets, plainTiles, type MapTiles } from '../data/tilesets.ts';
import { DUNGEON_COUNT, GRID_SIZE, MAP_COUNT, type MapData } from '../game/model.ts';
import { MAP_PIXELS, renderMap } from './render.ts';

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

  window.onkeydown = (event) => {
    if (event.target instanceof HTMLSelectElement) return;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      index = (index + (event.key === 'ArrowRight' ? 1 : count[kind] - 1)) % count[kind];
      source = 'default';
      apply();
    }
  };

  root.append(heading, versions, controls, canvas, info);
  apply();
}
