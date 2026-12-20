# gamedata/

The developer's own copy of Wizard's Crown, for the tests and the dev server. The repository carries none of the game:
nothing in this folder but this README is committed (the root `.gitignore` sees to it).

- **`wizardscrown/`**: the game's images, loose:
  - the Atari ST program disk (a `.st` image whose name does not contain `Data`),
  - the Atari ST data disk (a `.st` image whose name contains `Data`),
  - the C64 EasyFlash cartridge (a `.crt` image), optional.

The tools and tests look here first, then in `../src/` at the project root.

Without any `.st` image, `npm test` stops and says so; `npm run test:nodata` runs the tests that need no game files.
