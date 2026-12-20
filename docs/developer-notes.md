# Developer notes

Building, testing and finding your way round the code. For the project itself, see the [README](../README.md).

## Quick start

```sh
cd web
npm install
npm run dev
npm test
npm run test:nodata
npm run lint && npm run format:check
npm run build
npm run inspect      # lists the files on your disks and the cartridge's chips
```

- **Your copy of the game** goes in `gamedata/wizardscrown/` (see [gamedata/README.md](../gamedata/README.md)). It is
  never committed.
- **Node 22 or later.** `npm run inspect` runs TypeScript directly on Node's own type stripping.

## Design

The engine is meant to combine the best of every version (DOS, Atari ST, C64), so that any one copy gives the best
experience. The readers in `web/src/data/` are per version; what comes next is a common game-data model that all of
them fill, with the rules and the screens written only against that model. Where a version lacks something another
has (a picture, a table, a sound), the model gets it from another version if the player has one, or the engine makes
it. DOS is the first to support well, being the most common copy.

## Where things are

| Path | What it holds |
|---|---|
| `web/src/data/dosFiles.ts` | The DOS version's loose files, found by name whatever the case. |
| `web/src/data/atariSt.ts` | Reads an Atari ST floppy image: FAT12, folders, files. |
| `web/src/data/d64.ts` | Reads a C64 `.d64` disk image: its directory and files. |
| `web/src/data/easyflash.ts` | Reads a C64 EasyFlash `.crt`: its CHIP packets by bank and address. |
| `web/src/data/grids.ts`, `web/src/data/load.ts` | Read the maps and encounter tables of each version and merge them into the common model (`web/src/game/model.ts`). |
| `web/src/data/shapes.ts`, `web/src/data/terrain.ts` | Read the 16 by 16 tile pictures of the DOS and Atari ST shape files, and the terrain table linking tile numbers to them. |
| `web/src/data/files.ts` | Finds the player's copy in `gamedata/wizardscrown/` and `src/`, and says which versions it holds. |
| `web/tests/` | The tests (vitest, in Node). `synthetic.test.ts` needs no game files; `disks.test.ts` reads yours. |
| `web/tools/` | Command-line tools. |
| `docs/file-formats.md` | What is known of the game's files. |
| `gamedata/` | Your own copy of the game (git-ignored). |
