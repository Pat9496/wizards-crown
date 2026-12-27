import { dungeonTexts } from './texts.ts';

const IN_USE_BYTE = 0x1f;
const LIFE_BYTE = 0x19;
const LIGHT_BLEED_BYTE = 0x2f;
const SERIOUS_BLEED_BYTE = 0x2e;
const NAME_BYTES = 20;
const SERIOUS_LIMIT = 3;
const PRESENT = 1;
const DEAD = 3;
const HOURS = 24;

export const CAMP_TEXTS = dungeonTexts.camp;

const KEY_LEAVE = 0x78;
const KEY_TALK = 0x74;
const KEY_LOOT = 0x76;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const KEY_CHECK = 0x63;
const KEY_FIRST = 0x61;
const LOWER = 0x20;
const SCREEN_KEYS = [0x6d, 0x73];
const PROMPT_KEYS: ReadonlyMap<number, CampScreen> = new Map([
  [0x68, 'firstAid'],
  [0x70, 'pray'],
  [0x75, 'cure'],
]);
const POISON_FLAG = 0x100;
const SERIOUS_BYTE_AT = 0x1e;
const WORD = 0xffff;
const BYTE = 0xff;
const NOON = 8;
const DUSK = 15;

export type CampScreen = 'firstAid' | 'pray' | 'cure';

export type CampDialog =
  | { step: 'camp'; redraw: boolean }
  | { step: 'leave'; destroyed?: number | undefined }
  | { step: 'campWho'; screen: CampScreen };

export interface CampView {
  records: Uint8Array[];
  poison: number[] | undefined;
  lifeRates?: readonly number[] | undefined;
  woundRates?: readonly number[] | undefined;
  hours: number;
}

export type CampStep = { kind: 'stay'; texts: string[]; dialog: CampDialog } | { kind: 'leave' } | { kind: 'check' } | { kind: 'handover' };

export function timeWord(hours: number): string {
  if (hours >= HOURS) return CAMP_TEXTS.clockError;
  if (hours === 0) return CAMP_TEXTS.times[0];
  if (hours < NOON) return CAMP_TEXTS.times[1];
  if (hours === NOON) return CAMP_TEXTS.times[2];
  if (hours < DUSK) return CAMP_TEXTS.times[3];
  if (hours === DUSK) return CAMP_TEXTS.times[4];
  return CAMP_TEXTS.times[5];
}

export function nameText(record: Uint8Array): string {
  let name = '';
  for (const byte of record.subarray(0, NAME_BYTES)) if (byte >= 0x20 && byte < 0x7f) name += String.fromCharCode(byte);
  return name.trim();
}

function supported(records: readonly Uint8Array[]): boolean {
  return records.every((record) => record[IN_USE_BYTE] === 0 || record[IN_USE_BYTE] === PRESENT || record[IN_USE_BYTE] === DEAD);
}

export function chooserSupported(records: readonly Uint8Array[]): boolean {
  return records.every((record) => record[IN_USE_BYTE] === 0 || record[IN_USE_BYTE] === PRESENT);
}

export function listing(view: CampView): string[] {
  const texts: string[] = [];
  view.records.forEach((record, k) => {
    const state = record[IN_USE_BYTE];
    if (state !== PRESENT && state !== DEAD) return;
    const status = state === DEAD ? CAMP_TEXTS.statuses[0] : (view.poison?.[k] ?? 0) > 0 ? CAMP_TEXTS.statuses[1] : CAMP_TEXTS.statuses[2];
    texts.push(dungeonTexts.alter.marker, nameText(record), status);
  });
  return texts;
}

export function menuTexts(view: CampView, header: readonly string[]): string[] {
  return [...header, ...listing(view), CAMP_TEXTS.separator, timeWord(view.hours), ...CAMP_TEXTS.menu, CAMP_TEXTS.exit];
}

export function openCamp(view: CampView, header: readonly string[]): CampStep {
  for (const record of view.records) if (record[LIFE_BYTE] === 0 && record[IN_USE_BYTE] === PRESENT) record[IN_USE_BYTE] = DEAD;
  if (!supported(view.records)) return { kind: 'handover' };
  return { kind: 'stay', texts: menuTexts(view, header), dialog: { step: 'camp', redraw: true } };
}

export function redraw(view: CampView, header: readonly string[]): CampStep {
  return { kind: 'stay', texts: menuTexts(view, header), dialog: { step: 'camp', redraw: true } };
}

function again(view: CampView, header: readonly string[], dialog: Extract<CampDialog, { step: 'camp' }>): CampStep {
  if (!dialog.redraw) return { kind: 'stay', texts: [], dialog };
  return redraw(view, header);
}

function poisonRounds(view: CampView, record: Uint8Array, k: number): void {
  const rounds = view.poison?.[k] ?? 0;
  view.poison![k] = 0;
  const life = (rounds * (view.lifeRates?.[k] ?? 0)) & WORD;
  record[LIFE_BYTE] = record[LIFE_BYTE] > life ? record[LIFE_BYTE] - life : 0;
  if (record[LIFE_BYTE] === 0) record[IN_USE_BYTE] = DEAD;
  const wounds = (rounds * (view.woundRates?.[k] ?? 0)) & WORD;
  record[SERIOUS_BYTE_AT] = record[SERIOUS_BYTE_AT] < ((BYTE - wounds) & WORD) ? (record[SERIOUS_BYTE_AT] + wounds) & BYTE : BYTE;
}

function leaveCheck(view: CampView): { names: string[]; mask: number } {
  const names: string[] = [];
  let mask = 0;
  view.records.forEach((record, k) => {
    if (record[IN_USE_BYTE] < PRESENT) return;
    if ((view.poison?.[k] ?? 0) !== 0) {
      poisonRounds(view, record, k);
      mask |= POISON_FLAG;
    }
    if (record[IN_USE_BYTE] !== DEAD && record[LIGHT_BLEED_BYTE] === 0 && record[SERIOUS_BLEED_BYTE] < SERIOUS_LIMIT) {
      record[SERIOUS_BLEED_BYTE] = 0;
      return;
    }
    names.push(nameText(record));
    mask |= 1 << k;
  });
  return { names, mask };
}

export function campKey(view: CampView, dialog: CampDialog, key: number, header: readonly string[]): CampStep {
  const letter = key | LOWER;
  if (dialog.step === 'campWho') {
    if (letter === KEY_LEAVE) return redraw(view, header);
    const k = letter - KEY_FIRST;
    if (k >= 0 && k < view.records.length && view.records[k][IN_USE_BYTE] !== 0) return { kind: 'handover' };
    return { kind: 'stay', texts: [], dialog };
  }
  if (dialog.step === 'leave') {
    if (letter !== KEY_YES && letter !== KEY_NO) return { kind: 'stay', texts: [], dialog };
    if (letter === KEY_NO) return redraw(view, header);
    const doomed = dialog.destroyed;
    if (doomed !== undefined) {
      view.records.forEach((record, k) => {
        if ((doomed & (1 << k)) !== 0) record[IN_USE_BYTE] = 0;
      });
      return { kind: 'leave' };
    }
    const { names, mask } = leaveCheck(view);
    if (mask === 0) return { kind: 'leave' };
    return { kind: 'stay', texts: [...names, ...CAMP_TEXTS.destroyed], dialog: { step: 'leave', destroyed: mask } };
  }
  if (letter === KEY_LEAVE) return { kind: 'stay', texts: [CAMP_TEXTS.leave], dialog: { step: 'leave' } };
  if (letter === KEY_TALK) return again(view, header, dialog);
  if (letter === KEY_LOOT) {
    const step = redraw(view, header);
    return step.kind === 'stay' ? { ...step, texts: [CAMP_TEXTS.noItems, ...step.texts] } : step;
  }
  if (letter === KEY_CHECK) return { kind: 'check' };
  const screen = PROMPT_KEYS.get(letter);
  if (screen !== undefined) {
    const prompt = screen === 'firstAid' ? CAMP_TEXTS.firstAid : screen === 'pray' ? CAMP_TEXTS.pray : CAMP_TEXTS.cure;
    return { kind: 'stay', texts: [...header, ...listing(view), prompt], dialog: { step: 'campWho', screen } };
  }
  if (SCREEN_KEYS.includes(letter)) return { kind: 'handover' };
  return { kind: 'stay', texts: [], dialog: { step: 'camp', redraw: false } };
}
