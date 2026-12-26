# Wizard's Crown

*A new engine for SSI's 1985 tactical fantasy role-playing game, in TypeScript, for the browser and later the
desktop. Like OpenMW for Morrowind, it ships none of the game: it plays your own copy.*

**Status: early.** The engine reads the game's files, and a browser page shows the seven maps in the game's own tiles.
It is only partly playable so far: see "What works today".

## Which copies it plays

Any of them. The aim is one engine that takes whichever version you own:

| Version | What it reads | Reader |
|---|---|---|
| **DOS** (likely the most common, e.g. GOG's) | The game's loose files | `web/src/data/dosFiles.ts` |
| **Atari ST** | The two `.st` disk images | `web/src/data/atariSt.ts` |
| **C64** | The two `.d64` disk images, the `.g64` images of version 1.3, the EasyFlash `.crt` image, or any of them (the cartridge alone is enough; of the disks, only `.g64` side 1 holds the tile pictures) | `web/src/data/d64.ts`, `web/src/data/g64.ts`, `web/src/data/easyflash.ts`, `web/src/data/easyflashFiles.ts`, `web/src/data/c64.ts` |

**Best of all worlds.** The engine is meant to be the best of every version combined, so that whichever copy you have,
you get the same best experience: nothing in the game's rules, screens or features may depend on which version the
data came from. Where one version holds something another lacks, the engine fills the gap from the rest of the files
it is given, or makes it itself; where you own several versions, it uses what each does best. None of the original
data is shipped either way.

In a release build the data of all three versions comes with the build (`npm run build`, see
[docs/builds.md](docs/builds.md)), so a complete build plays the same whichever copy you supply: the copy only shows
that you own the game, and your files win over the bundled ones file by file. Without a bundle (a plain `npm run dev`
or a build on a machine holding fewer than three versions) the page lists the loops that your files cannot support:
for example Dungeon Explore and the original tactical battles run the DOS program and need the DOS files, and Walk
needs a starting party, which only the DOS and Atari ST versions are read for so far.

## What works today

- **A map viewer in the browser** (`npm run dev` in `web/`). On the first visit it asks for your game files: the DOS
  folder, the Atari ST disk images, the C64 disk images or cartridge, or a `.zip` of them, picked as files or as a
  folder or dropped on the page. They stay in your browser's storage and are not uploaded. It draws the seven maps and the twelve dungeons with
  the tile pictures of whichever versions you have (Atari ST, C64 or DOS, to choose between), and can show the encounter
  zones and the marked squares and read out any square under the pointer. Left and right arrow keys change map.
- **A first playable loop** (DOS data needed for the rules). Tick "Walk" to step over the world with the arrow keys, search
  with S, and meet what the encounter tables give: monster groups are fought out with the game's own battle rules and the
  wounds and poison stay with the party, won fights pay coins and the items the monsters carry, taverns and temples rest and restore it, the party panel shows each member's coins and items, the shops (general shops, Armory, Moneychanger, caravan merchant, Alchemist, trainer and Wizard's Shop) work from the controls, the Town Mayor, the Lord of the Manor, the thugs and the girl, the merchant caravan, the temple door and the bones with random items are played, fights are played round by round with attack, wait, magic item and power spell commands with weapon, armour and spell numbers from the DOS, Atari ST or C64 version, and First aid, Pray, Cure poison and Leave camp work from the controls, and Save and Load keep the game in your browser.
  With the DOS version, "Explore" on a dungeon runs the program's own dungeon command loop from the first entrance in a
  small built-in 8086 interpreter: the arrow keys move, `<` and `>` turn, and the other command keys (`?` shows them) go
  to the program, whose messages from your copy's text are shown as they come; each square event runs its own routine
  (the bartender of the Rusty Nail, for example), fights start from the events that call for them and, with the "Fights inside the dungeon loop" box on (the default), are played by the program itself inside the loop: its quick combat question and battle board take the keys, the Battle look and the Rules from monster numbers apply, and the camp is the program's own (a party that loses a dungeon fight is robbed of its coins and
  most of its items and leaves the dungeon, as in the original; the "Lost fights rob the party" box turns that off). With the box off a fight is played in a separate Tactical battle or by the Ported battle, and `M` opens the camp
  controls. The program's own picture of the view is drawn beside the messages, and when you leave a dungeon or take its
  stairs, its changed map is kept (in a saved game too) and found again when you enter it; after the stairs the page shows
  the new dungeon's map and messages. The "Check the engine alongside" box (on by default) runs the ported dungeon engine on the same keys beside the program and lists any difference below the messages; it does not change how the dungeon plays. The moves, `<`, `>`, `A`, `C`,
  `E`, `F`, `M`, `N`, `O`, `S`, `T`, `W` and `?` have been seen to work in the tests; there is no shopping yet.

- Reading every kind of media above, and telling which versions a set of files holds (`web/src/data/images.ts` in the
  browser and in Node; `web/src/data/files.ts` finds the player's copy on disk, in Node only).
- Reading the seven 30 by 30 maps and encounter tables from DOS, Atari ST and C64 into one common model
  (`web/src/data/load.ts`, `web/src/game/model.ts`). The three agree cell for cell on the maps; where they differ
  (three encounter cells), the loader notes it, and the encounter tables follow the most complete copy (DOS first).
- Reading the three dungeon messages from every version into the common model: the DOS ones are Apple II text-page
  dumps, the C64's are screen codes, the ST's plain lines (`web/src/data/screens.ts`). The versions word them
  slightly differently; all variants are kept.
- Reading the 90 items from DOS, the Atari ST and the C64 cartridge (`web/src/data/items.ts`); the Atari ST's and the
  C64's are identical, and DOS's differ in one spelling.
- Reading the 76 monster records from every version (`web/src/data/monsters.ts`): the creatures are the same, a few
  stat bytes differ. DOS's numbers are the default, and the "Rules from" choice in the viewer picks the version whose monster and item numbers the fights use (a separate "Battle rules from" choice does the same for weapons, armour and spells); both are kept in a saved game.
- Reading the 16 by 16 tile pictures from the DOS and Atari ST shape files (`web/src/data/shapes.ts`) and the outdoor
  terrain table that links the maps' tile numbers to them (`web/src/data/terrain.ts`). With them, `npm run map` draws
  the seven maps in their real tiles.
- `npm run inspect` lists everything found, per version; `npm run map -- 1` draws a map (`npm run map -- D` a dungeon); and
  `npm run tiles -- atari-st OUT` or `npm run tiles -- dos char` draws a set of tile pictures.
- The file formats found so far are written down in [docs/file-formats.md](docs/file-formats.md).

Desktop (Tauri) and mobile (Capacitor) wrappers are configured but not built yet: see [docs/builds.md](docs/builds.md).

## Where it is going

The aim follows the [Ultima V engine](https://github.com/synthwave-pixel/ultima5) this project is modelled on: the
original game, played the way a modern player expects, without giving up what made it itself.

- **Ship none of the game.** Every map, picture, word and table is read from the player's own files.
- **One game, whichever copy.** The versions are read into one common model, so the rules and the screens never know
  which one they came from.
- **Keep the original one setting away.** Changes to the rules are options, with the original as a choice.
- **A controller is enough.** Every choice can be made with a d-pad and two buttons. The page reads a gamepad (D-pad or left stick, A and B) and shows a key menu for the letter commands; it has been tested with fake pad input only, not with a real controller yet. See [developer notes](docs/developer-notes.md#controller).
- **Measure before changing.** The rules are worked out from the game's own code and data, and tested against them.

## Your copy of the game

Put your copy in `gamedata/wizardscrown/`: the DOS files in a folder (`DOS/`), and/or the Atari ST disk images (`.st`),
the C64 disk images (`.d64` or `.g64`) or the C64 EasyFlash cartridge (`.crt`). [gamedata/README.md](gamedata/README.md) has the details.

## Building

```sh
cd web
npm install
npm run dev          # http://localhost:5173/
npm test             # every test, with your copy of the game
npm run test:nodata  # only the tests that need no game files
npm run lint && npm run format:check
npm run build
```

[Developer notes](docs/developer-notes.md) say where things are.

## Credits

The engine's code is under the MIT licence: see [LICENSE](LICENSE). Wizard's Crown itself is not included and remains
its owners'; the engine plays the player's own copy.

- **Wizard's Crown**, by Strategic Simulations, Inc. (1985).
- The [Ultima V engine](https://github.com/synthwave-pixel/ultima5), whose layout and working method this project
  follows.
