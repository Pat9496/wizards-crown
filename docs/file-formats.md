# File formats

What the engine has found in the player's own copy. Everything here was read from the images; sizes are in bytes.
Entries marked *unknown* have been looked at, not yet understood.

## Maps and encounter tables (all versions)

Maps `0` to `6` and encounter tables `0` to `6` are each a 30 by 30 grid of 900 cells, row by row. The three versions hold
the same grids in different clothes, which `web/src/data/grids.ts` undoes:

| Version | Map | Encounter table |
|---|---|---|
| DOS | 900 bytes, then `1A` (Ctrl-Z) | 900 bytes, then `1A` |
| C64 | 2-byte load address, then 900 bytes | 2-byte load address, then 900 bytes |
| Atari ST | 900 big-endian 16-bit words | 900 bytes |

- **Map cells** hold a tile number in the low 7 bits and a mark in the top bit (bit 7 of the byte, bit 15 of the ST word).
  The highest tile number in maps 0 to 6 is 67, 81, 79, 73, 62, 79 and 62. Maps 1, 2, 4, 5 and 6 each mark two cells; maps 0 and 3 mark none.
  What the mark means is not known.
- **Encounter cells** hold the number of the monster group met on that cell (up to 104), `255` for none. They form
  large zones of one number, so they are a map of where each group roams.
- **All seven maps are cell for cell identical in DOS, Atari ST and C64.** The encounter tables agree too, bar three
  cells of table 1, where DOS has 19 at (23, 0), 31 at (27, 18) and 33 at (13, 25), and the Atari ST and the C64 have 255,
  255 and 0. The last two sit inside zones of 31 and 33, so DOS looks to have filled holes the others have; the first sits
  alone among 255s. The engine takes DOS's values for them (the first copy found, in the order DOS, Atari ST, C64);
the maps, which agree everywhere, are decided by majority.

`npm run map -- <0-6>` draws a map as coloured squares (one colour per tile number, the marked cells white) until the
tile pictures are decoded.

## Tile pictures (DOS and Atari ST)

A shape file holds 64 tiles of 16 by 16 pixels, `web/src/data/shapes.ts` reads them. Checked by drawing them: the
tiles come out as terrain, walls, shops, fighters and monsters.

| Version | File | Layout |
|---|---|---|
| DOS | `townshp.ds3`, `charshp.ds3`, `altshp.ds3`, `addshp.ds3`, `batshp.ds3` | 4,096 bytes then `1A`. A tile is 64 bytes: 16 rows of 4 bytes, 2 bits a pixel, the high pair first (CGA style). The file holds no colours. |
| Atari ST | `OUT.SHP`, `DUN.SHP`, `ALT.SHP`, `CHAR.SHP` | 8,228 bytes: a 16-bit word, 16 palette words (`0RGB`, 3 bits each), 2 more bytes (`0040` in the files seen, meaning unknown), then 64 tiles of 128 bytes. A tile is 16 rows of 4 bit planes of 16 pixels, as the ST's low resolution stores them. |

- **DOS colours.** Since the file has none, the reader uses the CGA palette of black, cyan, magenta and white. That is an
  assumption: it is the palette the pictures look right in, not one the game was shown to use.
- **Which sets go together.** `townshp.ds3` and `OUT.SHP` look to hold the same tiles in the same order (compared by
  eye). `charshp.ds3` draws fighters and monsters; `CHAR.SHP` and `ALT.SHP` have not been looked at yet, so pairing them
  with `charshp.ds3` and `altshp.ds3` is a guess from the names.
- **Maps use them, through a terrain table.** A map's tile numbers go up to 81, and the outdoor terrain table turns a tile
  number into a shape number of the 64 (`web/src/data/terrain.ts`). Tiles 0 to 62 are their own shape; tiles 63 to 81 are
  shapes 24 to 28, 35 to 40 and 48, 50 to 56, in that order (24, 25, 26, 27, 28, 35, 36, 37, 38, 39, 40, 48, 50, 51, 52, 53,
  54, 55, 56). Drawn with `OUT.SHP` (Atari ST) or `townshp.ds3` (DOS) and that table, all seven maps come out as coherent
  places: walled districts with brick, lanes, plazas, shops and a castle. DOS and Atari ST draw the same map.
- **C64.** `INN.SHP` on disk 1 is 512 bytes behind a load address, too small for these sets; the C64's main tiles are
  not found yet.

`npm run tiles -- atari-st OUT` or `npm run tiles -- dos char` draws a set as a sheet of 8 by 8 tiles.

## Terrain tables

Each table has 128 entries, one per tile number. `web/src/data/terrain.ts` reads the outdoor one.

| Version | File | Entry |
|---|---|---|
| Atari ST | `OUT.TER`, `DUN.TER` (768 bytes) | 6 bytes: a 16-bit shape number, 2 attribute bytes, a 16-bit `0A00`. |
| DOS | `outterr.dst`, `batterr.dst` (512 bytes) | 4 bytes: 2 attribute bytes, `0A`, a shape number. |

- **Outdoor.** `OUT.TER` and `outterr.dst` agree for tile numbers 0 to 81, the ones the maps use. Past 81 the ST's entries
  are zero and DOS's are leftover bytes, so the reader ignores them. In `OUT.TER` the attribute bytes are all zero.
- **Dungeon and battle.** `DUN.TER` and `batterr.dst` are the same idea with attributes, but they differ in a few shape
  numbers (the first is 13 in the ST, 12 in DOS), so their pairing is not understood yet.
- **Inn.** `innter.dst` (108 bytes, 27 entries of 4 bytes) starts with shape numbers 0, 1, 2, 3 like `OUT.TER`, so it is probably
  the inn's table; it has not been checked further.

## DOS files

The GOG copy, 93 loose files in one folder, read by `web/src/data/dosFiles.ts`. The programs run under DOSBox there.

| Files | Notes |
|---|---|
| `wc.exe` (185,894), `wiz.exe` (6,772), `wiz-p.exe` (3,249) | MS-DOS executables (`MZ`). `wc.exe` is the largest and probably the game. |
| `map0` to `map6` | 901 bytes each. The ST's `MAP.0` to `MAP.6` are 1,800. |
| `enc0` to `enc6`, `encount.dat` | 901 bytes each, and 648. Encounter tables. |
| `ddata.src` to `ddatl.src`, `dmapa.src` to `dmapl.src`, `hardataa.src` to `hardatal.src` | Per-dungeon data, maps and hard-mode data (A to L). |
| `dunaptab.msg` to `dunlptab.msg` | Per-dungeon message tables. |
| `dunmess.src`, `dunmess2.src`, `dunmess3.src`, `dunmaze.src`, `fm1.src` to `fm3.src`, `innmap.src`, `qstn.src` | Dungeon messages, maze, and other `.src` data. |
| `addshp.ds3`, `altshp.ds3`, `batshp.ds3`, `charshp.ds3`, `townshp.ds3` | 4,097 bytes each. Shape sets. |
| `batterr.dst`, `innter.dst`, `outterr.dst`, `party1.dst`, `party2.dst` | Terrain and party data. |
| `conver.wcr`, `monsrec.dat`, `e000e104.dat` | *unknown* |
| `goggame-*` | GOG's installer metadata, not game data. |

Roles are guessed from names and sizes; nothing here is confirmed yet.

## Atari ST disks

Both disks are 720-sector single-sided images (368,640 bytes): 512-byte sectors, 2 sectors per cluster, FAT12.
`web/src/data/atariSt.ts` reads them.

### Program disk (label `WGAME`)

| File | Size | Notes |
|---|---|---|
| `WIZARD.PRG` | 8,496 | GEMDOS executable (`60 1A` header). The loader. |
| `WIZARD.DAT/WIZAR.PRG` | 227,422 | GEMDOS executable (`60 1A` header). The game. |
| `WIZARD.DAT/WIZPIC.DAT` | 32,034 | *unknown*, probably a picture. |
| `WIZARD.DAT/INNA.RSC` | 4,568 | *unknown*, probably a GEM resource file. |
| `DESKTOP.INF` | 478 | The ST desktop's settings. |

### Data disk (all in `WIZARD.DAT/`)

| Files | Size | Notes |
|---|---|---|
| `MAP.0` to `MAP.6` | 1,800 each | Maps. *Layout unknown.* |
| `ENCOUN.0` to `ENCOUN.6` | 900 each | Encounter tables. *Layout unknown.* |
| `DUNDATA.A` to `DUNDATA.L` | 288 each | Dungeon data. |
| `DUNXDAT.A` to `DUNXDAT.L` | 2,364 each | Dungeon extras. |
| `DUNXMAP.A` to `DUNXMAP.L` | 1,800 each | Dungeon maps. |
| `DUNXTEX.A` to `DUNXTEX.L` | 470 to 3,071 | Dungeon texts, per dungeon. |
| `DUNMESS.1` to `DUNMESS.3` | 877, 895, 888 | Dungeon messages. |
| `DUNMAZE.MPF`, `DUNMAZE.SHP` | 1,200, 132 | Maze map and shapes. |
| `OUT.SHP`, `DUN.SHP`, `ALT.SHP`, `CHAR.SHP` | 8,228 each | Shape sets: outdoor, dungeon, alternate, characters. |
| `OUT.TER`, `DUN.TER` | 768 each | Terrain tables. |
| `OUT.INI` | 42 | Outdoor start data. |
| `ITEMDATA.DAT` | 2,250 | Items. |
| `MONSTBLS.DAT` | 5,014 | Monster tables. |
| `PARTY.DAT` | 1,824 | The party. |
| `FM.0` | 1,989 | *unknown* |
| `TEXTAND.STR` | 10,918 | Plain ASCII text, in the game's own markup. |
| `TEXTQ.DAT`, `TEXTX.DAT` | 227, 6,115 | Text, in the same markup (combat help, status). |

The file roles above come from the names and from a first look at the bytes; none is confirmed by the code yet.

## C64 disks

Two 35-track D64 images (175,531 bytes: 174,848 plus 683 error bytes), read by `web/src/data/d64.ts`. Every file is a PRG,
whose first two bytes are its load address. `MAP0`, for instance, is 902 bytes: 2 and then 900, where the DOS maps are
901 and the ST maps 1,800.

| Disk | Files |
|---|---|
| `DISK1` (27) | `INN`, `CAMP`, `MONSTER`, `QUICK`, `W`, `PROGEND`, `INN.INIT`, `INN.SHP`, `INN.MAP`, `PARTY`, `MAP0` to `MAP6`, `ENCOUNTER0` to `ENCOUNTER6`, `FM1` to `FM3`. |
| `DISK2` (41) | `CAMP`, `DUNGEON`, `DUNGEONA` to `DUNGEONL`, `DUNMAP A` to `DUNMAP L`, `DUNDATAA` to `DUNDATAL`, `DUNMESS`, `DUNMESS2`, `DUNMESS3`. |

## C64 EasyFlash cartridge

A CRT image with a 64-byte header, hardware type 32 (EasyFlash), and 59 CHIP packets of 8,192 bytes over 30 banks:
bank 0 has only the `$A000` chip, banks 1 and up have a chip at `$8000` and one at `$A000`.
`web/src/data/easyflash.ts` reads it. The C64 program and its data are not yet decoded.
