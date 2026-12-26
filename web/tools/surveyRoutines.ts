import { writeFileSync } from 'node:fs';
import { findImages } from '../src/data/files.ts';
import { loadGameData } from '../src/data/load.ts';
import { DungeonMachine } from '../src/game/dungeonMachine.ts';
import { decode } from './disasm86.ts';

const ROUTINES = [30, 10, 30, 19, 24, 32, 15, 15, 9, 27, 5, 15];
const LIMIT = 4000;

export interface Survey {
  label: string;
  entry: number;
  instructions: number;
  blocks: number;
  loops: boolean;
  tables: number;
  unresolved: number;
  farCalls: string[];
  nearCalls: string[];
  reads: number[];
  writes: number[];
  segmentWrites: number;
  indirect: number;
  stringOps: number;
  interrupts: number;
  undecoded: number;
}

const ABSOLUTE = /\[0x([0-9a-f]{4})\]/;

export function surveyRoutine(memory: Uint8Array, segment: number, entry: number): Survey {
  const base = (segment << 4) & 0xfffff;
  const start = base + entry;
  const seen = new Map<number, string>();
  const pending = [start];
  const result: Survey = {
    label: '',
    entry: start,
    instructions: 0,
    blocks: 0,
    loops: false,
    tables: 0,
    unresolved: 0,
    farCalls: [],
    nearCalls: [],
    reads: [],
    writes: [],
    segmentWrites: 0,
    indirect: 0,
    stringOps: 0,
    interrupts: 0,
    undecoded: 0,
  };
  const targets = new Set<number>([start]);
  const far = new Set<string>();
  const near = new Set<string>();
  const reads = new Set<number>();
  const writes = new Set<number>();
  let lastCompare = 0;
  while (pending.length && seen.size < LIMIT) {
    let at = pending.pop()!;
    while (!seen.has(at) && seen.size < LIMIT) {
      const instruction = decode(memory, at);
      const text = instruction.text;
      seen.set(at, text);
      const next = at + instruction.length;
      const absolute = ABSOLUTE.exec(text);
      if (absolute) {
        const address = parseInt(absolute[1], 16);
        const destination = text.replace(/^(rep|repne|lock) /, '').split(' ')[1] ?? '';
        const isWrite = /^(mov|add|sub|and|or|xor|inc|dec|neg|not|shl|shr|sar|adc|sbb|xchg) /.test(text) && destination.includes('[0x');
        if (isWrite) writes.add(address);
        else reads.add(address);
      }
      if (text.startsWith('db ')) result.undecoded++;
      if (/^(movs|stos|cmps|scas|lods)/.test(text.replace(/^(rep|repne|lock) /, ''))) result.stringOps++;
      if (/^int /.test(text)) result.interrupts++;
      const compare = /^cmp (?:si|bx|ax), 0x([0-9a-f]+)$/.exec(text);
      if (compare) lastCompare = parseInt(compare[1], 16);
      const callFar = /^call far 0x([0-9a-f]{4}):0x([0-9a-f]{4})$/.exec(text);
      if (callFar) far.add(`${callFar[1]}:${callFar[2]}`);
      const callNear = /^call near 0x([0-9a-f]+)$/.exec(text);
      if (callNear) near.add(callNear[1]);
      if (/^call (?!far|near)/.test(text) || /^call (far|near) (?!0x[0-9a-f]+(:0x[0-9a-f]+)?$)/.test(text)) result.indirect++;
      if (/^ret/.test(text)) break;
      const jump = /^(j[a-z]+)(?: short)? 0x([0-9a-f]+)$/.exec(text);
      if (jump) {
        const to = parseInt(jump[2], 16);
        targets.add(to);
        if (to <= at) result.loops = true;
        pending.push(to);
        if (jump[1] === 'jmp') break;
        at = next;
        continue;
      }
      const table = /^jmp cs:word \[si\+0x([0-9a-f]{4})\]$/.exec(text);
      if (table) {
        result.tables++;
        const where = base + parseInt(table[1], 16);
        const count = lastCompare > 0 && lastCompare <= 64 ? lastCompare : 0;
        if (!count) result.unresolved++;
        for (let k = 0; k < count; k++) {
          const to = base + (memory[where + 2 * k] | (memory[where + 2 * k + 1] << 8));
          targets.add(to);
          pending.push(to);
        }
        break;
      }
      if (/^jmp /.test(text)) {
        result.unresolved++;
        break;
      }
      at = next;
    }
  }
  result.instructions = seen.size;
  result.blocks = targets.size;
  result.farCalls = [...far].sort();
  result.nearCalls = [...near].sort();
  result.reads = [...reads].sort((a, b) => a - b);
  result.writes = [...writes].sort((a, b) => a - b);
  return result;
}

export function surveyAll(): Survey[] {
  const images = findImages();
  const dos = images.dos;
  if (!dos) throw new Error('No DOS copy found');
  const start = loadGameData(images).startParty.dos!;
  const records = start.characters.map((c) => c.record);
  const out: Survey[] = [];
  ROUTINES.forEach((count, letter) => {
    const name = String.fromCharCode(97 + letter);
    const machine = new DungeonMachine({
      exe: dos.read('wc.exe'),
      letter,
      map: dos.read(`dmap${name}.src`),
      extras: dos.read(`hardata${name}.src`),
      settings: dos.read(letter === 0 ? 'ddata.src' : `ddat${name}.src`),
      records,
      header: start.header,
      random: () => 0,
      ask: () => true,
    });
    for (let routine = 0; routine < count; routine++) {
      const handler = machine.handler(routine);
      const survey = surveyRoutine(machine.cpu.memory, handler.segment, handler.offset);
      survey.label = `${name.toUpperCase()}${routine}`;
      out.push(survey);
    }
  });
  return out;
}

if (process.argv[1]?.endsWith('surveyRoutines.ts')) {
  const surveys = surveyAll();
  const target = process.argv[2];
  if (target) writeFileSync(target, JSON.stringify(surveys));
  const total = surveys.length;
  const sum = (f: (s: Survey) => number) => surveys.reduce((a, s) => a + f(s), 0);
  const sorted = surveys.map((s) => s.instructions).sort((a, b) => a - b);
  console.log(`routines ${total}`);
  console.log(`instructions total ${sum((s) => s.instructions)} median ${sorted[total >> 1]} max ${sorted[total - 1]}`);
  console.log(
    `with loops ${surveys.filter((s) => s.loops).length}, jump tables ${surveys.filter((s) => s.tables).length}, unresolved ${surveys.filter((s) => s.unresolved).length}`,
  );
  console.log(
    `string ops ${surveys.filter((s) => s.stringOps).length}, interrupts ${surveys.filter((s) => s.interrupts).length}, indirect calls ${surveys.filter((s) => s.indirect).length}, undecoded ${surveys.filter((s) => s.undecoded).length}`,
  );
  const farHist = new Map<string, number>();
  const nearHist = new Map<string, number>();
  for (const s of surveys) {
    for (const f of s.farCalls) farHist.set(f, (farHist.get(f) ?? 0) + 1);
    for (const n of s.nearCalls) nearHist.set(n, (nearHist.get(n) ?? 0) + 1);
  }
  console.log('far calls (routines using it):');
  for (const [k, v] of [...farHist].sort((a, b) => b[1] - a[1])) console.log(`  ${k} ${v}`);
  console.log('near calls (routines using it):');
  for (const [k, v] of [...nearHist].sort((a, b) => b[1] - a[1]).slice(0, 30)) console.log(`  ${k} ${v}`);
  const buckets = [10, 25, 50, 100, 200, 500, Infinity];
  let low = 0;
  for (const b of buckets) {
    const n = surveys.filter((s) => s.instructions > low && s.instructions <= b).length;
    console.log(`size ${low + 1}..${b}: ${n}`);
    low = b;
  }
}
