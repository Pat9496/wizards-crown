# C64 decoding tasks

What is known of the C64 version, and what is still to find. The engine reads every version into one common model
(`web/src/game/model.ts`), so each C64 reader should return the same shape as its DOS and Atari ST counterpart.
[file-formats.md](file-formats.md) has everything decoded so far.

## Ground rules

- Work on a branch of its own. Add new files only: `web/src/data/c64*.ts` and tests in `web/tests/`. The shared files
  (`web/src/data/load.ts`, `web/src/game/model.ts`, the docs) are wired up afterwards, by whoever merges.
- Nothing of the game is ever committed: no disk images, no extracted files, no pictures made from them. Tools may read
  `src/` or `gamedata/wizardscrown/` and write renders to git-ignored names (`web/*.png`).
- Follow the existing style: TypeScript, Prettier (`npm run format`), ESLint clean, no comments in code, tests beside
  each reader, and none claimed that were not run. Claims about what a byte means go in the docs marked as inferred
  unless the code proves them.
- Check with `npm test` (needs the game files), `npm run test:nodata`, `npm run lint`, `npx tsc --noEmit`.

## What is already read

| Thing | Where on the C64 | Reader |
|---|---|---|
| Disks | Two D64 images, 35 tracks, 175,531 bytes each | `web/src/data/d64.ts` |
| Maps and encounter tables | `MAP0` to `MAP6`, `ENCOUNTER0` to `ENCOUNTER6` on disk 1 | `web/src/data/grids.ts` |
| Dungeon messages | `DUNMESS`, `DUNMESS2`, `DUNMESS3` on disk 2 (screen codes) | `web/src/data/screens.ts` |
| Monsters | 76 records of 55 bytes at offset 4,239 of `MONSTER` on disk 1 | `web/src/data/monsters.ts` |

All of these agree with the DOS and Atari ST versions, so they are a way to check a method before trusting it elsewhere.

## Found since

The cartridge's own directory of 158 files (`web/src/data/easyflashFiles.ts`) held most of what was missing, and the
notes the first pass of this work produced were checked against the images before use:

- The town tiles: `TOWN.SET` and `TOWN.SHAPE` (see Tile pictures in [file-formats.md](file-formats.md)).
- The outdoor terrain table, in `CROWN.INIT`, equal to the Atari ST's.
- The item table, `ITEMDATA`, equal to the Atari ST's, names in screen codes.
- What the cartridge is: the disk files and more, in one directory (see the end of file-formats.md).
- The character and monster tile sets (`CHAR.SET` with `CHAR.SHAPE` and `ALT.SHAPE`), `BATTLE.SHAPE`, and the terrain
  table in `MON.INIT` are read in `web/src/data/tilesets.ts` and `web/src/data/terrain.ts`.
- The per-dungeon files `DUNMAP A` to `DUNMAP L`, `DUNDATAA` to `DUNDATAL` and `DUNGEONA` to `DUNGEONL` are read in
  `web/src/data/load.ts`, `web/src/data/dungeonData.ts` and `web/src/data/dungeonTexts.ts`.

## Still to find

1. **Other tile sets.** `INN.SHAPE`. DOS's `charshp.ds3` and the Atari ST's `CHAR.SHP` show what to expect
   (`npm run tiles`).
2. **Other terrain tables.** `INN.INIT` holds a table of the same kind as `CROWN.INIT`; compare it with the Atari ST's
   `DUN.TER`, DOS's `batterr.dst` and `innter.dst`.
3. **Dungeon and party data.** `DUNGEON`, `INN.MAP`, `PARTY`. Which of the files that differ between a disk and the
   cartridge matter.
4. **The meaning of the stat bytes** of the monsters, the party's records and the items, in any version.

## What to hand back

For each thing found: a reader with a test, a short section of format notes (layout, sizes, how it was checked against
the other versions, and what remains unknown), and any difference from DOS and the Atari ST worth keeping as a variant.
