import { loadGameData } from '../data/load.ts';
import type { GameImages } from '../data/images.ts';
import { outdoorTileSets, plainTiles } from '../data/tilesets.ts';
import { GRID_SIZE, MAP_COUNT } from '../game/model.ts';
import { MAP_PIXELS, renderMap } from './render.ts';

const VERSION_NAMES = { dos: 'DOS', 'atari-st': 'Atari ST', c64: 'Commodore 64' } as const;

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
  const found = outdoorTileSets(images);
  const looks = found.length > 0 ? found : [plainTiles()];
  let mapIndex = 0;
  let look = 0;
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

  const draw = () => {
    const tiles = looks[look];
    const rgba = renderMap(data.maps[mapIndex], tiles, { encounters: zones ? data.encounters[mapIndex] : undefined, marks });
    const image = context.createImageData(MAP_PIXELS, MAP_PIXELS);
    image.data.set(rgba);
    context.putImageData(image, 0, 0);
    mapButtons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === mapIndex)));
  };

  const mapButtons: HTMLButtonElement[] = [];
  const maps = element('div', '', { role: 'group', 'aria-label': 'Map' });
  for (let n = 0; n < MAP_COUNT; n++) {
    const button = element('button', String(n + 1), { type: 'button', 'aria-label': `Map ${n + 1}` });
    button.addEventListener('click', () => {
      mapIndex = n;
      draw();
    });
    mapButtons.push(button);
    maps.append(button);
  }

  const lookBox = element('label', 'Tiles from ');
  const select = element('select');
  looks.forEach((tiles, n) => select.append(element('option', tiles.label, { value: String(n) })));
  select.addEventListener('change', () => {
    look = Number(select.value);
    draw();
  });
  lookBox.append(select);

  const toggle = (label: string, set: (on: boolean) => void) => {
    const box = element('input', '', { type: 'checkbox' });
    box.addEventListener('change', () => {
      set(box.checked);
      draw();
    });
    const wrapper = element('label');
    wrapper.append(box, ` ${label}`);
    return wrapper;
  };
  const change = element('button', 'Use other game files', { type: 'button' });
  change.addEventListener('click', onChange);

  controls.append(
    maps,
    lookBox,
    toggle('Encounter zones', (on) => (zones = on)),
    toggle('Marked squares', (on) => (marks = on)),
    change,
  );

  canvas.addEventListener('pointermove', (event) => {
    const box = canvas.getBoundingClientRect();
    const x = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * GRID_SIZE)));
    const y = Math.min(GRID_SIZE - 1, Math.max(0, Math.floor(((event.clientY - box.top) / box.height) * GRID_SIZE)));
    const cell = y * GRID_SIZE + x;
    const map = data.maps[mapIndex];
    const group = data.encounters[mapIndex][cell];
    info.textContent = `Map ${mapIndex + 1}, column ${x + 1}, row ${y + 1}: tile ${map.tiles[cell]}${map.marked[cell] ? ', marked' : ''}, ${
      group === 255 ? 'no encounters' : `encounter group ${group}`
    }`;
  });

  window.onkeydown = (event) => {
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') {
      mapIndex = (mapIndex + (event.key === 'ArrowRight' ? 1 : MAP_COUNT - 1)) % MAP_COUNT;
      draw();
    }
  };

  root.append(heading, versions, controls, canvas, info);
  draw();
}
