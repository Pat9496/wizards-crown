import {
  atariSkillCosts,
  atariSpellPrices,
  c64SkillCosts,
  c64SpellPrices,
  atariSpellNames,
  atariSpellRules,
  c64SpellNames,
  c64SpellRules,
} from './spells.ts';
import { AtariStDisk } from './atariSt.ts';
import { c64Files } from './c64.ts';
import { atariEncounters, atariMap, c64Encounters, c64Map, dosEncounters, dosMap } from './grids.ts';
import { atariTerrainAttributes, c64TerrainAttributes, dosTerrainAttributes } from './terrain.ts';
import { atariStartParty, dosStartParty } from './party.ts';
import { encounterGroups } from './encounterGroups.ts';
import { atariEncounterRules, atariEncounterZones, c64EncounterZones, dosEncounterZones, encounterRules } from './encounterRules.ts';
import { c64DungeonSettings, dungeonExtras, dungeonSettings } from './dungeonData.ts';
import { atariDungeonTexts, c64DungeonTexts, dosDungeonTexts } from './dungeonTexts.ts';
import { versions, type GameImages, type Version } from './images.ts';
import { atariPages, atariScreen, c64Screen, dosScreen } from './screens.ts';
import { dosDungeonEntries } from './dungeonEntries.ts';
import {
  atariItems,
  c64Items,
  dosItems,
  dosSkillTable,
  dosSpellNames,
  dosSpellPrices,
  dosSpellRules,
  atariWeaponStats,
  c64WeaponStats,
  dosWeaponStats,
  ITEM_COUNT,
  type ItemRecord,
} from './items.ts';
import { atariMonsters, c64Monsters, dosMonsters, MONSTER_COUNT, type MonsterRecord } from './monsters.ts';
import {
  DUNGEON_COUNT,
  GRID_CELLS,
  ENDING_COUNT,
  MAP_COUNT,
  type Difference,
  type Dungeon,
  type GameData,
  type MapData,
  type Item,
  type Message,
  type Monster,
} from '../game/model.ts';

const ST_FOLDER = 'WIZARD.DAT';
const MESSAGE_COUNT = 3;

type Candidates<T> = Partial<Record<Version, T>>;

function loadVersion<T>(candidates: Candidates<T>[], index: number, version: Version, read: () => T): void {
  candidates[index] = { ...candidates[index], [version]: read() };
}

function vote(values: Candidates<number>, order: Version[]): number {
  const counts = new Map<number, number>();
  for (const v of order) if (values[v] !== undefined) counts.set(values[v], (counts.get(values[v]) ?? 0) + 1);
  let best = -1;
  let bestCount = 0;
  for (const v of order) {
    const value = values[v];
    if (value !== undefined && counts.get(value)! > bestCount) {
      best = value;
      bestCount = counts.get(value)!;
    }
  }
  return best;
}

function merge(
  kind: 'map' | 'encounter',
  index: number,
  cells: Candidates<Uint8Array>,
  order: Version[],
  differences: Difference[],
): Uint8Array {
  const out = new Uint8Array(GRID_CELLS);
  for (let cell = 0; cell < GRID_CELLS; cell++) {
    const values: Candidates<number> = {};
    for (const v of order) if (cells[v]) values[v] = cells[v][cell]!;
    out[cell] = kind === 'encounter' ? values[order.find((v) => values[v] !== undefined)!]! : vote(values, order);
    if (new Set(Object.values(values)).size > 1) differences.push({ kind, index, cell, values, chosen: out[cell] });
  }
  return out;
}

export function loadGameData(images: GameImages): GameData {
  const found = versions(images);
  if (found.length === 0) throw new Error("No version of Wizard's Crown with readable maps was found");
  const st = images.data ? new AtariStDisk(images.data) : undefined;
  const c64 = c64Files(images);
  const tiles: Candidates<Uint8Array>[] = [];
  const marks: Candidates<Uint8Array>[] = [];
  const encounters: Candidates<Uint8Array>[] = [];
  const addMap = (index: number, version: Version, map: MapData) => {
    loadVersion(tiles, index, version, () => map.tiles);
    loadVersion(marks, index, version, () => map.marked);
  };
  for (let n = 0; n < MAP_COUNT; n++) {
    if (images.dos) {
      addMap(n, 'dos', dosMap(images.dos.read(`map${n}`)));
      loadVersion(encounters, n, 'dos', () => dosEncounters(images.dos!.read(`enc${n}`)));
    }
    if (st && found.includes('atari-st')) {
      addMap(n, 'atari-st', atariMap(st.read(`${ST_FOLDER}/MAP.${n}`)));
      loadVersion(encounters, n, 'atari-st', () => atariEncounters(st.read(`${ST_FOLDER}/ENCOUN.${n}`)));
    }
    if (c64) {
      addMap(n, 'c64', c64Map(c64.read(`MAP${n}`)));
      loadVersion(encounters, n, 'c64', () => c64Encounters(c64.read(`ENCOUNTER${n}`)));
    }
  }
  const differences: Difference[] = [];
  const missing: string[] = [];
  const messages: Message[] = [];
  for (let m = 1; m <= MESSAGE_COUNT; m++) {
    const variants: Message['variants'] = {};
    if (images.dos) variants.dos = dosScreen(images.dos.read(m === 1 ? 'dunmess.src' : `dunmess${m}.src`));
    if (st && found.includes('atari-st')) variants['atari-st'] = atariScreen(st.read(`${ST_FOLDER}/DUNMESS.${m}`));
    if (c64?.exists(m === 1 ? 'DUNMESS' : `DUNMESS${m}`)) variants.c64 = c64Screen(c64.read(m === 1 ? 'DUNMESS' : `DUNMESS${m}`));
    messages.push({ text: variants[found.find((v) => variants[v])!]!, variants });
  }
  const atariEndings = st && found.includes('atari-st') ? atariPages(st.read(`${ST_FOLDER}/FM.0`)) : [];
  const endings: Message[] = Array.from({ length: ENDING_COUNT }, (_, m) => {
    const variants: Message['variants'] = {};
    if (images.dos) variants.dos = dosScreen(images.dos.read(`fm${m + 1}.src`));
    if (atariEndings[m]) variants['atari-st'] = atariEndings[m];
    if (c64?.exists(`FM${m + 1}`)) variants.c64 = c64Screen(c64.read(`FM${m + 1}`));
    return { text: variants[found.find((v) => variants[v])!]!, variants };
  });
  const startParty: GameData['startParty'] = {};
  if (images.dos) startParty.dos = dosStartParty(images.dos.read('party1.dst'), images.dos.read('party2.dst'));
  if (st && found.includes('atari-st')) startParty['atari-st'] = atariStartParty(st.read(`${ST_FOLDER}/PARTY.DAT`));
  const terrainAttributes: GameData['terrainAttributes'] = {};
  if (images.dos) terrainAttributes.dos = dosTerrainAttributes(images.dos);
  if (st && found.includes('atari-st')) terrainAttributes['atari-st'] = atariTerrainAttributes(st);
  if (c64?.exists('MON.INIT')) terrainAttributes.c64 = c64TerrainAttributes(c64);
  const rules: GameData['encounterRules'] = {};
  if (images.dos) rules.dos = encounterRules(images.dos.read('wc.exe'));
  const atariProgram =
    images.program && found.includes('atari-st') ? new AtariStDisk(images.program).read('WIZARD.DAT/WIZAR.PRG') : undefined;
  if (atariProgram) rules['atari-st'] = atariEncounterRules(atariProgram);
  if (c64?.exists('INN')) rules.c64 = encounterRules(c64.read('INN'));
  const zones: GameData['encounterZones'] = {};
  if (images.dos) zones.dos = dosEncounterZones(images.dos.read('e000e104.dat'));
  if (atariProgram) zones['atari-st'] = atariEncounterZones(atariProgram);
  if (c64?.exists('INN')) {
    try {
      zones.c64 = c64EncounterZones(c64.read('INN'));
    } catch {
      missing.push('The C64 encounter zone entries cannot be unpacked from this copy (its INN file differs from the disks)');
    }
  }
  const groups: GameData['encounterGroups'] = {};
  if (images.dos) groups.dos = encounterGroups(images.dos.read('encount.dat'));
  if (st && found.includes('atari-st')) groups['atari-st'] = encounterGroups(st.read(`${ST_FOLDER}/MONSTBLS.DAT`));
  if (c64?.exists('MONSTER')) groups.c64 = encounterGroups(c64.read('MONSTER'));
  const tables: Partial<Record<Version, MonsterRecord[]>> = {};
  if (images.dos) tables.dos = dosMonsters(images.dos.read('monsrec.dat'));
  if (st && found.includes('atari-st')) tables['atari-st'] = atariMonsters(st.read(`${ST_FOLDER}/MONSTBLS.DAT`));
  if (c64?.exists('MONSTER')) tables.c64 = c64Monsters(c64.read('MONSTER'));
  const monsters: Monster[] = Array.from({ length: MONSTER_COUNT }, (_, k) => {
    const variants: Monster['variants'] = {};
    for (const v of found) if (tables[v]) variants[v] = tables[v][k].stats;
    const first = found.find((v) => tables[v])!;
    return { name: tables[first]![k].name, stats: variants[first]!, variants };
  });
  const itemTables: Partial<Record<Version, ItemRecord[]>> = {};
  if (images.dos) itemTables.dos = dosItems(images.dos.read('wc.exe'));
  if (st && found.includes('atari-st')) itemTables['atari-st'] = atariItems(st.read(`${ST_FOLDER}/ITEMDATA.DAT`));
  if (c64?.exists('ITEMDATA')) itemTables.c64 = c64Items(c64.read('ITEMDATA'));
  const itemEffects: GameData['itemEffects'] = {};
  if (images.dos) itemEffects.dos = dosWeaponStats(images.dos.read('wc.exe'));
  if (st && found.includes('atari-st')) itemEffects['atari-st'] = atariWeaponStats(st.read(`${ST_FOLDER}/ITEMDATA.DAT`));
  if (c64?.exists('ITEMDATA')) itemEffects.c64 = c64WeaponStats(c64.read('ITEMDATA'));
  const spellPrices: GameData['spellPrices'] = {};
  if (images.dos) spellPrices.dos = dosSpellPrices(images.dos.read('wc.exe'));
  if (atariProgram) spellPrices['atari-st'] = atariSpellPrices(atariProgram);
  if (c64?.exists('INN')) spellPrices.c64 = c64SpellPrices(c64.read('INN').subarray(2));
  const spellRules: GameData['spellRules'] = {};
  if (images.dos) spellRules.dos = dosSpellRules(images.dos.read('wc.exe'));
  if (atariProgram) spellRules['atari-st'] = atariSpellRules(atariProgram);
  if (c64?.exists('W')) spellRules.c64 = c64SpellRules(c64.read('W').subarray(2));
  const spellNames: GameData['spellNames'] = {};
  if (images.dos) spellNames.dos = dosSpellNames(images.dos.read('wc.exe'));
  if (st && found.includes('atari-st')) spellNames['atari-st'] = atariSpellNames(st.read(`${ST_FOLDER}/TEXTAND.STR`));
  if (c64?.exists('MONSTER')) spellNames.c64 = c64SpellNames(c64.read('MONSTER'));
  const skills: GameData['skills'] = {};
  if (images.dos) skills.dos = dosSkillTable(images.dos.read('wc.exe'));
  if (c64?.exists('INN') && skills.dos) skills.c64 = { names: skills.dos.names, costs: c64SkillCosts(c64.read('INN').subarray(2)) };
  if (atariProgram && skills.dos) skills['atari-st'] = { names: skills.dos.names, costs: atariSkillCosts(atariProgram) };
  const dungeonEntries: GameData['dungeonEntries'] = {};
  if (images.dos) dungeonEntries.dos = dosDungeonEntries(images.dos.read('wc.exe'));
  const items: Item[] = Array.from({ length: ITEM_COUNT }, (_, k) => {
    const variants: Item['variants'] = {};
    for (const v of found) if (itemTables[v]) variants[v] = itemTables[v][k]!;
    return { ...variants[found.find((v) => variants[v])!]!, variants };
  });
  const dungeons: Dungeon[] = Array.from({ length: DUNGEON_COUNT }, (_, d) => {
    const letter = String.fromCharCode(65 + d);
    const variants: Dungeon['variants'] = {};
    if (images.dos) variants.dos = dosMap(images.dos.read(`dmap${letter.toLowerCase()}.src`));
    if (st && found.includes('atari-st')) variants['atari-st'] = atariMap(st.read(`${ST_FOLDER}/DUNXMAP.${letter}`));
    if (c64?.exists(`DUNMAP ${letter}`)) variants.c64 = c64Map(c64.read(`DUNMAP ${letter}`));
    const texts: Dungeon['texts'] = {};
    if (images.dos) texts.dos = dosDungeonTexts(images.dos.read(`dun${letter.toLowerCase()}ptab.msg`));
    if (st && found.includes('atari-st')) texts['atari-st'] = atariDungeonTexts(st.read(`${ST_FOLDER}/DUNXTEX.${letter}`));
    if (c64?.exists(`DUNGEON${letter}`)) texts.c64 = c64DungeonTexts(c64.read(`DUNGEON${letter}`));
    const settings: Dungeon['settings'] = {};
    const extras: Dungeon['extras'] = {};
    if (images.dos) {
      settings.dos = dungeonSettings(images.dos.read(`ddat${letter.toLowerCase()}.src`));
      extras.dos = dungeonExtras(images.dos.read(`hardata${letter.toLowerCase()}.src`));
    }
    if (st && found.includes('atari-st')) {
      settings['atari-st'] = dungeonSettings(st.read(`${ST_FOLDER}/DUNDATA.${letter}`));
      extras['atari-st'] = dungeonExtras(st.read(`${ST_FOLDER}/DUNXDAT.${letter}`));
    }
    if (c64?.exists(`DUNDATA${letter}`)) settings.c64 = c64DungeonSettings(c64.read(`DUNDATA${letter}`));
    return { map: variants[found.find((v) => variants[v])!]!, variants, texts, settings, extras };
  });
  return {
    versions: found,
    maps: Array.from({ length: MAP_COUNT }, (_, n) => ({
      tiles: merge('map', n, tiles[n], found, differences),
      marked: merge('map', n, marks[n], found, differences),
    })),
    encounters: Array.from({ length: MAP_COUNT }, (_, n) => merge('encounter', n, encounters[n], found, differences)),
    differences,
    messages,
    endings,
    startParty,
    terrainAttributes,
    encounterRules: rules,
    encounterZones: zones,
    encounterGroups: groups,
    monsters,
    items,
    itemEffects,
    spellPrices,
    spellNames,
    spellRules,
    skills,
    dungeonEntries,
    dungeons,
    missing,
  };
}
