import { enhancePicture } from './enhance.ts';
import type { Picture } from './picture.ts';
import type { Rgb } from './shapes.ts';

const SKY_DARK = 12;
const SKY_LIGHT = 9;
const SKY_SPECK = 6;
const BOLT = 14;
const SKY_COLOURS: ReadonlySet<number> = new Set([SKY_DARK, SKY_LIGHT, SKY_SPECK]);
const GRADIENT_DARK: Rgb = [0, 52, 96];
const GRADIENT_LIGHT: Rgb = [118, 154, 194];
const GLOW: Rgb = [196, 224, 255];
const CORE: Rgb = [255, 255, 255];
const TONE_STEPS = 24;
const GLOW_STEPS = 6;
const BLUR_RADIUS = 7;
const GLOW_REACH = 5;
const GLOW_STRENGTH = 0.8;
const GLOW_SPREAD = 6;
const BOLT_AREA_WIDTH = 72;
const BOLT_AREA_HEIGHT = 112;
const MIN_BOLT = 30;
const MAX_COLOURS = 256;

export function skyGradient(tone: number): Rgb {
  const t = Math.max(0, Math.min(1, tone));
  return GRADIENT_DARK.map((dark, c) => Math.round(dark + (GRADIENT_LIGHT[c] - dark) * t)) as Rgb;
}

function neighbours(x: number, y: number, width: number, height: number, diagonal: boolean): number[] {
  const out: number[] = [];
  for (let dy = -1; dy <= 1; dy++)
    for (let dx = -1; dx <= 1; dx++) {
      if ((dx === 0 && dy === 0) || (!diagonal && dx !== 0 && dy !== 0)) continue;
      const nx = x + dx;
      const ny = y + dy;
      if (nx >= 0 && ny >= 0 && nx < width && ny < height) out.push(ny * width + nx);
    }
  return out;
}

export function findSky(picture: Picture, width: number): Uint8Array {
  const height = picture.pixels.length / width;
  const sky = new Uint8Array(picture.pixels.length);
  const queue: number[] = [];
  for (let x = 0; x < width; x++)
    if (SKY_COLOURS.has(picture.pixels[x])) {
      sky[x] = 1;
      queue.push(x);
    }
  for (let at = 0; at < queue.length; at++) {
    const index = queue[at];
    for (const next of neighbours(index % width, Math.floor(index / width), width, height, false))
      if (!sky[next] && SKY_COLOURS.has(picture.pixels[next])) {
        sky[next] = 1;
        queue.push(next);
      }
  }
  return sky;
}

export function findBolts(picture: Picture, width: number, sky: Uint8Array): Uint8Array {
  const height = picture.pixels.length / width;
  const bolts = new Uint8Array(picture.pixels.length);
  const seen = new Uint8Array(picture.pixels.length);
  for (let y = 0; y < Math.min(height, BOLT_AREA_HEIGHT); y++)
    for (let x = 0; x < Math.min(width, BOLT_AREA_WIDTH); x++) {
      const start = y * width + x;
      if (seen[start] || picture.pixels[start] !== BOLT) continue;
      const part = [start];
      seen[start] = 1;
      let open = true;
      for (let at = 0; at < part.length; at++) {
        const index = part[at];
        for (const next of neighbours(index % width, Math.floor(index / width), width, height, true)) {
          if (picture.pixels[next] === BOLT) {
            if (!seen[next]) {
              seen[next] = 1;
              part.push(next);
            }
          } else if (!sky[next]) open = false;
        }
      }
      if (open && part.length >= MIN_BOLT) for (const index of part) bolts[index] = 1;
    }
  return bolts;
}

function blurAxis(values: Float64Array, width: number, height: number, vertical: boolean): Float64Array {
  const out = new Float64Array(values.length);
  const length = vertical ? height : width;
  const lines = vertical ? width : height;
  for (let line = 0; line < lines; line++) {
    const at = (i: number) => (vertical ? i * width + line : line * width + i);
    let sum = 0;
    for (let i = 0; i < Math.min(length, BLUR_RADIUS + 1); i++) sum += values[at(i)];
    for (let i = 0; i < length; i++) {
      out[at(i)] = sum;
      const add = i + BLUR_RADIUS + 1;
      const drop = i - BLUR_RADIUS;
      if (add < length) sum += values[at(add)];
      if (drop >= 0) sum -= values[at(drop)];
    }
  }
  return out;
}

export function skyTones(picture: Picture, width: number, sky: Uint8Array, bolts: Uint8Array): Float64Array {
  const height = picture.pixels.length / width;
  let value: Float64Array = new Float64Array(picture.pixels.length);
  let weight: Float64Array = new Float64Array(picture.pixels.length);
  for (let i = 0; i < value.length; i++) {
    if (!sky[i] || bolts[i]) continue;
    const colour = picture.pixels[i];
    weight[i] = 1;
    value[i] = colour === SKY_LIGHT ? 1 : colour === SKY_SPECK ? 0.5 : 0;
  }
  for (let pass = 0; pass < 2; pass++) {
    value = blurAxis(blurAxis(value, width, height, false), width, height, true);
    weight = blurAxis(blurAxis(weight, width, height, false), width, height, true);
  }
  const tones = new Float64Array(value.length);
  for (let i = 0; i < tones.length; i++) tones[i] = weight[i] > 0 ? value[i] / weight[i] : 0;
  return tones;
}

function boltDistances(bolts: Uint8Array, width: number): Float64Array {
  const height = bolts.length / width;
  const distance = new Float64Array(bolts.length).fill(Infinity);
  for (let i = 0; i < bolts.length; i++) {
    if (!bolts[i]) continue;
    const bx = i % width;
    const by = Math.floor(i / width);
    for (let y = Math.max(0, by - GLOW_REACH); y <= Math.min(height - 1, by + GLOW_REACH); y++)
      for (let x = Math.max(0, bx - GLOW_REACH); x <= Math.min(width - 1, bx + GLOW_REACH); x++) {
        const d = Math.hypot(x - bx, y - by);
        if (d < distance[y * width + x]) distance[y * width + x] = d;
      }
  }
  return distance;
}

function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return from.map((value, c) => Math.round(value + (to[c] - value) * amount)) as Rgb;
}

export function enhanceTitle(picture: Picture, width: number): Picture {
  const base = enhancePicture(picture, width);
  const sky = findSky(picture, width);
  const bolts = findBolts(picture, width, sky);
  const tones = skyTones(picture, width, sky, bolts);
  const distance = boltDistances(bolts, width);
  const palette = [...base.palette];
  const pixels = new Uint8Array(base.pixels);
  const indices = new Map<number, number>();
  const indexOf = (key: number, colour: Rgb): number => {
    let index = indices.get(key);
    if (index === undefined) {
      if (palette.length >= MAX_COLOURS) throw new Error('The title picture needs more than 256 colours');
      index = palette.length;
      palette.push(colour);
      indices.set(key, index);
    }
    return index;
  };
  for (let i = 0; i < pixels.length; i++) {
    if (bolts[i]) {
      pixels[i] = indexOf(-1, CORE);
      continue;
    }
    if (!sky[i]) continue;
    const step = Math.round(tones[i] * (TONE_STEPS - 1));
    const lit = Number.isFinite(distance[i]) ? GLOW_STRENGTH * Math.exp(-(distance[i] * distance[i]) / GLOW_SPREAD) : 0;
    const glow = Math.round(lit * GLOW_STEPS);
    const sky0 = skyGradient(step / (TONE_STEPS - 1));
    pixels[i] = indexOf(step * (GLOW_STEPS + 1) + glow, glow === 0 ? sky0 : mix(sky0, GLOW, glow / GLOW_STEPS));
  }
  return { palette, pixels };
}
