export const CROWD_EVENT = 20;
const HEADER_AT = 0x4654;
const FIXED_AT = 0x4679;
const FIXED_SECOND_AT = 0x46a1;
const RUMOURS_AT = 0x4648;
const RUMOUR_CHANCE = 64;
const RUMOUR_COUNT = 3;
const DATA_SEGMENT_BYTES = 0x22250;

function text(exe: Uint8Array, header: number, address: number): string {
  let out = '';
  for (let at = header + DATA_SEGMENT_BYTES + address; at < exe.length && exe[at] !== 0; at++) out += String.fromCharCode(exe[at]);
  return out;
}

function word(exe: Uint8Array, header: number, address: number): number {
  const at = header + DATA_SEGMENT_BYTES + address;
  return exe[at] | (exe[at + 1] << 8);
}

export function crowd(exe: Uint8Array, random: (most: number) => number): string[] {
  const header = (exe[8] | (exe[9] << 8)) * 16;
  const lines = [text(exe, header, HEADER_AT)];
  if (random(255) < RUMOUR_CHANCE) {
    const entry = random(RUMOUR_COUNT - 1);
    lines.push(
      text(exe, header, word(exe, header, RUMOURS_AT + entry * 4)),
      text(exe, header, word(exe, header, RUMOURS_AT + entry * 4 + 2)),
    );
  } else lines.push(text(exe, header, FIXED_AT), text(exe, header, FIXED_SECOND_AT));
  return lines;
}
