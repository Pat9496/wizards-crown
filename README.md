# Wizard's Crown

*A new engine for SSI's 1985 tactical fantasy role-playing game, in TypeScript, for the browser and later the
desktop. Like OpenMW for Morrowind, it ships none of the game: it plays your own copy.*

**Status: early.** The engine reads the game's disks. It does not play it yet.

## What works today

- Reading the Atari ST disk images (`web/src/data/atariSt.ts`): the FAT12 file system, folders included.
- Reading the C64 EasyFlash cartridge image (`web/src/data/easyflash.ts`): its CHIP packets, by bank.
- `npm run inspect` lists everything found on your disks and cartridge.
- The file formats found so far are written down in [docs/file-formats.md](docs/file-formats.md).

## Where it is going

The aim follows the [Ultima V engine](https://github.com/synthwave-pixel/ultima5) this project is modelled on: the
original game, played the way a modern player expects, without giving up what made it itself.

- **Ship none of the game.** Every map, picture, word and table is read from the player's own files.
- **Keep the original one setting away.** Changes to the rules are options, with the original as a choice.
- **A controller is enough.** Every choice can be made with a d-pad and two buttons.
- **Measure before changing.** The rules are worked out from the game's own code and data, and tested against them.

## Your copy of the game

Put your Atari ST disk images (`.st`) and, optionally, the C64 EasyFlash cartridge (`.crt`) in
`gamedata/wizardscrown/`. [gamedata/README.md](gamedata/README.md) has the details.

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
