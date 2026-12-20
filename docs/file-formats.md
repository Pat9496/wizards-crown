# File formats

What the engine has found in the player's own copy. Everything here was read from the images; sizes are in bytes.
Entries marked *unknown* have been looked at, not yet understood.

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

## C64 EasyFlash cartridge

A CRT image with a 64-byte header, hardware type 32 (EasyFlash), and 59 CHIP packets of 8,192 bytes over 30 banks:
bank 0 has only the `$A000` chip, banks 1 and up have a chip at `$8000` and one at `$A000`.
`web/src/data/easyflash.ts` reads it. The C64 program and its data are not yet decoded.
