const DOS_END = 0x86;
const DOS_FILE_END = 0x1a;

function printable(code: number): string {
  return code >= 0x20 ? String.fromCharCode(code) : '';
}

export function dosDungeonTexts(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  let current = '';
  for (const byte of bytes) {
    if (byte === DOS_FILE_END) break;
    if (byte === DOS_END) {
      texts.push(current);
      current = '';
    } else if (byte !== 0) current += printable(byte & 0x7f);
  }
  if (current) texts.push(current);
  return texts;
}

export function atariDungeonTexts(bytes: Uint8Array): string[] {
  const texts: string[] = [];
  let current = '';
  for (const byte of bytes) {
    if (byte === 0) {
      texts.push(current.replace(/\r?\n/g, ' '));
      current = '';
    } else if (byte === 0x0d || byte === 0x0a || byte >= 0x20) current += String.fromCharCode(byte);
  }
  if (current) texts.push(current.replace(/\r?\n/g, ' '));
  return texts;
}
