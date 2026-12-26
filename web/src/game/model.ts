import type { SpellRule } from '../data/items.ts';
import type { Version } from '../data/images.ts';

export const GRID_SIZE = 30;
export const GRID_CELLS = GRID_SIZE * GRID_SIZE;
export const MAP_COUNT = 7;

export interface MapData {
  tiles: Uint8Array;
  marked: Uint8Array;
}

export interface Difference {
  kind: 'map' | 'encounter';
  index: number;
  cell: number;
  values: Partial<Record<Version, number>>;
  chosen: number;
}

export interface Message {
  text: string[];
  variants: Partial<Record<Version, string[]>>;
}

export interface Monster {
  name: string;
  stats: Uint8Array;
  variants: Partial<Record<Version, Uint8Array>>;
}

export interface Item {
  name: string;
  hands: number;
  value: number;
  category: number;
  power: number;
  size?: number;
  variants: Partial<Record<Version, Omit<Item, 'variants'>>>;
}

const RULE_VERSIONS: readonly Version[] = ['dos', 'atari-st', 'c64'];

export function rulesVersions(data: Pick<GameData, 'itemEffects' | 'spellRules'>): Version[] {
  return RULE_VERSIONS.filter((v) => data.itemEffects[v] && data.spellRules[v]);
}

export function defaultBattleRules(data: Pick<GameData, 'itemEffects' | 'spellRules'>): Version {
  return rulesVersions(data)[0] ?? 'dos';
}

export function monsterStats(monster: Monster, rulesFrom?: Version): Uint8Array {
  return (rulesFrom && monster.variants[rulesFrom]) || monster.stats;
}

export interface TerrainAttributes {
  first: Uint8Array;
  second: Uint8Array;
}

export interface StartParty {
  header: Uint8Array;
  characters: { name: string; record: Uint8Array }[];
}

export interface DungeonExtras {
  layers: Uint8Array[];
  records: Uint8Array;
}

export function itemRecord(item: Item, rulesFrom?: Version): Omit<Item, 'variants'> {
  return (rulesFrom && item.variants[rulesFrom]) || item;
}

export interface DungeonEntry {
  columns: number[];
  rows: number[];
  facing: number[];
}

export interface ItemEffects {
  protection: number[];
  damage: number;
  kind: number;
}

export interface EncounterRules {
  day: Uint8Array;
  night: Uint8Array;
  second: Uint8Array;
  step: Uint8Array;
  floor: Uint8Array;
}

export interface EncounterZone {
  fixed: number;
  entries: number[];
}

export interface EncounterGroup {
  monsters: number[];
  sizes: number[];
}

export interface Dungeon {
  map: MapData;
  variants: Partial<Record<Version, MapData>>;
  texts: Partial<Record<Version, string[]>>;
  settings: Partial<Record<Version, Uint8Array>>;
  extras: Partial<Record<Version, DungeonExtras>>;
}

export const DUNGEON_COUNT = 12;
export const ENDING_COUNT = 3;

export interface GameData {
  versions: Version[];
  maps: MapData[];
  encounters: Uint8Array[];
  differences: Difference[];
  messages: Message[];
  endings: Message[];
  startParty: Partial<Record<Version, StartParty>>;
  terrainAttributes: Partial<Record<Version, TerrainAttributes>>;
  encounterRules: Partial<Record<Version, EncounterRules>>;
  encounterZones: Partial<Record<Version, EncounterZone[]>>;
  encounterGroups: Partial<Record<Version, EncounterGroup[]>>;
  monsters: Monster[];
  items: Item[];
  itemEffects: Partial<Record<Version, ItemEffects[]>>;
  spellPrices: Partial<Record<Version, number[]>>;
  spellNames: Partial<Record<Version, string[]>>;
  spellRules: Partial<Record<Version, SpellRule[]>>;
  skills: Partial<Record<Version, { names: string[]; costs: number[] }>>;
  dungeonEntries: Partial<Record<Version, Record<string, DungeonEntry[]>>>;
  dungeons: Dungeon[];
  missing: string[];
}
