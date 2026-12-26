import type { Version } from '../../data/images.ts';
import { defaultBattleRules, itemRecord, type GameData } from '../model.ts';
import { COIN_KINDS, COIN_OFFSET, EMPTY_SLOT, ITEM_BYTES, ITEM_OFFSET, ITEM_SLOTS } from '../town.ts';

export interface SheetItem {
  name: string;
  hands: number;
  category: number;
  power: number;
  size: number | undefined;
  protection: readonly number[];
  damage: number;
  kind: number;
}

export interface SheetData {
  items: readonly SheetItem[];
  skills: readonly string[];
  spells: readonly string[];
}

export function sheetData(data: GameData, rulesFrom?: Version): SheetData {
  const version = rulesFrom ?? defaultBattleRules(data);
  const effects = data.itemEffects[version];
  return {
    items: data.items.map((item, id) => {
      const record = itemRecord(item, version);
      const effect = effects?.[id];
      return {
        name: record.name,
        hands: record.hands,
        category: record.category,
        power: record.power,
        size: record.size,
        protection: effect?.protection ?? [0, 0, 0, 0, 0],
        damage: effect?.damage ?? 0,
        kind: effect?.kind ?? 0,
      };
    }),
    skills: data.skills[version]?.names ?? [],
    spells: data.spellNames[version] ?? [],
  };
}

export type SheetScreen =
  | 'page'
  | 'second'
  | 'items'
  | 'readyError'
  | 'drop'
  | 'where'
  | 'pick'
  | 'refused'
  | 'evaluated'
  | 'map'
  | 'coinsPick'
  | 'coins'
  | 'amount'
  | 'coinError';

export interface SheetDialog {
  step: 'sheet';
  character: number;
  screen?: SheetScreen | undefined;
  cursor?: number | undefined;
  list?: number[] | undefined;
  rows?: boolean[] | undefined;
  target?: number | undefined;
  typed?: string | undefined;
}

export interface SheetInn {
  items: Uint8Array;
  count: number;
}

export interface SheetContext {
  data: SheetData;
  records: Uint8Array[];
  torches: number[];
  inn: SheetInn;
  roster(excluded: number | undefined): string[];
  member(key: number): number | undefined;
}

export interface SheetStep {
  dialog: SheetDialog | undefined;
  texts: string[];
}

export const SHEET_TEXTS = {
  name: 'Name :',
  strength: 'Str :',
  seriousInjury: 'Serious injury:',
  dexterity: 'Dex :',
  injury: 'Injury        :',
  intelligence: 'Int :',
  currentLife: 'Current life  :',
  life: 'Life:',
  experience: 'Current exp   :',
  coins: ['Copper  :', 'Silver  :', 'Electrum:', 'Gold    :'],
  itemName: 'Item name',
  readiedSize: 'Readied Size',
  yes: 'Yes',
  no: 'No',
  sizes: ['Sml', 'Med', 'Lrg'],
  prompt: ['Ready, transfer, and evaluate items,', 'Trade coins, Next page, or eXit'],
  itemPrompt: ['\u0018  \u0019  Ready,', 'Transfer,', 'Drop,Evaluate, or eXit'],
  selectWho: 'Select which character (a-h) or eXit',
  secondExperience: 'Experience',
  power: 'Current Power',
  morale: 'Morale Lost',
  karma: 'Current Karma',
  prayer: 'Prayer Level',
  pressKey: 'Press any key to continue.',
  evaluated: 'Evaluated :',
  defense: 'Defense Ratings',
  shield: 'Shield defense',
  attack: 'Attack ratings',
  kinds: ['Bash', 'Cut', 'Thrust', 'Physical Magic', 'Magic', 'Life Blast'],
  spellOf: 'Spell of',
  plus: 'plus',
  mapNotice: 'Press any key to unready the map.',
  drop: 'Drop item (y/n)',
  where: 'To a Character or to the Inn ?',
  refused: 'Item not transferred',
  tradePrompt: '\u0018  \u0019  Trade, or eXit',
  tradeHow: 'Trade how much',
  coinNames: ['Copper', 'Silver', 'Electrum', 'Gold'],
  question: '?',
  tradeErrors: ['None to trade', "You don't have that many", 'Only 250 coins can be carried'],
  readyErrors: [
    'Only one weapon may be readied',
    'Not enough strength',
    'Only one large item may be ready',
    'Not enough space left in hands',
  ],
} as const;

const KEY_EXIT = 0x78;
const KEY_NEXT = 0x6e;
const KEY_READY = 0x72;
const KEY_TRADE = 0x74;
const KEY_EVALUATE = 0x65;
const KEY_DROP = 0x64;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const KEY_CHARACTER = 0x63;
const KEY_INN = 0x69;
const KEY_ENTER = 13;
const KEY_BACKSPACE = 8;
const KEY_ZERO = 0x30;
const KEY_NINE = 0x39;
const HIGH_BIT = 0x80;
const KEYS_UP = [0x38, 0xc8];
const KEYS_DOWN = [0x32, 0xd0];
const UPPER_FIRST = 0x41;
const UPPER_LAST = 0x5a;
const CASE_BIT = 0x20;

const STRENGTH = 0x15;
const DEXTERITY = 0x16;
const INTELLIGENCE = 0x17;
const LIFE_MAXIMUM = 0x18;
const LIFE_CURRENT = 0x19;
const EXPERIENCE = 0x1a;
const INJURY = 0x1d;
const SERIOUS_INJURY = 0x1e;
const HANDS = 0x23;
const POWER = 0x20;
const MORALE = 0x21;
const PRAYER = 0x22;
const KARMA = 0x2b;
const SKILL_FIRST = 0x31;
const SKILL_COUNT = 30;
const KARMA_SKILL = 0x4d;
const POWER_SKILL = 0x4e;
const EVALUATE_SKILL = 0x4b;
const SLOT_ID = 0;
const SLOT_PART = 1;
const SLOT_SPELL = 2;
const SLOT_SKILL = 4;
const SLOT_BONUS = 5;
const SLOT_HANDS = 6;
const SLOT_FLAGS = 7;
const READIED = 0x80;
const FIRST_WEAPON = 26;
const LAST_WEAPON = 48;
const FIRST_ARMOUR = 51;
const LAST_ARMOUR = 57;
const BUCKLER = 49;
const SHIELD = 50;
const TORCH = 2;
const MAP = 84;
const WEAPON_READY = 0x04;
const ARMOUR_READY = 0x08;
const HAND_MASK = 3;
const ARMOUR_CATEGORY = 13;
const CROWBAR_CATEGORY = 23;
const SHIELD_CATEGORY = 8;
const LAST_WEAPON_CATEGORY = 7;
const MODIFIER_LAST = 0x7f;
const MAGIC_FIRST = 0x8c;
const MAGIC_LAST = 0x91;
const NO_PART = 0xff;
const NO_SPELL = 0xff;
const NO_SKILL = 0xff;
const IDENTIFY_DRAW = 100;
const MISTAKE = 0x7e;
const CARRY_LIMIT = 250;
const DIGITS = 3;
const ROW_COUNT = 10;
const INN_SLOTS = 18;
const SIZE_LIMIT = 5;
const LARGE_LIMIT = 2;
const COIN_ROWS = COIN_KINDS;

function signedByte(value: number): number {
  return value > 0x7f ? value - 0x100 : value;
}

function keyLetter(key: number): number {
  return key >= UPPER_FIRST && key <= UPPER_LAST ? key | CASE_BIT : key;
}

export function recordName(record: Uint8Array): string {
  let name = '';
  for (const byte of record) {
    if (byte === 0) break;
    const code = byte & 0x7f;
    if (code > 2) name += String.fromCharCode(code);
  }
  return name.trim();
}

function slotAt(record: Uint8Array, slot: number): Uint8Array {
  const at = ITEM_OFFSET + slot * ITEM_BYTES;
  return record.subarray(at, at + ITEM_BYTES);
}

export function sizeClass(item: SheetItem): number {
  if (item.size !== undefined) return item.size;
  if (item.category === ARMOUR_CATEGORY) return 2;
  if (item.category >= 1 && item.category <= LAST_WEAPON_CATEGORY) return 1;
  if (item.category === SHIELD_CATEGORY) return item.hands > 0 ? 1 : 0;
  return item.category === CROWBAR_CATEGORY ? 1 : 0;
}

function itemOf(data: SheetData, id: number): SheetItem | undefined {
  return data.items[id];
}

function nameOf(data: SheetData, id: number): string {
  return (itemOf(data, id)?.name ?? '').trim();
}

function itemList(record: Uint8Array): number[] {
  const list: number[] = [];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) if (record[ITEM_OFFSET + slot * ITEM_BYTES] !== EMPTY_SLOT) list.push(slot);
  return list;
}

function itemRows(data: SheetData, record: Uint8Array): string[] {
  const texts: string[] = [SHEET_TEXTS.itemName, SHEET_TEXTS.readiedSize];
  for (let slot = 0; slot < ITEM_SLOTS; slot++) {
    const item = slotAt(record, slot);
    if (item[SLOT_ID] === EMPTY_SLOT) continue;
    texts.push(...itemLine(data, item));
  }
  return texts;
}

function itemLine(data: SheetData, item: Uint8Array): string[] {
  const texts: string[] = [];
  const part = item[SLOT_PART];
  if (part <= MODIFIER_LAST || (part >= MAGIC_FIRST && part <= MAGIC_LAST)) texts.push(nameOf(data, part & 0x7f));
  texts.push(nameOf(data, item[SLOT_ID]));
  texts.push((item[SLOT_FLAGS] & READIED) !== 0 ? SHEET_TEXTS.yes : SHEET_TEXTS.no);
  const size = itemOf(data, item[SLOT_ID]);
  texts.push(SHEET_TEXTS.sizes[size ? sizeClass(size) : 0]);
  return texts.filter((text) => text !== '');
}

function firstPage(data: SheetData, record: Uint8Array): string[] {
  const texts: string[] = [
    SHEET_TEXTS.name,
    recordName(record),
    SHEET_TEXTS.strength,
    String(record[STRENGTH]),
    SHEET_TEXTS.seriousInjury,
    String(record[SERIOUS_INJURY]),
    SHEET_TEXTS.dexterity,
    String(record[DEXTERITY]),
    SHEET_TEXTS.injury,
    String(record[INJURY]),
    SHEET_TEXTS.intelligence,
    String(record[INTELLIGENCE]),
    SHEET_TEXTS.currentLife,
    String(record[LIFE_CURRENT]),
    SHEET_TEXTS.life,
    String(record[LIFE_MAXIMUM]),
    SHEET_TEXTS.experience,
    String(record[EXPERIENCE]),
  ];
  for (let kind = 0; kind < COIN_KINDS; kind++) texts.push(SHEET_TEXTS.coins[kind], String(record[COIN_OFFSET + kind]));
  texts.push(...itemRows(data, record));
  return texts;
}

function secondPage(data: SheetData, record: Uint8Array): string[] {
  const texts: string[] = [recordName(record)];
  for (let skill = 0; skill < SKILL_COUNT; skill++) {
    const value = record[SKILL_FIRST + skill];
    if (value > 0) texts.push((data.skills[skill] ?? '').trim(), String(value));
  }
  texts.push(SHEET_TEXTS.secondExperience, String(record[EXPERIENCE]));
  if (record[POWER_SKILL] > 0) texts.push(SHEET_TEXTS.power, String(record[POWER]));
  if (record[MORALE] > 0) texts.push(SHEET_TEXTS.morale, String(record[MORALE]));
  if (record[KARMA_SKILL] > 0) texts.push(SHEET_TEXTS.karma, String(record[KARMA]), SHEET_TEXTS.prayer, String(record[PRAYER]));
  texts.push(SHEET_TEXTS.pressKey);
  return texts.filter((text) => text !== '');
}

function filledRows(count: number): boolean[] {
  return Array.from({ length: ROW_COUNT }, (_, row) => row < count);
}

function blank(rows: readonly boolean[], row: number): boolean {
  return row < 0 || row >= rows.length ? true : !rows[row];
}

function lastRow(rows: readonly boolean[]): number {
  let count = 0;
  while (count < rows.length && rows[count]) count++;
  return count - 1;
}

function dialogOf(base: SheetDialog, change: Partial<SheetDialog>): SheetDialog {
  return {
    step: 'sheet',
    character: base.character,
    screen: base.screen,
    cursor: base.cursor,
    list: base.list ? [...base.list] : undefined,
    rows: base.rows ? [...base.rows] : undefined,
    target: base.target,
    typed: base.typed,
    ...change,
  };
}

function holdHands(read: () => number, write: (value: number) => void, operation: '+' | '-', amount: number): number | undefined {
  if (amount === 0) return 1;
  const current = read() & HAND_MASK;
  const total = (operation === '-' ? current - amount : amount + current) & 0xff;
  const byte = read();
  if (total === 0) write(byte & 0xfc);
  else if (total === 1) write((byte | 1) & 0xfd);
  else if (total === 2) write((byte | 2) & 0xfe);
  else if (total === 3 || total === 4) return -1;
  else return undefined;
  return 1;
}

function releaseHands(record: Uint8Array, operation: '+' | '-', amount: number): void {
  holdHands(
    () => record[HANDS],
    (value) => {
      record[HANDS] = value;
    },
    operation,
    amount,
  );
}

function isWeapon(id: number): boolean {
  return id >= FIRST_WEAPON && id <= LAST_WEAPON;
}

function isArmour(id: number): boolean {
  return id >= FIRST_ARMOUR && id <= LAST_ARMOUR;
}

function discard(record: Uint8Array, slot: Uint8Array): void {
  if (slot[SLOT_ID] === EMPTY_SLOT) return;
  if ((slot[SLOT_FLAGS] & READIED) !== 0) {
    releaseHands(record, '-', slot[SLOT_HANDS]);
    if (isWeapon(slot[SLOT_ID])) record[HANDS] &= ~WEAPON_READY;
    else if (isArmour(slot[SLOT_ID])) record[HANDS] &= ~ARMOUR_READY;
  }
  slot.fill(EMPTY_SLOT);
}

type ReadyResult = { kind: 'error'; code: number } | { kind: 'readied' } | { kind: 'unreadied' } | { kind: 'burned' };

function ready(context: SheetContext, character: number, slot: Uint8Array): ReadyResult {
  const record = context.records[character];
  const id = slot[SLOT_ID];
  const rule = itemOf(context.data, id);
  const hands = rule?.hands ?? 0;
  if ((slot[SLOT_FLAGS] & READIED) !== 0) {
    if (id === TORCH) {
      context.torches[character] = 0;
      slot[SLOT_ID] = EMPTY_SLOT;
      releaseHands(record, '-', 1);
      return { kind: 'burned' };
    }
    releaseHands(record, '-', hands);
    slot[SLOT_FLAGS] &= 0x7f;
    if (isWeapon(id)) record[HANDS] &= ~WEAPON_READY;
    else if (isArmour(id)) record[HANDS] &= ~ARMOUR_READY;
    return { kind: 'unreadied' };
  }
  let held = record[HANDS];
  if (isWeapon(id)) {
    if ((held & WEAPON_READY) !== 0) return { kind: 'error', code: 0 };
    held |= WEAPON_READY;
  }
  if ((rule?.power ?? 0) > record[STRENGTH]) return { kind: 'error', code: 1 };
  if (isArmour(id)) {
    if ((held & ARMOUR_READY) !== 0) return { kind: 'error', code: 2 };
    held |= ARMOUR_READY;
  }
  const result = holdHands(
    () => held,
    (value) => {
      held = value;
    },
    '+',
    hands,
  );
  if (result === -1) return { kind: 'error', code: 3 };
  record[HANDS] = held;
  slot[SLOT_FLAGS] |= READIED;
  if (id === TORCH) context.torches[character] = 1;
  return { kind: 'readied' };
}

function identify(slot: Uint8Array, skill: number, random: (most: number) => number): boolean {
  const part = slot[SLOT_PART];
  let known = part <= MODIFIER_LAST || part === NO_PART;
  if (!known && (slot[SLOT_FLAGS] & 0x7f) < skill) {
    if (skill >= random(IDENTIFY_DRAW)) {
      slot[SLOT_PART] &= 0x7f;
      if (slot[SLOT_PART] === MISTAKE) slot[SLOT_PART] = NO_PART;
      slot[SLOT_FLAGS] &= READIED;
      known = true;
    } else slot[SLOT_FLAGS] = (slot[SLOT_FLAGS] & READIED) | skill;
  }
  return known;
}

function ratings(data: SheetData, slot: Uint8Array): number[] {
  const buffer = [NO_PART, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  let id = slot[SLOT_ID];
  for (let pass = 0; pass < 2; pass++) {
    const rule = id <= MODIFIER_LAST ? itemOf(data, id) : undefined;
    if (rule) {
      for (let k = 0; k < 5; k++) {
        buffer[4 + k] = (buffer[4 + k] + (rule.protection[k] ?? 0)) & 0xff;
        if (buffer[4 + k] > buffer[9]) buffer[9] = buffer[4 + k];
      }
      if (rule.kind === 0) {
        buffer[1] = (buffer[1] + rule.damage) & 0xff;
        if (buffer[0] === NO_PART) buffer[0] = 0;
      } else {
        const at = buffer[0] !== NO_PART ? 2 : 0;
        buffer[at] = rule.kind;
        buffer[at + 1] = rule.damage;
      }
    }
    id = slot[SLOT_PART];
  }
  return buffer;
}

function evaluation(context: SheetContext, character: number, slot: Uint8Array, random: (most: number) => number): string[] {
  const data = context.data;
  const known = identify(slot, context.records[character][EVALUATE_SKILL], random);
  const texts: string[] = [...itemLine(data, slot).slice(0, -2)];
  texts.push(SHEET_TEXTS.evaluated, known ? SHEET_TEXTS.yes : SHEET_TEXTS.no);
  const buffer = ratings(data, slot);
  if (buffer[9] > 0) {
    texts.push(SHEET_TEXTS.defense);
    if (slot[SLOT_ID] === BUCKLER || slot[SLOT_ID] === SHIELD) texts.push(SHEET_TEXTS.shield, String(buffer[9]));
    else for (let k = 0; k < 5; k++) if (buffer[4 + k] > 0) texts.push(SHEET_TEXTS.kinds[k], String(buffer[4 + k]));
  }
  if (buffer[1] > 0) {
    texts.push(SHEET_TEXTS.attack, SHEET_TEXTS.kinds[buffer[0]] ?? '', String(buffer[1]));
    if (buffer[3] > 0) texts.push(SHEET_TEXTS.kinds[buffer[2]] ?? '', String(buffer[3]));
  }
  if (known) {
    if (slot[SLOT_SPELL] !== NO_SPELL) texts.push(SHEET_TEXTS.spellOf, (data.spells[slot[SLOT_SPELL]] ?? '').trim());
    if (slot[SLOT_SKILL] !== NO_SKILL) texts.push((data.skills[slot[SLOT_SKILL]] ?? '').trim(), SHEET_TEXTS.plus, String(slot[SLOT_BONUS]));
  }
  texts.push(SHEET_TEXTS.pressKey);
  return texts.filter((text) => text !== '');
}

function place(context: SheetContext, slot: Uint8Array, target: number | 'inn'): boolean {
  let base: Uint8Array;
  let origin: number;
  let limit: number;
  if (target === 'inn') {
    base = context.inn.items;
    origin = 0;
    limit = INN_SLOTS;
  } else {
    base = context.records[target];
    origin = ITEM_OFFSET;
    limit = ITEM_SLOTS;
    const size = itemOf(context.data, slot[SLOT_ID]);
    const own = size ? sizeClass(size) : 0;
    if (own > 0) {
      let count = 0;
      let large = 0;
      for (let k = 0; k < limit; k++) {
        const held = base[origin + k * ITEM_BYTES];
        if (held === EMPTY_SLOT) continue;
        const rule = itemOf(context.data, held);
        const heldSize = rule ? sizeClass(rule) : 0;
        if (heldSize < 1) continue;
        count++;
        if (count === SIZE_LIMIT) return false;
        if (heldSize === 2) large++;
      }
      if (own === 2 && large === LARGE_LIMIT) return false;
    }
  }
  for (let k = 0; k < limit; k++) {
    const at = origin + k * ITEM_BYTES;
    if (base[at] !== EMPTY_SLOT) continue;
    base.set(slot.subarray(0, ITEM_BYTES), at);
    base[at + SLOT_FLAGS] &= 0x7f;
    if (target === 'inn') context.inn.count = (context.inn.count + 1) & 0xff;
    return true;
  }
  return false;
}

function leaveItems(dialog: SheetDialog, change: Partial<SheetDialog> = {}): SheetStep {
  return { dialog: dialogOf(dialog, { screen: 'page', ...change }), texts: [...SHEET_TEXTS.prompt] };
}

export function startSheet(context: SheetContext, character: number): SheetStep {
  const record = context.records[character];
  const list = itemList(record);
  return {
    dialog: { step: 'sheet', character, screen: 'page', cursor: 0, list, rows: filledRows(list.length), target: undefined, typed: '' },
    texts: [...firstPage(context.data, record), ...SHEET_TEXTS.prompt],
  };
}

function redraw(context: SheetContext, dialog: SheetDialog): { dialog: SheetDialog; texts: string[]; exit: boolean } {
  const record = context.records[dialog.character];
  const list = itemList(record);
  const rows = filledRows(list.length);
  const next = dialogOf(dialog, { list, rows });
  return { dialog: next, texts: firstPage(context.data, record), exit: blank(rows, next.cursor ?? 0) };
}

function selectedSlot(context: SheetContext, dialog: SheetDialog): Uint8Array | undefined {
  const slot = dialog.list?.[dialog.cursor ?? 0];
  if (slot === undefined) return undefined;
  return slotAt(context.records[dialog.character], slot);
}

function removeFromList(dialog: SheetDialog): { dialog: SheetDialog; exit: boolean } {
  const cursor = dialog.cursor ?? 0;
  const rows = [...(dialog.rows ?? [])];
  if (cursor >= 0 && cursor < rows.length) {
    rows.splice(cursor, 1);
    rows.push(false);
  }
  const list = [...(dialog.list ?? [])];
  list.splice(cursor, 1);
  if (!blank(rows, cursor)) return { dialog: dialogOf(dialog, { rows, list }), exit: false };
  return { dialog: dialogOf(dialog, { rows, list, cursor: cursor - 1 }), exit: cursor === 0 };
}

function moveCursor(dialog: SheetDialog, key: number): SheetDialog | undefined {
  const rows = dialog.rows ?? [];
  const cursor = dialog.cursor ?? 0;
  if (KEYS_UP.includes(key)) {
    const moved = cursor - 1;
    return dialogOf(dialog, { cursor: moved < 0 ? lastRow(rows) : moved });
  }
  if (KEYS_DOWN.includes(key)) {
    const moved = cursor + 1;
    return dialogOf(dialog, { cursor: blank(rows, moved) ? 0 : moved });
  }
  return undefined;
}

function itemsKey(context: SheetContext, dialog: SheetDialog, key: number, random: (most: number) => number): SheetStep {
  const letter = keyLetter(key);
  if (letter === KEY_EXIT) return leaveItems(dialog);
  const moved = moveCursor(dialog, key);
  if (moved) return { dialog: moved, texts: [] };
  const slot = selectedSlot(context, dialog);
  if (!slot) return { dialog, texts: [] };
  if (letter === KEY_READY && slot[SLOT_ID] === MAP) return { dialog: dialogOf(dialog, { screen: 'map' }), texts: [SHEET_TEXTS.mapNotice] };
  if (letter === KEY_READY) {
    const result = ready(context, dialog.character, slot);
    if (result.kind === 'error')
      return { dialog: dialogOf(dialog, { screen: 'readyError' }), texts: [SHEET_TEXTS.readyErrors[result.code], SHEET_TEXTS.pressKey] };
    if (result.kind === 'burned') {
      const removed = removeFromList(dialog);
      return removed.exit ? leaveItems(removed.dialog) : { dialog: removed.dialog, texts: [] };
    }
    return { dialog, texts: [result.kind === 'readied' ? SHEET_TEXTS.yes : SHEET_TEXTS.no] };
  }
  if (letter === KEY_DROP) return { dialog: dialogOf(dialog, { screen: 'drop' }), texts: [SHEET_TEXTS.drop] };
  if (letter === KEY_TRADE) return { dialog: dialogOf(dialog, { screen: 'where' }), texts: [SHEET_TEXTS.where] };
  if (letter === KEY_EVALUATE) {
    const texts = evaluation(context, dialog.character, slot, random);
    return { dialog: dialogOf(dialog, { screen: 'evaluated' }), texts };
  }
  return { dialog, texts: [] };
}

function afterTransfer(context: SheetContext, dialog: SheetDialog): SheetStep {
  const page = redraw(context, dialog);
  if (page.exit) return { dialog: dialogOf(page.dialog, { screen: 'page' }), texts: [...page.texts, ...SHEET_TEXTS.prompt] };
  return { dialog: dialogOf(page.dialog, { screen: 'items' }), texts: page.texts };
}

function pickTarget(context: SheetContext, dialog: SheetDialog, key: number): SheetStep {
  const letter = keyLetter(key);
  const refuse = (): SheetStep => ({ dialog: dialogOf(dialog, { screen: 'refused' }), texts: [SHEET_TEXTS.refused, SHEET_TEXTS.pressKey] });
  if (letter === KEY_EXIT) return refuse();
  const who = context.member(key);
  if (who === undefined || who === dialog.character) return { dialog, texts: [] };
  const slot = selectedSlot(context, dialog);
  if (!slot) return { dialog, texts: [] };
  if (!place(context, slot, who)) return refuse();
  discard(context.records[dialog.character], slot);
  return afterTransfer(context, dialog);
}

function whereKey(context: SheetContext, dialog: SheetDialog, key: number): SheetStep {
  const letter = keyLetter(key);
  if (letter === KEY_CHARACTER)
    return {
      dialog: dialogOf(dialog, { screen: 'pick' }),
      texts: [...context.roster(dialog.character), SHEET_TEXTS.selectWho],
    };
  if (letter !== KEY_INN) return { dialog, texts: [] };
  const slot = selectedSlot(context, dialog);
  if (!slot) return { dialog, texts: [] };
  if (!place(context, slot, 'inn'))
    return { dialog: dialogOf(dialog, { screen: 'refused' }), texts: [SHEET_TEXTS.refused, SHEET_TEXTS.pressKey] };
  discard(context.records[dialog.character], slot);
  return afterTransfer(context, dialog);
}

function dropKey(context: SheetContext, dialog: SheetDialog, key: number): SheetStep {
  const letter = keyLetter(key);
  if (letter !== KEY_YES && letter !== KEY_NO) return { dialog, texts: [] };
  if (letter === KEY_NO) return { dialog: dialogOf(dialog, { screen: 'items' }), texts: [] };
  const slot = selectedSlot(context, dialog);
  if (!slot) return { dialog, texts: [] };
  discard(context.records[dialog.character], slot);
  const removed = removeFromList(dialog);
  if (removed.exit) return leaveItems(removed.dialog);
  return { dialog: dialogOf(removed.dialog, { screen: 'items' }), texts: [] };
}

function coinRows(): boolean[] {
  return Array.from({ length: ROW_COUNT }, (_, row) => row < COIN_ROWS);
}

function coinsKey(context: SheetContext, dialog: SheetDialog, key: number): SheetStep {
  const letter = keyLetter(key);
  if (letter === KEY_EXIT) {
    const page = redraw(context, dialog);
    return { dialog: dialogOf(page.dialog, { screen: 'page', target: undefined }), texts: [...page.texts, ...SHEET_TEXTS.prompt] };
  }
  const moved = moveCursor(dialog, key);
  if (moved) return { dialog: moved, texts: [] };
  if (key === 0) return { dialog, texts: [SHEET_TEXTS.tradePrompt] };
  if (letter !== KEY_TRADE) return { dialog, texts: [] };
  const kind = dialog.cursor ?? 0;
  const source = context.records[dialog.character];
  if (source[COIN_OFFSET + kind] === 0)
    return { dialog: dialogOf(dialog, { screen: 'coinError' }), texts: [SHEET_TEXTS.tradeErrors[0], SHEET_TEXTS.pressKey] };
  return {
    dialog: dialogOf(dialog, { screen: 'amount', typed: '' }),
    texts: [SHEET_TEXTS.tradeHow, SHEET_TEXTS.coinNames[kind], SHEET_TEXTS.question],
  };
}

function amountKey(context: SheetContext, dialog: SheetDialog, key: number): SheetStep {
  const typed = dialog.typed ?? '';
  if ((key >= KEY_ZERO && key <= KEY_NINE) || (key >= KEY_ZERO + HIGH_BIT && key <= KEY_NINE + HIGH_BIT)) {
    if (typed.length >= DIGITS) return { dialog, texts: [] };
    return { dialog: dialogOf(dialog, { typed: typed + String.fromCharCode(key) }), texts: [String.fromCharCode(key & 0x7f)] };
  }
  if (key === KEY_BACKSPACE) {
    if (typed.length === 0) return { dialog, texts: [] };
    return { dialog: dialogOf(dialog, { typed: typed.slice(0, -1) }), texts: [] };
  }
  if (key !== KEY_ENTER) return { dialog, texts: [] };
  let amount = 0;
  let place = 1;
  for (let k = typed.length - 1; k >= 0; k--, place *= 10) amount += (signedByte(typed.charCodeAt(k)) - KEY_ZERO) * place;
  const back = (texts: string[]): SheetStep => ({
    dialog: dialogOf(dialog, { screen: 'coins', typed: '' }),
    texts: [...texts, SHEET_TEXTS.tradePrompt],
  });
  if (amount <= 0) return back([]);
  const kind = dialog.cursor ?? 0;
  const source = context.records[dialog.character];
  const target = context.records[dialog.target ?? 0];
  const fail = (code: number): SheetStep => ({
    dialog: dialogOf(dialog, { screen: 'coinError', typed: '' }),
    texts: [SHEET_TEXTS.tradeErrors[code], SHEET_TEXTS.pressKey],
  });
  if (amount > source[COIN_OFFSET + kind]) return fail(1);
  let carried = 0;
  for (let k = 0; k < COIN_KINDS; k++) carried += target[COIN_OFFSET + k];
  if (carried + amount > CARRY_LIMIT) return fail(2);
  target[COIN_OFFSET + kind] = (target[COIN_OFFSET + kind] + amount) & 0xff;
  source[COIN_OFFSET + kind] = (source[COIN_OFFSET + kind] - amount) & 0xff;
  return back([String(source[COIN_OFFSET + kind])]);
}

export function pressSheet(context: SheetContext, dialog: SheetDialog, key: number, random: (most: number) => number): SheetStep {
  const letter = keyLetter(key);
  switch (dialog.screen) {
    case 'second':
      return { dialog: undefined, texts: [] };
    case 'readyError':
      return { dialog: dialogOf(dialog, { screen: 'items' }), texts: [] };
    case 'map':
    case 'evaluated':
    case 'refused': {
      const page = redraw(context, dialog);
      return page.exit
        ? { dialog: dialogOf(page.dialog, { screen: 'page' }), texts: [...page.texts, ...SHEET_TEXTS.prompt] }
        : { dialog: dialogOf(page.dialog, { screen: 'items' }), texts: page.texts };
    }
    case 'coinError':
      return { dialog: dialogOf(dialog, { screen: 'coins' }), texts: [SHEET_TEXTS.tradePrompt] };
    case 'items':
      return itemsKey(context, dialog, key, random);
    case 'drop':
      return dropKey(context, dialog, key);
    case 'where':
      return whereKey(context, dialog, key);
    case 'pick':
      return pickTarget(context, dialog, key);
    case 'coinsPick': {
      if (letter === KEY_EXIT) {
        const page = redraw(context, dialog);
        return { dialog: dialogOf(page.dialog, { screen: 'page', target: undefined }), texts: [...page.texts, ...SHEET_TEXTS.prompt] };
      }
      const who = context.member(key);
      if (who === undefined || who === dialog.character) return { dialog, texts: [] };
      const page = redraw(context, dialog);
      return {
        dialog: dialogOf(page.dialog, { screen: 'coins', target: who, cursor: 0, rows: coinRows() }),
        texts: [...page.texts, SHEET_TEXTS.tradePrompt],
      };
    }
    case 'coins':
      return coinsKey(context, dialog, key);
    case 'amount':
      return amountKey(context, dialog, key);
    default: {
      if (letter === KEY_EXIT) return { dialog: undefined, texts: [] };
      if (letter === KEY_NEXT) {
        return { dialog: dialogOf(dialog, { screen: 'second' }), texts: secondPage(context.data, context.records[dialog.character]) };
      }
      if (letter === KEY_READY && (dialog.list?.length ?? 0) > 0)
        return {
          dialog: dialogOf(dialog, { screen: 'items', cursor: 0, list: itemList(context.records[dialog.character]) }),
          texts: [...SHEET_TEXTS.itemPrompt],
        };
      if (letter === KEY_TRADE)
        return {
          dialog: dialogOf(dialog, { screen: 'coinsPick' }),
          texts: [...context.roster(dialog.character), SHEET_TEXTS.selectWho],
        };
      return { dialog, texts: [...SHEET_TEXTS.prompt] };
    }
  }
}

export function staleCursor(dialog: SheetDialog): boolean {
  const screen = dialog.screen;
  if (screen !== 'items' && screen !== 'drop' && screen !== 'where' && screen !== 'pick') return false;
  return (dialog.cursor ?? 0) < 0 || (dialog.cursor ?? 0) >= (dialog.list?.length ?? 0);
}
