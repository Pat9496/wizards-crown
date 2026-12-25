# Game notes from outside sources

What published guides and the manual say about the game. These are claims from the sources, not findings from the player's
own files; `file-formats.md` holds what was read from the files. Where the two overlap, the file wins.

Sources:
- Andrew Schultz, walkthrough v1.0.1 (2000, Apple II): https://c64.tin.at/_single_files/wizards_crown.sol.txt (also on GameFAQs for the
  Apple II and C64, and at cheaters-heaven.com).
- The C64 manual (1986): https://archive.org/details/Wizards_Crown_1986_SSI. Other manual scans: https://www.mocagh.org/ssi/wizcrownaus-manual.pdf,
  https://www.lemon64.com/doc/wizards-crown/673, https://apple2online.com/wp-content/uploads/Wizards-Crown-Manual.pdf.
- The CRPG Addict's replay: http://crpgaddict.blogspot.com/2017/07/revisiting-wizards-crown-1985.html.
- No separate hint book turned up in a search.

## The quest

The ruined city south of Arghan holds Tarmon, who rules through the Wizard's Crown. Taking the crown and bringing it back
north to the city ends the game; finishing faster gives a better ending reward. The ruins hold twelve dungeons (A to L, see docs/file-formats.md); the guides
name three of them: the Old Thieves' Guild (2 levels), Gozaroth's Mansion (3 levels) and the Palace (6 levels).

- The thieves' guild master reveals the Old Thieves' Guild, 14 squares east of the ruins entrance. Its second level holds the
  emerald key and the location of Gozaroth's Mansion (west-central, due south of the city gate; needs the key).
- The mansion holds the three pieces of the Golem Staff (a barrel on level 1, the schoolroom fireplace on level 2, a chest of
  sticks on level 3) and Gozaroth, who gives the password `Robin` and warns of Ward Pact demons (each hurt by only one of bash,
  cut or thrust, chosen at random). The master's cloak is a trap.
- The Palace (south-east) opens with `Robin` and the emerald key. Level 3 is an invisible lightning maze, level 4 has magic doors
  that depend on each other's state, level 6 is the Garden of Life (a stream heals the party). Tarmon destroys magic weapons;
  taking the crown asks for a name, and the answer is `Dorval`. The temples in the ruins admit you with `SHALPA`.
- Dungeons cannot be saved in; resetting a dungeon is a title-menu utility. Keep 50 feet of rope for the guild and 150 for the
  Palace.

## Town and rules (manual)

- Party of up to 8. Attributes: strength, dexterity, intelligence, life, experience. Professions: sorcerer (INT 11), priest (7),
  fighter (5), ranger (3), thief (3). Dexterity 20 acts twice as often as 10.
- Coins: four kinds, each ten times the one before; a character carries at most 250 coins; prices in copper. Rest at the inn
  costs 40 copper a day for each character. This agrees with the four coin bytes found in the character record.
- Items: 10 per character, one weapon, one armour and one shield readied; torches burn while readied and are used up when
  unreadied or on entering the inn.
- Prayers (reserve, cost): stop normal bleeding 10/4, heal normal injuries 20/8, bless 25/10, stop serious bleeding 30/15,
  heal all injury 40/20, create food and water 45/20 (no effect), restore life forces 50/30, raise dead 60/45. A temple restores
  karma. Spells (power, difficulty): from Countermagic 1/0 to Mass Invisibility 8/100 and Fireball 8/100; the success chance is
  the cast-spell skill minus the difficulty. Sorcerers know every spell.
- Dungeon keys: `<` `>` turn, numbers move, A alter status, C check, E examine, F fight, M camp, N next, O open, S cast, T talk,
  W wait. Combat keys: A attack, C cast, D defensive attack, E stand, F fall prone, G guard, I inspect, K attack to kill, L
  load, M magic item, O door, P pray, Q quit turn, R ready, S sneak, T aim, U turn undead, V scan, W look, Z dodge.
- Combat: at most 6 squares a turn, a diagonal costs half as much again, a shield covers the front and the left, flails ignore
  shields, axes can break them, spears reach two squares. Defender ability is the weapon skill halved plus the shield skill,
  which is the shape of the hit roll found in the program. Damage is split into injury and bleeding by hit location.
- Skill gains per improvement: below 100 skill, 1 to 8; from 100, 1 to 4; from 150, 1 to 2; from 200, 1.
- Quick combat lets the computer fight a whole battle.
