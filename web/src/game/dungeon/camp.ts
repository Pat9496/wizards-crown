const IN_USE_BYTE = 0x1f;
const LIFE_BYTE = 0x19;
const LIGHT_BLEED_BYTE = 0x2f;
const SERIOUS_BLEED_BYTE = 0x2e;
const NAME_BYTES = 20;
const SERIOUS_LIMIT = 3;
const PRESENT = 1;
const DEAD = 3;
const HOURS = 24;

export const CAMP_TEXTS = {
  statuses: ['Dead', 'Poisoned', 'O.K.'],
  separator: '/',
  times: ['Dawn', 'Morning', 'Noon', 'Afternoon', 'Dusk', 'Night'],
  menu: [
    'Pray for healing',
    'Heal a character',
    'Check a character',
    'View captured items',
    'Unpoison a character',
    'Show party health',
    'Move money around',
  ],
  exit: 'eXit Camp',
  leave: 'Do you really want to leave ? (y/n)',
  destroyed: [
    'Any character listed will be destroyed.',
    'If none are listed then  poison has',
    'taken its effects on someone.',
    'Do you really want to leave ? (y/n)',
  ],
  noItems: 'No items left.',
} as const;

const KEY_LEAVE = 0x78;
const KEY_TALK = 0x74;
const KEY_LOOT = 0x76;
const KEY_YES = 0x79;
const KEY_NO = 0x6e;
const LOWER = 0x20;
const SCREEN_KEYS = [0x6d, 0x73, 0x63, 0x68, 0x70, 0x75];
const NOON = 8;
const DUSK = 15;
const NIGHT_FROM = 16;

export type CampDialog = { step: 'camp'; redraw: boolean } | { step: 'leave'; destroyed?: number | undefined };

export interface CampView {
  records: Uint8Array[];
  poison: readonly number[] | undefined;
  hours: number;
}

export type CampStep = { kind: 'stay'; texts: string[]; dialog: CampDialog } | { kind: 'leave' } | { kind: 'handover' };

export function timeWord(hours: number): string | undefined {
  if (hours >= HOURS) return undefined;
  if (hours === 0) return CAMP_TEXTS.times[0];
  if (hours < NOON) return CAMP_TEXTS.times[1];
  if (hours === NOON) return CAMP_TEXTS.times[2];
  if (hours < DUSK) return CAMP_TEXTS.times[3];
  if (hours === DUSK) return CAMP_TEXTS.times[4];
  return hours >= NIGHT_FROM ? CAMP_TEXTS.times[5] : undefined;
}

export function nameText(record: Uint8Array): string {
  let name = '';
  for (const byte of record.subarray(0, NAME_BYTES)) if (byte >= 0x20 && byte < 0x7f) name += String.fromCharCode(byte);
  return name.trim();
}

export function poisoned(view: CampView): boolean {
  return (view.poison ?? []).some((rounds) => rounds > 0);
}

function supported(records: readonly Uint8Array[]): boolean {
  return records.every((record) => record[IN_USE_BYTE] === 0 || record[IN_USE_BYTE] === PRESENT || record[IN_USE_BYTE] === DEAD);
}

export function chooserSupported(records: readonly Uint8Array[]): boolean {
  return records.every((record) => record[IN_USE_BYTE] === 0 || record[IN_USE_BYTE] === PRESENT);
}

function listing(view: CampView): string[] {
  const texts: string[] = [];
  view.records.forEach((record, k) => {
    const state = record[IN_USE_BYTE];
    if (state !== PRESENT && state !== DEAD) return;
    const status = state === DEAD ? CAMP_TEXTS.statuses[0] : (view.poison?.[k] ?? 0) > 0 ? CAMP_TEXTS.statuses[1] : CAMP_TEXTS.statuses[2];
    texts.push(')', nameText(record), status);
  });
  return texts;
}

export function menuTexts(view: CampView, header: readonly string[]): string[] | undefined {
  const word = timeWord(view.hours);
  if (word === undefined) return undefined;
  return [...header, ...listing(view), CAMP_TEXTS.separator, word, ...CAMP_TEXTS.menu, CAMP_TEXTS.exit];
}

export function openCamp(view: CampView, header: readonly string[]): CampStep {
  for (const record of view.records) if (record[LIFE_BYTE] === 0 && record[IN_USE_BYTE] === PRESENT) record[IN_USE_BYTE] = DEAD;
  if (!supported(view.records)) return { kind: 'handover' };
  const texts = menuTexts(view, header);
  if (texts === undefined) return { kind: 'handover' };
  return { kind: 'stay', texts, dialog: { step: 'camp', redraw: true } };
}

function redraw(view: CampView, header: readonly string[]): CampStep {
  const texts = menuTexts(view, header);
  if (texts === undefined) return { kind: 'handover' };
  return { kind: 'stay', texts, dialog: { step: 'camp', redraw: true } };
}

function again(view: CampView, header: readonly string[], dialog: Extract<CampDialog, { step: 'camp' }>): CampStep {
  if (!dialog.redraw) return { kind: 'stay', texts: [], dialog };
  return redraw(view, header);
}

function leaveCheck(view: CampView): { names: string[]; mask: number } {
  const names: string[] = [];
  let mask = 0;
  view.records.forEach((record, k) => {
    if (record[IN_USE_BYTE] < PRESENT) return;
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
    if (poisoned(view)) return { kind: 'handover' };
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
  if (SCREEN_KEYS.includes(letter)) return { kind: 'handover' };
  return { kind: 'stay', texts: [], dialog: { step: 'camp', redraw: false } };
}
