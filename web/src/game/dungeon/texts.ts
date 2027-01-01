import { dataSegment } from '../dosMachine.ts';

const MAX_TEXT = 500;
const LOW_CONTROL = 2;
const HIGH_BIT = 0x7f;

export const TEXT_LAYOUT = {
  camp: {
    statuses: [0x3790, 0x3795, 0x379e],
    separator: 0x746,
    times: [0x17e8, 0x17f3, 0x17fe, 0x1809, 0x1814, 0x181f],
    menu: [0x4f59, 0x4f6b, 0xff2, 0x4f90, 0x4fa5, 0x4fbb, 0x106f],
    exit: 0x5002,
    leave: 0x5157,
    destroyed: [0x517d, 0x51a5, 0x51c9, 0x5157],
    noItems: 0x520d,
    clockError: 0x182a,
    firstAid: 0x501f,
    pray: 0x50a5,
    cure: 0x50e0,
  },
  alter: {
    header: [0x1429, 0x1441],
    marker: 0x12f6,
    statuses: [0x37a3, 0x37af, 0x37bb],
    who: 0x56a0,
    statusOne: [0x56d5, 0x56e3],
    statusParty: 0x56e3,
    active: 0x578d,
    visibility: [0x54e6, 0x54fb],
    poor: 0x54f2,
    order: [0x5504, 0x5515],
  },
  command: {
    helpFooter: 0x56ff,
    checkWho: 0x1401,
    spells: 0x5b2d,
    spellFails: 0x5a87,
    noResponse: 0x5b5f,
  },
  movement: {
    water: 0x59f2,
  },
  search: {
    nothing: 0x37db,
    trap: 0x5a08,
  },
  door: {
    locked: 0x5a55,
    spell: 0x5a63,
    spellFails: 0x5a87,
    pick: 0x5a98,
    noPicks: 0x5abe,
    force: 0x5af1,
    fails: 0x5b18,
  },
  sheet: {
    name: 0x1474,
    strength: 0x14cb,
    seriousInjury: 0x14d1,
    dexterity: 0x14e2,
    injury: 0x14e8,
    intelligence: 0x14f9,
    currentLife: 0x14ff,
    life: 0x1510,
    experience: 0x1516,
    coins: [0x1527, 0x1531, 0x153b, 0x1545],
    itemName: 0x162e,
    readiedSize: 0x1638,
    yes: 0x158d,
    no: 0x1591,
    sizes: [0x164c, 0x1650, 0x1654],
    prompt: [0x13aa, 0x13d0],
    itemPrompt: [0x154f, 0x1561, 0x1573],
    selectWho: 0x1401,
    secondExperience: 0x112c,
    power: 0x15bb,
    morale: 0x15c9,
    karma: 0x15d5,
    prayer: 0x15e3,
    pressKey: 0x18bd,
    evaluated: 0x1669,
    defense: 0x167d,
    shield: 0x168d,
    attack: 0x169f,
    kinds: [0x173a, 0x173f, 0x1743, 0x174a, 0x1759, 0x175f],
    spellOf: 0x16ae,
    plus: 0x16b8,
    mapNotice: 0x6a58,
    drop: 0x1776,
    where: 0x1789,
    refused: 0x17d1,
    tradePrompt: 0x1595,
    tradeHow: 0x18aa,
    coinNames: [0x183b, 0x1842, 0x1849, 0x1852],
    question: 0x18ba,
    tradeErrors: [0x185f, 0x186d, 0x1886],
    readyErrors: [0x16bf, 0x16de, 0x16f2, 0x1713],
  },
  fight: {
    injury: 0x239d,
    bleeding: 0x23a5,
    life: 0x23af,
    typeOrder: 0x23b5,
    help: 0x23c7,
  },
  help: [0x5521, 0x5535, 0x554a, 0x556f, 0x5584, 0x55a5, 0x55cb, 0x55d8, 0x55f6, 0x5613, 0x563a, 0x5660],
} as const;

type Layout = number | readonly Layout[] | { readonly [key: string]: Layout };

export type Texts<L> = L extends number ? string : { -readonly [K in keyof L]: Texts<L[K]> };

export type DungeonTexts = Texts<typeof TEXT_LAYOUT>;

function blank(layout: Layout): unknown {
  if (typeof layout === 'number') return '';
  if (Array.isArray(layout)) return layout.map(blank);
  return Object.fromEntries(Object.entries(layout).map(([key, value]) => [key, blank(value)]));
}

export function readText(image: Uint8Array, at: number): string {
  let text = '';
  for (let n = 0; n < MAX_TEXT && at + n < image.length; n++) {
    const code = image[at + n] & HIGH_BIT;
    if (code === 0) break;
    if (code > LOW_CONTROL) text += String.fromCharCode(code);
  }
  return text.trim();
}

function fill(target: unknown, layout: Layout, image: Uint8Array): void {
  const slots = target as Record<string, unknown>;
  for (const [key, value] of Object.entries(layout)) {
    if (typeof value === 'number') slots[key] = readText(image, value);
    else fill(slots[key], value as Layout, image);
  }
}

export const dungeonTexts = blank(TEXT_LAYOUT) as DungeonTexts;

let installedFrom: Uint8Array | undefined;

export function installDungeonTexts(exe: Uint8Array): void {
  if (installedFrom === exe) return;
  fill(dungeonTexts, TEXT_LAYOUT, dataSegment(exe));
  installedFrom = exe;
}
