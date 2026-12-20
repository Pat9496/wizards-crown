import { describe, expect, it } from 'vitest';
import { atariStartParty, dosStartParty } from '../src/data/party.ts';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';

describe('start party readers', () => {
  it('read a 544-byte header and 8 records with a 20-character name', () => {
    const bytes = new Uint8Array(544 + 8 * 160);
    bytes.set(Buffer.from('SIR ROBIN'), 544);
    const party = atariStartParty(bytes);
    expect(party.characters.length).toBe(8);
    expect(party.characters[0].name).toBe('SIR ROBIN');
    expect(party.characters[0].record.length).toBe(160);
    const dos = dosStartParty(new Uint8Array(544), new Uint8Array(8 * 162));
    expect(dos.characters[7].record.length).toBe(162);
    expect(() => dosStartParty(new Uint8Array(10), new Uint8Array(8 * 162))).toThrow();
  });
});

describe('start party', () => {
  const data = loadGameData(findImages());
  it('starts with Lord Miles of Eslake in DOS and Atari ST, with the same header up to 11 bytes', () => {
    if (!data.startParty.dos || !data.startParty['atari-st']) return;
    for (const p of Object.values(data.startParty)) expect(p.characters[0].name).toBe('LORD MILES OF ESLAKE');
    let differing = 0;
    for (let i = 0; i < 544; i++) if (data.startParty.dos.header[i] !== data.startParty['atari-st'].header[i]) differing++;
    expect(differing).toBe(11);
  });
});
