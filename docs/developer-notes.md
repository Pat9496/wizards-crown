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

## Where things are

| Path | What it holds |
|---|---|
| `web/src/data/atariSt.ts` | Reads an Atari ST floppy image: FAT12, folders, files. |
| `web/src/data/easyflash.ts` | Reads a C64 EasyFlash `.crt`: its CHIP packets by bank and address. |
| `web/src/data/files.ts` | Finds the player's images in `gamedata/wizardscrown/` and `src/`. |
| `web/tests/` | The tests (vitest, in Node). `synthetic.test.ts` needs no game files; `disks.test.ts` reads yours. |
| `web/tools/` | Command-line tools. |
| `docs/file-formats.md` | What is known of the game's files. |
| `gamedata/` | Your own copy of the game (git-ignored). |
