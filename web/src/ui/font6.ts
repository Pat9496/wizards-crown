export const GLYPH_WIDTH = 5;
export const GLYPH_HEIGHT = 6;

const FIRST = 32;

const GLYPHS =
  '000000 444404 aa0000 avava0 fke5u4 pq4bj0 ciclid 440000 244442 844448 0lel00 04e400 000048 00e000 000040 1248g0 ' +
  'ejlpe0 4c44e0 eh68v0 u1e1u0 iiv220 vgu1u0 eguhe0 v12440 ehehe0 ehf1e0 040400 040048 248420 0e0e00 842480 eh6040 ' +
  'ejnge0 ehvhh0 uhuhu0 ehghe0 uhhhu0 vgugv0 vgugg0 egnhe0 hhvhh0 e444e0 722ic0 ikoki0 ggggv0 hrlhh0 hpljh0 ehhhe0 ' +
  'uhugg0 ehlid0 uhuki0 fge1u0 v44440 hhhhe0 hhha40 hhlrh0 ha4ah0 ha4440 v248v0 e888e0 g84210 e222e0 4ah000 00000v ' +
  '840000 0e1fv0 gguhu0 0egge0 11fhf0 0evge0 68s880 0fhf1e gguhh0 404440 2022ic gikoi0 c444e0 0qlll0 0uhhh0 0ehhe0 ' +
  '0uhugg 0fhf11 0mpgg0 0fg1u0 8s8960 0hhhf0 0hha40 0hlla0 0ha4ah 0hhf1e 0v28v0 648446 444444 c4244c 08l200';

const TABLE = GLYPHS.split(' ').map((word) => Array.from(word, (digit) => parseInt(digit, 32)));

export function glyphRows(character: string): readonly number[] {
  const upper = character.toUpperCase();
  const code = upper.length === 1 ? upper.charCodeAt(0) : 0;
  return TABLE[code - FIRST] ?? TABLE['?'.charCodeAt(0) - FIRST];
}

export function glyphPixel(rows: readonly number[], x: number, y: number): boolean {
  return x >= 0 && x < GLYPH_WIDTH && y >= 0 && y < GLYPH_HEIGHT && ((rows[y] >> (GLYPH_WIDTH - 1 - x)) & 1) === 1;
}
