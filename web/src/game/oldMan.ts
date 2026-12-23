export const OLD_MAN_EVENT = 13;
export const HEARD_BYTE = 9;
const POINTERS_AT = 0x4358;
const NOTHING_AT = 0x37db;
const DATA_SEGMENT_BYTES = 0x22250;
const INTRO = [0, 1];
const OPENING = [3, 4, 5, 6];
const STORY_FIRST = 7;
const STORY_LINES = 4;
const STORY_MASK = 7;
const CLOSING = [39, 40, 41, 42];

function line(exe: Uint8Array, header: number, address: number): string {
  let out = '';
  for (let at = header + DATA_SEGMENT_BYTES + address; at < exe.length && exe[at] !== 0; at++) out += String.fromCharCode(exe[at]);
  return out;
}

function listed(exe: Uint8Array, header: number, index: number): string {
  const at = header + DATA_SEGMENT_BYTES + POINTERS_AT + index * 2;
  return line(exe, header, exe[at] | (exe[at + 1] << 8));
}

export interface OldMan {
  heard: boolean;
  intro: string[];
  story: string[];
}

export function oldMan(exe: Uint8Array, hour: number, story: Uint8Array): OldMan {
  const header = (exe[8] | (exe[9] << 8)) * 16;
  const which = hour & STORY_MASK;
  if (which === story[HEARD_BYTE]) return { heard: true, intro: [line(exe, header, NOTHING_AT)], story: [] };
  story[HEARD_BYTE] = which;
  const first = STORY_FIRST + which * STORY_LINES;
  const indices = [...OPENING, ...Array.from({ length: STORY_LINES }, (_, n) => first + n), ...CLOSING];
  return { heard: false, intro: INTRO.map((n) => listed(exe, header, n)), story: indices.map((n) => listed(exe, header, n)) };
}
