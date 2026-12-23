import { describe, expect, it } from 'vitest';
import { createBattle, opponents, playRound, type Report } from '../src/game/battleRun.ts';
import { findImages } from '../src/data/files.ts';
import { dosItems, dosWeaponStats } from '../src/data/items.ts';
import { loadGameData } from '../src/data/load.ts';
import { fighter } from '../src/game/fight.ts';
import { characterFighter, monsterFighter } from '../src/game/fighters.ts';

function counting(): (most: number) => number {
  let next = 0;
  return (most) => next++ % (most + 1);
}

const strong = () => fighter({ speed: 30, attackSkill: 200, weapon: 100, kind: 4, life: 200 });
const weak = () => fighter({ speed: 30, attackSkill: 0, baseDefence: 0, life: 3 });

describe('a battle', () => {
  it('refuses more than 8 characters or 24 monsters', () => {
    expect(() => createBattle(Array.from({ length: 9 }, strong), [])).toThrow();
    expect(() => createBattle([], Array.from({ length: 25 }, weak))).toThrow();
  });
  it('lists the opponents that are neither down nor dead, with monsters from slot 8', () => {
    const battle = createBattle([strong(), strong()], [weak(), fighter({ down: true }), weak()]);
    expect(opponents(battle, 0)).toEqual([8, 10]);
    expect(opponents(battle, 9)).toEqual([0, 1]);
  });
  it('is won by a party that knocks out every monster', () => {
    const battle = createBattle([strong(), strong()], [weak(), weak()]);
    const log: Report[] = [];
    let outcome = playRound(battle, counting(), 0, undefined, log);
    for (let round = 0; round < 10 && outcome === 'going'; round++) outcome = playRound(battle, counting(), 0, undefined, log);
    expect(outcome).toBe('won');
    expect(log.some((entry) => 'result' in entry && entry.result.kind === 'hit')).toBe(true);
  });
  it('lets monsters hesitate so that a high hesitation value keeps them from acting', () => {
    const battle = createBattle([fighter({ life: 50 })], [fighter({ speed: 30, attackSkill: 200, weapon: 50, kind: 4, life: 50 })]);
    const log: Report[] = [];
    playRound(battle, () => 0, 7, undefined, log);
    expect(log).toHaveLength(0);
  });
});

describe('the starting party against real encounter groups', () => {
  const images = findImages();
  function wins(groupNumber: number): number {
    const data = loadGameData(images);
    const exe = images.dos!.read('wc.exe');
    const stats = dosWeaponStats(exe);
    const table = dosItems(exe).map((item, k) => ({
      category: item.category,
      damage: stats[k].damage,
      kind: stats[k].kind,
      protection: stats[k].protection,
    }));
    const party = data.startParty.dos!.characters.filter((c) => c.record[31] > 0);
    const group = Object.values(data.encounterGroups)[0][groupNumber];
    let seed = 12345;
    const random = (most: number) => {
      seed = (seed * 1103515245 + 12345) & 0x7fffffff;
      return (seed >> 8) % (most + 1);
    };
    let won = 0;
    for (let n = 0; n < 50; n++) {
      const monsters = group.monsters.flatMap((id, k) =>
        id === 255 ? [] : Array.from({ length: Math.max(1, group.sizes[k] >> 1) }, () => monsterFighter(data.monsters[id].stats, table)),
      );
      const battle = createBattle(
        party.map((c) => characterFighter(c.record, table)),
        monsters,
      );
      let outcome = playRound(battle, random);
      for (let round = 0; round < 60 && outcome === 'going'; round++) outcome = playRound(battle, random);
      if (outcome === 'won') won++;
    }
    return won;
  }
  it('beats skeletons every time and loses to veteran guards and a sorcerer every time', () => {
    if (!images.dos) return;
    expect(wins(0)).toBe(50);
    expect(wins(60)).toBe(0);
  });
});

describe('a battle on the board', () => {
  it('lets the two sides walk up to each other and fight until one is beaten', () => {
    const battle = createBattle(
      [fighter({ speed: 30, attackSkill: 200, weapon: 100, kind: 4, life: 200 })],
      [fighter({ speed: 30, life: 3 })],
      true,
    );
    const log: Report[] = [];
    let outcome = playRound(battle, () => 0, 0, undefined, log);
    for (let round = 0; round < 30 && outcome === 'going'; round++) outcome = playRound(battle, () => 0, 0, undefined, log);
    expect(battle.pieces![0].x).toBeGreaterThan(2);
    expect(outcome).toBe('won');
    expect(log.length).toBeGreaterThan(0);
  });
  it('keeps fighters from standing on one another', () => {
    const battle = createBattle(
      [fighter({ speed: 30, life: 50 }), fighter({ speed: 30, life: 50 })],
      [fighter({ speed: 30, life: 50 })],
      true,
    );
    for (let round = 0; round < 10; round++) playRound(battle, () => 0);
    const places = battle.pieces!.map((piece) => `${piece.x},${piece.y}`);
    expect(new Set(places).size).toBe(places.length);
  });
});
