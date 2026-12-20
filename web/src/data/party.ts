import type { StartParty } from '../game/model.ts';

const HEADER_BYTES = 544;
const CHARACTERS = 8;
const NAME_BYTES = 20;

function characters(bytes: Uint8Array, size: number): StartParty['characters'] {
  return Array.from({ length: CHARACTERS }, (_, n) => {
    const record = bytes.slice(n * size, (n + 1) * size);
    let name = '';
    for (const b of record.subarray(0, NAME_BYTES)) if (b >= 0x20 && b < 0x7f) name += String.fromCharCode(b);
    return { name: name.trim(), record };
  });
}

export function atariStartParty(bytes: Uint8Array): StartParty {
  const size = (bytes.length - HEADER_BYTES) / CHARACTERS;
  if (!Number.isInteger(size) || size <= NAME_BYTES) throw new Error('An Atari ST party file is a 544-byte header and 8 character records');
  return { header: bytes.slice(0, HEADER_BYTES), characters: characters(bytes.subarray(HEADER_BYTES), size) };
}

export function dosStartParty(header: Uint8Array, members: Uint8Array): StartParty {
  const size = members.length / CHARACTERS;
  if (header.length !== HEADER_BYTES || !Number.isInteger(size) || size <= NAME_BYTES)
    throw new Error('A DOS party is a 544-byte header file and a file of 8 character records');
  return { header: header.slice(), characters: characters(members, size) };
}
