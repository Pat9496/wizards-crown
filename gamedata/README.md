# gamedata/

The developer's own copy of Wizard's Crown, for the tests and the dev server. The repository carries none of the game:
nothing in this folder but this README is committed (the root `.gitignore` sees to it).

- **`wizardscrown/`**: your copy of the game, in any or all of these forms:
  - the DOS files, loose, in a folder of their own (the one holding `wc.exe`), e.g. `DOS/`,
  - the Atari ST program disk (a `.st` image whose name does not contain `Data`) and data disk (one whose name does),
  - the C64 disk images (`.d64` or `.g64`),
  - the C64 EasyFlash cartridge (a `.crt` image).

The tools and tests look here first, then in `../src/` at the project root, and in the folders directly inside each.

Without any of them, `npm test` stops and says so; `npm run test:nodata` runs the tests that need no game files.
