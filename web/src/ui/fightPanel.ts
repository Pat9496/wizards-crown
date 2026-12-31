import { field, element } from './dom.ts';
import { applyBattle, characters, partyLost } from '../game/session.ts';
import { fightGroup, fightLabel, fightRound, finishFight, MAX_ROUNDS, startFight } from '../game/fightGroup.ts';
import { opponents, type Commands } from '../game/battleRun.ts';
import { attemptSpell, castable } from '../game/magic.ts';
import { magicSlots, spendCharge } from '../game/spells.ts';
import type { EncounterGroup } from '../game/model.ts';
import type { FighterItem } from '../game/fighters.ts';
import type { SpellRule } from '../data/items.ts';
import type { PlayState } from './playState.ts';

export interface FightPanelDeps {
  play: PlayState;
  commandBox: HTMLElement;
  battleLog: HTMLElement;
  battleButton: HTMLButtonElement;
  battleSelect: HTMLSelectElement;
  battleGroups: EncounterGroup[];
  effects: unknown;
  startCharacters: { name: string; record: Uint8Array }[];
  info: HTMLElement;
  partyNames: string[];
  random: (most: number) => number;
  itemTable: () => FighterItem[];
  monstersNow: () => { name: string; stats: Uint8Array }[];
  itemEffects: () => unknown;
  spellNamesNow: () => string[] | undefined;
  spellRulesNow: () => SpellRule[];
  giveRewards: (records: Uint8Array[], defeated: Uint8Array[]) => string[];
  showParty: () => void;
}

export interface FightPanel {
  begin: (group: EncounterGroup) => string;
}

export function createFightPanel(deps: FightPanelDeps): FightPanel {
  const {
    play,
    commandBox,
    battleLog,
    battleButton,
    battleSelect,
    battleGroups,
    effects,
    startCharacters,
    info,
    partyNames,
    random,
    itemTable,
    monstersNow,
    itemEffects,
    spellNamesNow,
    spellRulesNow,
    giveRewards,
    showParty,
  } = deps;
  const commandRows: { slot: number; select: HTMLSelectElement; target: HTMLSelectElement }[] = [];
  const roundButton = element('button', 'Round', { type: 'button' });
  const spellName = (spell: number) => spellNamesNow()?.[spell] ?? `spell ${spell}`;
  const buildCommands = () => {
    commandBox.replaceChildren();
    commandRows.length = 0;
    if (!play.activeFight || !play.session) return;
    const { fight, live } = play.activeFight;
    fight.battle.party.forEach((fighter, slot) => {
      if (fighter.dead || fighter.down) return;
      const name = fightLabel(fight, slot);
      const select = element('select', '', { 'aria-label': `Command for ${name}` });
      select.append(new Option('Attack', 'attack'), new Option('Wait', 'wait'));
      magicSlots(play.session!.records[live[slot]]).forEach((magic) =>
        select.append(new Option(`Cast ${spellName(magic.spell)}`, String(magic.slot))),
      );
      castable(play.session!.records[live[slot]], spellRulesNow()).forEach((spell) =>
        select.append(new Option(`Magic ${spellName(spell)}`, `m${spell}`)),
      );
      const target = element('select', '', { 'aria-label': `Target of ${name}` });
      opponents(fight.battle, slot).forEach((foe) => target.append(new Option(fightLabel(fight, foe), String(foe))));
      commandRows.push({ slot, select, target });
      commandBox.append(field(name, select), field('at', target));
    });
    commandBox.append(roundButton);
  };
  const beginFight = (group: EncounterGroup): string => {
    if (!play.session || !itemEffects()) return '';
    const live = characters(play.session);
    const fight = startFight(
      live.map((k) => play.session!.records[k]),
      live.map((k) => partyNames[k] ?? `character ${k}`),
      group,
      monstersNow(),
      itemTable(),
      random,
      false,
      live.map((k) => play.session!.poison[k]),
    );
    play.activeFight = { fight, live };
    battleLog.textContent = '';
    buildCommands();
    return ' A fight begins: choose a command for each character and press Round.';
  };
  roundButton.addEventListener('click', () => {
    if (!play.activeFight || !play.session) return;
    const { fight, live } = play.activeFight;
    const commands: Commands = (slot) => {
      const row = commandRows.find((entry) => entry.slot === slot);
      if (!row) return undefined;
      const target = row.target.value === '' ? undefined : Number(row.target.value);
      if (row.select.value === 'attack') return target === undefined ? { kind: 'attack' } : { kind: 'attack', target };
      if (row.select.value === 'wait') return { kind: 'wait' };
      if (row.select.value.startsWith('m')) {
        const spell = Number(row.select.value.slice(1));
        const tried = attemptSpell(play.session!.records[live[slot]], fight.battle.party[slot], spell, spellRulesNow(), random);
        if (tried === 'poor') return { kind: 'wait' };
        const fizzle = tried === 'fizzle';
        return target === undefined ? { kind: 'cast', spell, fizzle } : { kind: 'cast', spell, target, fizzle };
      }
      const spell = spendCharge(play.session!.records[live[slot]], Number(row.select.value));
      if (spell === undefined) return { kind: 'wait' };
      return target === undefined ? { kind: 'cast', spell } : { kind: 'cast', spell, target };
    };
    const lines = fightRound(fight, random, commands, spellNamesNow());
    const shown = [...(battleLog.textContent ? [battleLog.textContent] : []), ...lines];
    if (fight.outcome === 'going' && fight.rounds < MAX_ROUNDS) {
      battleLog.textContent = shown.join('\n');
      buildCommands();
      showParty();
      return;
    }
    const result = finishFight(fight, spellNamesNow());
    applyBattle(play.session, result.party);
    const loot = giveRewards(play.session.records, result.defeated);
    play.activeFight = undefined;
    buildCommands();
    showParty();
    battleLog.textContent = [...shown, ...loot].join('\n');
    info.textContent = `The fight is over: ${result.outcome === 'won' ? 'the party wins' : result.outcome === 'lost' || partyLost(play.session) ? 'the party is lost' : 'nobody wins'}.`;
  });
  battleButton.addEventListener('click', () => {
    const group = battleGroups[Number(battleSelect.value)];
    if (!effects || !group) return;
    const result = fightGroup(
      startCharacters.map((character) => character.record),
      startCharacters.map((character) => character.name),
      group,
      monstersNow(),
      itemTable(),
      random,
    );
    battleLog.textContent = [
      ...result.lines,
      result.outcome === 'won' ? 'The party wins.' : result.outcome === 'lost' ? 'The party is lost.' : 'The fight goes on.',
    ].join('\n');
  });
  return { begin: beginFight };
}
