const EXTENDED: Readonly<Record<string, number>> = {
  ArrowUp: 0xc8,
  ArrowDown: 0xd0,
  ArrowLeft: 0xcb,
  ArrowRight: 0xcd,
  Home: 0xc7,
  End: 0xcf,
  PageUp: 0xc9,
  PageDown: 0xd1,
};

const PLAIN: Readonly<Record<string, number>> = {
  Enter: 0x0d,
  Escape: 0x1b,
  Backspace: 0x08,
  Tab: 0x09,
};

export function gameKey(key: string): number | undefined {
  if (EXTENDED[key] !== undefined) return EXTENDED[key];
  if (PLAIN[key] !== undefined) return PLAIN[key];
  if (key.length === 1) {
    const code = key.charCodeAt(0);
    if (code >= 0x20 && code < 0x7f) return code;
  }
  return undefined;
}
