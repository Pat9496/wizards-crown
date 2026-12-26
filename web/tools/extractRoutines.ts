import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { ROUTINE_COUNTS, extractDos } from '../src/game/dungeon/routines/extract.ts';

export { ROUTINE_COUNTS, extractDos };
export type { Extraction } from '../src/game/dungeon/routines/extract.ts';

if (process.argv[1]?.endsWith('extractRoutines.ts')) {
  const images = findImages();
  const dos = images.dos;
  if (!dos) {
    console.error('Usage: npm run extract-routines -- [out.json]  (needs a DOS copy)');
    process.exit(1);
  }
  const start = loadGameData(images).startParty.dos!;
  const result = extractDos(
    dos.read('wc.exe'),
    start.characters.map((c) => c.record),
    start.header,
    (name) => dos.read(name),
  );
  const total = ROUTINE_COUNTS.reduce((a, b) => a + b, 0);
  const ok = Object.keys(result.script.entries).length;
  console.log(`extracted ${ok} of ${total} routines into ${Object.keys(result.script.functions).length} functions`);
  const reasons = new Map<string, number>();
  for (const reason of Object.values(result.failures)) {
    const last = reason
      .replace(/@[0-9a-f]+ [^:]*: /g, '')
      .replace(/^(callee f_[0-9a-f]+: )+/, '')
      .replace(/[0-9a-f]{5,}/g, 'N');
    reasons.set(last, (reasons.get(last) ?? 0) + 1);
  }
  for (const [reason, count] of [...reasons].sort((a, b) => b[1] - a[1])) console.log(`  ${count} ${reason}`);
  const target = process.argv[2];
  if (target) writeFileSync(target, JSON.stringify(result.script));
}
