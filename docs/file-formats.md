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

## Encounter zones and groups (DOS)

Read from the DOS program (`wc.exe`, routine at image offset `0xF5C0`) and checked against the files.

- **`encount.dat` in the other versions:** the same 648 bytes sit byte for byte in the Atari ST's `WIZARD.DAT/MONSTBLS.DAT`
  at offset `0x51` and in the C64's `MONSTER` at file offset `0xE07` (the disk copy; the cartridge copy is 2 bytes earlier).
- **The zone entries on the Atari ST:** `WIZARD.DAT/WIZAR.PRG` (on the program disk) holds the same packed stream as the C64,
  with each byte stored as a 32-bit word (the byte in the last position of the word), from file offset `0x9E3C`. Its
  unpacked entries equal DOS's for all 105 zones, including record 17.
- **Unpacking is not unique:** where a record has a count of 0 the packed form does not say whether it has an entry, so a
  reader has to try both; with the checks that an entry is 0, an event up to 30 or a group below 81, and a total of 105
  records, the stream of the Atari ST has 12 readings, differing only at the record pairs 12 and 13, 93 and 94, and 103 and 104.
  The reader (`web/src/data/encounterRules.ts`) takes the reading that leaves out the entry whenever it can, which gives
  DOS's records.
- **The C64 cartridge's stream is not the disks' stream:** its `INN` is 23,273 bytes against 23,302 on disk, the stream starts
  at `0x4454` (`0x4458` on disk), and the record for zone 90 says 7 (eight entries) but holds only four, `167 182 194 202`
  (DOS has `167 182 194 202 203 204 205 206`, as have the disks). The strict reading above fails on it; the reader then
  allows exactly one record to hold fewer entries than its count says, trying the earliest record first, and gets all 105
  zones, equal to DOS's except zone 90. Whether the cartridge really means zone 90 to be shorter is not known.
- **`e000e104.dat` on the C64:** the C64's `INN` holds it as a packed stream of 596
  bytes that starts at file offset `0x4458` on disk (`0x4454` on the cartridge). Each record is its count byte, its fixed
  byte and its entries (count plus one of them), except that the entry is left out when the record has just one and it is
  `0`, and the records 35 and 47, which are all zero in DOS, are the single byte `0xEA`. Unpacked this way it equals the DOS
  file except for one entry: record 17 has `83 83 13` on the C64 and `83 13 13` in DOS, so its second entry is a monster
  group (3) on the C64 and the event 19 in DOS and the Atari ST. DOS and the Atari ST agree, so the engine takes their value, which is also the value of the default order (DOS, then the Atari ST, then the C64).
- **When a fight or event starts** (routine at image offset `0xF5C0`, run after every step): the encounter cell under the party
  is the zone number `n` (255 means none). The party keeps one counter `c` for each zone (starting values in the header of
  `party1.dst` at offset 60, 105 bytes). The program draws `r` from 0 to `c` (a 0 counts as 1) and compares it with a limit
  from one of five tables of 105 bytes: the day table in the day and the night table at night. A table entry of 0 means the
  zone never starts anything by chance. When `r` reaches the limit, something starts: the counter drops by the step table's
  entry for that zone, or is set to the floor table's entry if it is smaller than the step, and is never left below the floor.
  The day or night flag is `DS:0x6DF0`, which the program sets from the hour in `DS:0x6DE3` (night from 16); values of 2 and
  more in that flag have not been looked at. The player's S command (the key table of the command loop sends `S` and `s` to it) runs the same routine in a
  search mode: the first draw is made as above and a fight or event picked at random if it fires; if not, a second draw is
  made, and when it reaches the third table's entry (a 0 never does) the zone's fixed entry (byte 1) is used and the counter
  lowered the same way; otherwise the program shows "Nothing is found." The tables (day, night, third, step, floor) sit in the DOS
  program at data offsets `0x338A`, `0x33F3`, `0x345C`, `0x34C5` and `0x352E`, and are byte for byte the same in the C64's
  `INN` at file offset `0x413B` on disk (`0x4137` on the cartridge). In `WIZAR.PRG` of the Atari ST they are the
  same five tables with each byte stored as a 32-bit word (the byte last), the first at file offset `0x944C`; each table starts
  424 bytes after the previous one, with another table of 105 words between the fourth and the fifth (not looked at), so the
  fifth starts at `0x9C94`. All five equal DOS's.
- **Which entry is used:** when something starts by chance the program picks a random entry of the zone's record; when the
  player searches the square (the S command) it uses the fixed entry, byte 1, instead.
- `e000e104.dat` (2,100 bytes) is 105 records of 20 bytes, one for each number an encounter cell can hold (0 to 104). In a
  record, byte 0 is the number of entries minus one, byte 1 is a single fixed entry (`0` for none) that the program uses
  instead of a random pick in some calls, and the entries follow from byte 2. The program picks one entry at random.
  - An entry with its top bit set is a monster group: its low 7 bits are a record number in `encount.dat`. The highest one used
    is `0xD0`, record 80, which is the last of the 81 records in that file.
  - An entry without the top bit is an event, not a fight. The program sends it to a switch at image offset `0xF772`
    (values 0 to 30, nothing above), and what each one does follows from the text its routine shows:

    | Event | Place or scene |
    |---|---|
    | 0 | The Crossed Swords Inn |
    | 1, 12, 15, 17 | Taverns: The Bluebird Tavern, The Unicorn's Horn, The Charging Bull, The Cloak and Dagger |
    | 2 | The Alchemist laboratory |
    | 3 | A temple |
    | 4 | The market square, where a caravan merchant offers goods |
    | 5 | The Armory |
    | 6 | The Moneychanger |
    | 7 to 11 | General shops ("A shop, here sells ..."): one routine called with the goods numbers 2, 7, 8, 9 and 11, so these shops sell torches, rope, bandages, lockpicks and crowbars (see the shop goods below) |
    | 13 | A routine that shows no text of its own; not yet identified |
    | 14 | The Town Mayor, with the reward for clearing something out |
    | 16, 21, 25, 26 | The Rusty Nail, A Ruined Building, A Mansion, The Palace: each sets the program's dungeon selector (`DS:[0x7311]` to `0x81`, `0x82`, `0x84`, `0x87`) and returns 4, so they look like ways into dungeons; not confirmed |
    | 18 | The trainer, where a skill is bought (`0x11ABB`) |
    | 19 | Merchants with guards, who turn out to be brigands |
    | 20 | The crowds in a square |
    | 22 | Thugs chasing a girl, who names a mansion to the northeast |
    | 23 | The Lord of the Manor, with a magic sword as reward |
    | 24 | Old weapons and equipment among bones |
    | 27 | The Wizard's Shop, which improves a magical item |
    | 28, 29 | A magic gate that asks for a spoken word (the words in the program are "Breakfast" and "Robin") |
    | 30 | The temple's magical front door, with a guard word |
  - Byte 1 is non-zero in records 1 to 12, 18, 19, 22 to 26, 29, 49, 60, 61, 71, 87, 93 and 103; records 24 and 60 also have
    random entries. Records 0, 35, 47 and 95 are all zero.
- `encount.dat` (648 bytes) is 81 records of 8 bytes: four monster numbers (an index into the monster table, `255` for an
  empty slot; the highest is 73) followed by four numbers, one per slot. The program reads a record by seeking to
  `record * 8`. The second four numbers run from 0 to 10 and set how many of that monster take part. For a fight on the
  map the program (image offset `0x12DF2` to `0x12E29`) takes `n`, draws a random number `r` from 0 to `n` and fields
  `r + 1 + n / 2` of them (rounded down), so 4 gives 3 to 7; in a dungeon (`DS:[0x7311]` not 0) it fields exactly `n`.
  It loads the 56-byte monster records (`monsrec.dat`, record number times `0x38`) for the four slots into a buffer of 224
  bytes and keeps at most 32 monsters on the field.

## Shop goods (DOS program)

The data group of `wc.exe` holds 14 records of 26 bytes at `0x322`, the goods of the general shops: the name as a NUL-ended
text, then a byte at offset 21, a signed 16-bit price at offset 22 and two more bytes at 24 and 25. The program reads the price
as a whole number. These 14 records are the first 14 items of the item table (same names, same price as the item's value), so a shop
buys item number k at its value in copper; the byte at 21 is the hands value the item gets in a carried slot (the item-creation
routine copies it to the slot's byte 6) and the byte at 24 is the item category. In the engine, events 7 to 11 sell items 2, 7, 8, 9 and 11 in that order (the order of events to goods is an assumption). The goods, with the byte at 21 and the price: key 1/1, wand 1/1, torch 1/2, scroll 2/2, vial 1/5, bottle 1/10, jar
1/20, 50' of rope 2/25, bandages 2/25, lockpicks 2/250, cloak 0/125, crowbar 2/50, ruby 1/7500, diamond 1/7800. What the last two
bytes mean is not known.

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
- **C64.** The town tiles are on the cartridge only, as `TOWN.SET` (4,095 bytes of 8 by 8 glyphs, 8 bytes each, loaded at
  `$8900`) and `TOWN.SHAPE` (512 bytes: 64 records of 8 bytes). A record is 4 glyph numbers (the tile's top left, top right,
  bottom left and bottom right 8 by 8 quarters; the two bottom ones are glyph numbers in the second 256 glyphs of the set,
  that is, the number plus 256) and 4 colours, one per quarter. A colour of 8 or more marks a multicolour
  quarter (2 bits a pixel; pixel value 1 and 2 are the overlay's two background colours, 3 is the colour less 8). Drawn so,
  with the inn overlay's backgrounds (white and green, set at `$D022` and `$D023`), they come out as the same tiles in the
  same order as the Atari ST's `OUT.SHP`. `web/src/data/shapes.ts` reads them. The `MONSTER` overlay sets `$D022` to white and
  `$D023` to blue, and `DUNGEON` sets `$D023` to blue, so the dungeon and battle tiles are drawn with white and blue.
  Nothing in the cartridge's programs sets them for the outdoor view, so white and green there are inferred from the
  inn and not confirmed. The C64 dungeon filler tile (shape 13) comes out mostly white where the ST and DOS draw waves.
  The two `.d64` disks hold none of these tile files, so a C64 copy from disks alone has the maps but no pictures. Searching all sectors of both disks, not just the files in the directory, for 24-byte runs from `TOWN.SET` and `CHAR.SET` found nothing, so the glyphs are not stored there in the same form (they may be packed or loaded by the fast loader from another place).
  `CHAR.SET` is the glyph set for the character,
  alternate and battle tiles: `CHAR.SHAPE` (the figures; records 34, 35 and 61 to 63 hold other data and
  draw as noise), `ALT.SHAPE` (it looks like the same figures in another pose, as the ST's `ALT.SHP` does) and `BATTLE.SHAPE` (the
  battle and dungeon terrain). Their extra colours are white and blue. `INN.SHAPE` does not decode with `TOWN.SET` and is not
  read. In the Atari ST and DOS sets the figures are `CHAR.SHP` and `ALT.SHP` (`charshp.ds3`, `altshp.ds3`), 64 each, ones
  that appear to hold the party members, monsters and a few objects. `characterTileSets` and `alternateTileSets` in
  `web/src/data/tilesets.ts` return all three versions.

`npm run tiles -- atari-st OUT` or `npm run tiles -- dos char` draws a set as a sheet of 8 by 8 tiles.

## Text screens (all versions)

The three dungeon messages (`dunmess.src`, `dunmess2.src`, `dunmess3.src` on DOS; `DUNMESS.1` to `DUNMESS.3` on the ST;
`DUNMESS`, `DUNMESS2`, `DUNMESS3` on the C64 disk 2) are a screen of text of 24 rows by 40 columns. All three versions
carry the same messages in different clothes, which `web/src/data/screens.ts` undoes:

| Version | Layout |
|---|---|
| DOS | A 1,024-byte dump of an Apple II text page: each byte is an ASCII character with its top bit set, and the rows are in the Apple II's interleaved order (row `r` is at `128 * (r mod 8) + 40 * (r div 8)`). |
| C64 | A 2-byte load address, then 1,024 bytes of C64 screen codes, rows in order. Letters have one case only (A and a share a code), so the C64's text is all capitals. A row may hold a literal `<CR>` prompt. |
| Atari ST | Plain text, one row to a line, lines ended with CR LF, with some NUL bytes; 877 bytes for the first message. |

- **The text differs between versions in wording.** The messages agree in meaning but not letter for letter: a capital
  in the middle of a line in the ST (`My old servants`), a missing comma in one, "Therefor" for "Therefore" in the ST,
  "touched with magical force" or "touched by magical force", an added "good luck, and" in the ST, and the C64's
  rewrapped last lines. The engine keeps every version's text (`Message.variants`) and uses the first it has, in the
  order DOS, Atari ST, C64; the C64 is last because its text has lost its case.
- **Other `.src` files.** `fm1.src` to `fm3.src` and `qstn.src` (1,092 bytes) look like the same kind of file and
  are not read yet; `dunaptab.msg` to `dunlptab.msg` are not understood.

## Monster tables (all versions)

76 monsters, `THIEF` first and `TARMON` last, each a name and 35 stat bytes. `web/src/data/monsters.ts` reads them.

| Version | File | Layout |
|---|---|---|
| DOS | `monsrec.dat` (4,256 bytes) | 76 records of 56 bytes: a 21-byte name (NUL padded, no article), then 35 stat bytes. |
| Atari ST | `MONSTBLS.DAT` (5,014 bytes) | 729 bytes of other tables (unknown; they start `00 01 FF 01 FF 01 FF FF`), then 76 records of 55 bytes: a 20-byte name with its article (`A THIEF`, `AN ASSASSIN`), then 35 stat bytes, then 105 bytes of a table that counts up from 0. |
| C64 | `MONSTER` on disk 1 (15,402 bytes, a program) | The same 55-byte records from offset 4,239, names in screen codes, with the article. |

- **The same 76 creatures** in all three: every name agrees once the article is dropped.
- **The stats mostly agree.** DOS and the ST differ in 19 of the 2,660 stat bytes (DOS and the C64 in 15, the ST and the
  C64 in 5): byte 18 in 16 monsters, and one monster each in bytes 3, 10 and 27. What a stat byte means is not known
  yet; the first records, `THIEF` for one, begin `08 0F 32 00 01 06`. Notes on the C64 program suggest the first three
  bytes are strength, dexterity and life (`THIEF` would be 8, 15 and 50, which looks right); that is not confirmed.
- **The engine keeps every version's stats** and defaults to DOS's. The viewer's "Rules from" setting (Default, DOS, Atari ST
  or C64) chooses the version whose monster stats and item records the engine reads (`monsterStats` and `itemRecord` in
  `web/src/game/model.ts`). Fights in the engine's own rules (the ported battle) and their rewards read the chosen stats. For
  the original tactical battle, the engine hands the DOS program a copy of `monsrec.dat` (4,256 bytes, 76 records of 56 bytes: a
  21-byte name and the 35 stat bytes) in which every stat block is replaced by the chosen version's (`web/src/game/monsterFiles.ts`);
  the program loads the four group slots' records from that file into its buffer at the pointer `DS:0x7C56`, and tests read that
  buffer back to see the chosen bytes (proven for the Atari ST and the C64 in `tests/monsterFiles.test.ts`). Item records are not
  replaced in the interpreter: the versions differ in one item name only, and the program's fight rules read other tables.

## Item table (DOS and Atari ST)

90 items, `KEY` first, from `KEY` and `WAND` and `TORCH` through weapons, armour and their modifiers to `EMPEROR'S`.
`web/src/data/items.ts` reads them.

| Version | Where | Layout |
|---|---|---|
| Atari ST | `ITEMDATA.DAT` (2,250 bytes) | 90 records of 25 bytes: a 20-byte name, then 5 bytes. |
| DOS | Inside `wc.exe` (at 158,578 in the GOG copy, found by the names `KEY`, `WAND`, `TORCH`, `SCROLL`) | 90 records of 26 bytes: a 21-byte name, then the same 5 bytes. The table goes on past the 90th with other data. |
| C64 | `ITEMDATA` on the cartridge only (2,250 bytes, 2-byte load address `$6000` not stored) | The same 90 records of 25 bytes, with names in screen codes. Every record, name included, equals the Atari ST's. The disks do not hold it as a file. |

The 5 bytes, whose meanings are inferred from the names they sit beside, not read from the code:

| Byte | Looks like | Evidence |
|---|---|---|
| 0 | Hands: 0 worn or not held, 1 one hand, 2 two hands | `DAGGER` 1, `CLAYMORE` 2, `STAFF` 2, `PLATE MAIL` 0 |
| 1, 2 | A 16-bit little-endian value | `DAGGER` 50, `PLATE MAIL` 5,000, `RUBY` 7,500 |
| 3 | A category | 0 dagger, 1 swords, 2 axes, 3 spears, 4 maces and staves, 5 flails, 6 bows, 7 crossbows, 8 shields, 9 weapon quality (`FINE`, `SHARP`), 10 `+1` to `+5`, 11 and 12 magic and dark kinds (`FROST`, `DOOM`), 13 armour, 14 armour modifiers, 15 gems, 16 coins, 17 odds and ends, 18 containers, 19 scroll, 20 lockpicks, 21 bandages, 22 torch, 23 crowbar, 24 rope |
| 4 | A power | `DAGGER` 5, `LONGSWORD` 16, `LEATHER` 5, `PLATE MAIL` 16 |

- **DOS and the Atari ST agree on all 90** but one spelling: `BRIGANDINE` in DOS, `BRIGANTINE` in the ST.
- **Names** carry control characters (tabs, line breaks) and some trailing code characters (`LIGHTNING(`, `STORM2`,
  `SOUL&`, `DEMON2`, `DEATH<`), probably marking text the game adds; the reader turns the control characters to spaces and
  leaves the rest. Items 86 to 89 are empty.

## Terrain tables

Each table has 128 entries, one per tile number. `web/src/data/terrain.ts` reads the outdoor one.

| Version | File | Entry |
|---|---|---|
| Atari ST | `OUT.TER`, `DUN.TER` (768 bytes) | 6 bytes: a 16-bit shape number, 2 attribute bytes, a 16-bit `0A00`. |
| DOS | `outterr.dst`, `batterr.dst` (512 bytes) | 4 bytes: 2 attribute bytes, `0A`, a shape number. |

- **Outdoor.** `OUT.TER` and `outterr.dst` agree for tile numbers 0 to 81, the ones the maps use. Past 81 the ST's entries
  are zero and DOS's are leftover bytes, so the reader ignores them. In `OUT.TER` the attribute bytes are all zero.
- **Dungeon and battle.** `DUN.TER` and `batterr.dst` are the same idea with attributes. The ST's shape numbers are the
  DOS's plus one, because its tile set has an extra tile inserted, so each version has to be drawn with its own set and
  table. `web/src/data/terrain.ts` reads 127 entries (`DUNGEON_TERRAIN_USED`). Tile numbers 64 and up mostly name a filler
  shape, and in DOS those from 120 are garbage, so the renderer draws a blank for a shape number outside the set.
- **C64.** `CROWN.INIT` on the cartridge (639 bytes): the outdoor table is 1 byte a tile number at offset `$180`, and its 82
  entries equal the Atari ST's. `INN.INIT` and `MON.INIT` hold tables of the same kind from the same offset (the inn's and
  the battlefield's); only the first 33 entries of `INN.INIT` match the outdoor one. `MON.INIT` equals DOS's
  `batterr.dst` in 126 of 127 entries.
- **Attributes.** Besides the shape, every dungeon and battle tile has two attribute bytes (and a constant third, `0A`). The C64's
  `CROWN.INIT`, `MON.INIT` and `INN.INIT` all hold the same three 128-byte tables at their start (the first attribute, the
  second attribute, the constant `0A`), then the shape table at offset `$180`. For 127 tiles the C64 tables equal DOS's
  `batterr.dst` exactly, so the attribute tables are shared by the outdoor, battle and inn views and DOS's outdoor `outterr.dst`
  just carries leftover bytes. The Atari ST's `DUN.TER` agrees for tiles 0 to 50 and differs after (its attribute bytes there are
  mostly `00`, `04` or other). Values seen in the first byte include `02`, `32`, `09`, `0C`, `08`, `0A`, `10`, `00`, `01`,
  `03`, `06`, `0E`, `FF`; what they mean (walkable, door, water, and so on) is not yet known, because I did not find a program in the
  cartridge that reads the tables by a plain address (they are probably reached through a pointer). `web/src/data/terrain.ts` reads them for the model.
- **Inn.** `innter.dst` (108 bytes, 27 entries of 4 bytes) starts with shape numbers 0, 1, 2, 3 like `OUT.TER`, so it is probably
  the inn's table; it has not been checked further.

## Dungeon maps

Twelve dungeons, A to L, each a 30 by 30 grid in the same layout as the outdoor maps with tile numbers up to 126:
`dmapa.src` to `dmapl.src` (DOS), `DUNXMAP.A` to `DUNXMAP.L` (ST) and `DUNMAP A` to `DUNMAP L` (C64). They are drawn with
the battle tile sets: `DUN.SHP` (ST), `batshp.ds3` (DOS), `CHAR.SET` with `BATTLE.SHAPE` (C64).

D to K are identical in all versions. The others differ, in cells: A, ST and DOS 7, DOS and C64 disk 671, DOS and C64
cartridge 6; B, ST and DOS 64, DOS and C64 disk 64, DOS and cartridge 4; C, the ST, DOS and C64 disk agree and the
cartridge differs in 566; L, ST and cartridge agree, DOS and disk agree, and the two pairs differ in 5. The model keeps
every version's map, DOS first by default.

## Dungeon texts

The shop talk, tavern talk and clues of each dungeon, a list of messages per dungeon.

- **DOS:** `dunaptab.msg` to `dunlptab.msg`. High-bit ASCII, mixed case; a `86` byte ends a message, `00` bytes are padding,
  low codes such as `82` (shown as an inverse toggle around the `y` and `n` of a prompt) are dropped, and a `1A` ends
  the file in dungeon F. Lines are not broken in the file, so words can run together where the original wrapped.
- **Atari ST:** `DUNXTEX.A` to `DUNXTEX.L`. Upper case, a `00` byte ends a message, `0D 0A` breaks a line.
- **C64:** inside the dungeon overlays (`DUNGEONA` to `DUNGEONL`, disk first, else cartridge), as screen codes ended by `00`,
  in one block after the code. The reader takes the run of text bytes with the most word breaks, splits it on `00` and
  drops what follows the last `00`. Some messages are the literal `<CR>` (a press-return prompt). In dungeons A and B it
  gives one message more than the other versions.

DOS and the ST have the same number of messages in ten dungeons; in I and J the ST has one more. The C64's count is within one of the ST's in every dungeon. The wording differs in
many messages, as it does for the three shared dungeon messages above. The model keeps each version's list.
`web/src/data/dungeonTexts.ts` reads them.

## Dungeons in the DOS program

The routine at image offset `0x18AEC` to `0x18C59` loads a dungeon. The dungeon number is the low 7 bits of `DS:[0x7311]`
(1 to 12, as the events 16, 21, 25 and 26 set it: 1, 2, 4 and 7). It reads `ddat?.src` (into a 312-byte buffer), `dmap?.src` (900 bytes), `hardata?.src` (a buffer of 2,122 bytes) and the message
file `dun?ptab.msg` (a buffer of 3,080 bytes); the names are templates in the data group at `0x5756` to `0x577F`. The high bit
is cleared from every byte of the message buffer, which turns the `0x86` separators of the file into `0x06`. The messages are split at the byte `0x06`; a table of 13 cumulative counts at `DS:0x57AB` (0, 41, 57, 108, 149,
212, 267, 317, 358, 376, 409, 418, 471) gives the number of messages of each dungeon, which are the counts the dungeon texts
of all three versions have (41, 16, 51, 41, 63, 55, 50, 41, 18, 33, 9 and 53). Each dungeon has its own handler: a table of
12 entries of `0x44` bytes at `DS:0x5BEA`, whose first word is the handler's address; the program calls it by far pointer.

The handler table at `DS:0x5BEA` is 12 rows of `0x44` bytes, 32 words each (the last row's tail is unused). Each word is the offset
of a far pointer in a block that starts at `DS:0x5F32`, four bytes an entry (offset, then segment), so a row names up to 32 routines of
that dungeon. The first entry, for dungeon A, is `0x1A4F:0x0005` (image offset `0x1A4F5`), the second `0x1A4F:0x01A6`, and the
routines lie in one overlay-like block from `0x1A4F0` on. The routine at `0x19C60` to `0x19CF1` reads the tile under the party
(the map buffer at `DS:[0x8BC6]`, 30 bytes a row, the party at columns and rows `DS:[0x78E4]` and `DS:[0x78E6]`) and, for the
squares that a table lookup marks as a trigger (kinds 1, 8, or 9 with a flag), calls the dungeon's routine by its number with the
square's map byte and a second argument. So what a dungeon square does is a small program of its own, written separately for each
dungeon; the common code only walks and fights. The engine does not yet read these routines.

- **The first routine of each dungeon is its entry.** It sets `DS:0x8BCC` and, when the dungeon is entered fresh (the top bit of
  `DS:[0x7311]` set, or `DS:[0x6DF1]` equal to 255), calls the shared routine at image offset `0x1A58A` (`0x1A4F:0x009A`) with three
  pointers to arrays of 8 bytes, one entry per character slot. It copies them into record bytes 79, 80 and 81 of each slot (just
  before the item slots): the column, the row and the facing (0 north, 2 east, 4 south, 6 west) in the dungeon. It then
  puts every slot whose record byte 31 is 1 on the map. The squares found this way:

  | Dungeon | Columns | Rows | Facing |
  |---|---|---|---|
  | A | 2 2 1 1 1 0 0 0 | 14 15 13 14 15 13 14 15 | 2 for all |
  | B (one entry) | 5 5 4 6 4 6 5 5 | 24 26 27 27 28 28 27 28 | 4 4 6 2 6 2 4 0 |
  | B (the other, chosen by `DS:[0x8BBE]`) | 19 18 20 18 20 19 19 19 | 4 5 5 7 7 5 6 7 | 4 6 2 6 2 4 6 6 |
  | C | 17 17 18 20 20 18 19 19 | 8 9 8 8 9 9 8 9 | 6 6 6 2 2 6 4 0 |
  | F | 6 7 7 9 9 7 8 9 | 9 8 10 8 10 9 9 9 | 6 4 0 4 0 6 4 2 |
  | L | 25 26 27 25 25 28 26 26 | 26 26 26 27 28 26 27 28 | 4 4 4 6 6 4 6 2 |

  Dungeons D, E, G, H, I, J and K hold several entrances in one table, chosen by the entrance number in `DS:[0x8BBE]` (an index
  times 8 into each array); D has 4, E, G and H 3, and I, J and K 2. The arrays (data group offsets, column, row, facing): D
  `0x655E`, `0x657E`, `0x659E`; E `0x66EC`, `0x6704`, `0x671C`; G `0x6802`, `0x681A`, `0x6832`; H `0x68F6`, `0x690E`, `0x6926`;
  I `0x6980`, `0x6990`, `0x69A0`; J `0x69B2`, `0x69C2`, `0x69D2`; K `0x6A7A`, `0x6A8A`, `0x6A9A`. Dungeon A's arrays are at
  `0x5B82`, `0x5B8A`, `0x5B92`; B's at `0x63DA`, `0x63E2`, `0x63EA` and `0x63F2`, `0x63FA`, `0x6402`; C's at `0x64BE`,
  `0x64C6`, `0x64CE`; F's at `0x67D0`, `0x67D8`, `0x67E0`; L's at `0x6AD0`, `0x6AD8`, `0x6AE0`. Dungeons D, G and some
  others first run a helper (`0x1973:0x043F`) for the character slots that are in use before placing them.
  Checked against the maps (tile number and `0x3F`): in A, B, D, F, G, I, J, K and L every square of every entrance is tile 0,
  the open floor; in C they are tiles 24, 27, 28, 34 and 35, none of them in the board's list of blocking tiles; in E one
  square is tile 6 and in H one is tile 10, both entries of the first entrance. That confirms the order column, row, facing.
  `web/src/data/dungeonEntries.ts` reads them.

- **How a square calls its routine** (`0x19C42` to `0x19CF1`, called with a character record and a flag). The routine reads the
  character's column and row from record bytes 79 and 80, takes the byte at that square in the first layer of the extras
  (`hardata?.src`, kept at `DS:[0x8BC6]`, 30 bytes a row), looks it up in the settings block (`ddat?.src`, at `DS:[0x8BD0]`) at
  offset 160 plus that byte to get a routine number, and then reads a kind byte from the extras at offset `0x808` (2,056)
  plus the routine number, which is the 256th byte of the 320 bytes of records. If the kind is 1 or 8, or is 9 and the flag
  is not 0, it calls the routine of the running dungeon with that number from the handler table above, passing the
  first-layer byte and the character record, and then sets `DS:0x6266` to 1. So the "small numbers" of the first layer are
  square types, the table from offset 160 of the settings maps a type to a routine number, and the 64 bytes at 2,056 of the
  extras give each routine's kind. In dungeon A the types 3 to 28 that occur map to routines with the same number; in dungeon B
  the types 2 to 5, 7 and 8 do (778 squares are type 8, kind 9), in D the most used type, 16, maps to routine 14 (kind 9), and in L the most
  used type, 7, to routine 4 (kind 5).
  Whether the kinds 2 to 7 and 10 are other triggers is not known.
- **The second routine of a dungeon** (`0x1A696` for A) sets the dungeon's counters and scans the map for the tiles 59 to 62
  (`0x3B` to `0x3E`), counting them and remembering where they are; those tiles are in the board's list of blocking tiles.

- **Entering a square** (`0x19A39` to `0x19B0E`, called when a character has moved). After the character's injury check it
  reads the second layer of the extras (the byte at `DS:[0x8BC6] + 900`) at the character's square. A value above 0 whose
  settings byte (the byte of that number in `ddat?.src`) does not have its top bit set is an area number `n` (below 32): the
  routine at `0x19B0F` sets that settings byte to `0x80` and walks the 8 bytes of record `n` (the 320 bytes of records start
  at offset 1,800 of the extras, so record `n` is at `1800 + 8n`) until an entry with its top bit set (255 ends the list).
  For each listed number whose settings byte is 0, the routine at `0x19B6F` sets that byte to 1, finds every square of the second
  layer that holds the number, and clears bit 6 of that square's map byte (`& 0xBF`), then, for each of the eight directions, calls the routine at `0x09D1` and repeats the clearing
  on the square it steps to, so the square's eight neighbours are uncovered too. Then the dispatch described above runs. Bit 6 of a map byte is set on 772 of 900 squares in dungeon A, on
  75 in B, on 598 of the marked squares in D and on nearly all in L, so clearing it looks like uncovering a square on the map
  (an unexplored flag); that reading is an inference, as is that the numbers are areas. It is supported by the Atari ST screenshots: in the 18 of them, squares in the 18 by 10 map window are either drawn normally or are pure black, and none shows the small marked tile that the terrain table holds for the indexes 64 to 119 (the ST table entry is shape 12, the DOS and C64 ones shape 13), although the square drawing at `0x03EC` indexes that table with the byte masked by `0x7f`, so the covered squares are blanked somewhere other than in that routine. Which squares those are on screen was not checked square by square against the map.
  The routine at `0x09D1` moves the square held in `DS:0x78E4` and `DS:0x78E6` one step in the direction in `DS:0x7AFA`
  (0 to 7, clockwise from north) using the bit table `1 9 8 12 4 6 2 3` at `DS:0x20EE` (bit 8 is east, 4 south, 2 west, 1 north),
  stops at the limits in `DS:0x2222` and `DS:0x2224` (41 and 35 in the file, so these are not the dungeon's own) and sets `DS:0x7B62`
  when the step would leave the grid. The 64 bytes at offset 2,056 of the
  extras are record numbers 32 and up, and are the routine kinds of the dispatch, not area lists.
  The values seen in the second layer: A and D have area numbers 1 to 11 and more, B has `0x80` on 37 squares, L on 167.

- **Command classes and tile classes** (`DS:0x5976`, 12 bytes, then `DS:0x5982`, 64 bytes). The 64 bytes are indexed by a map
  byte's tile number (`& 0x3F`, the byte `DS:0x7B44` that the routine at `0x08DD` fills from the map at the party's square):
  `0x80` for tiles 1, 3, 5, 6, 7, 10, 11, 21, 54, 55 and 59 to 62, which are exactly the board's list of blocking tiles; 1 for
  tiles 8, 9, 12 to 20, 22 to 24, 47 and 48; 0 for the rest (open). The dispatch loop at `0x19D48` to `0x19D66` repeats a move
  while the class of the new square is not negative. The first 12 bytes (`0 0 1 2 0 0 3 4 5 0 0 0`) are indexed by a command
  number instead: the routine at `0x1950D` (called from the command menu at `0x18690`, which tries 12 commands in a ring and
  prints a line for each one that answers 1) takes the command number minus 2. Class 0 answers 1 at once, class 4 answers the
  character's record byte `0x20`, and the other classes step the character one square forward (`0x19617`, by the facing in
  record byte 81) and answer from the square there: for class 3, 1 when the square's routine kind (see above) is 2, 4, 6
  or 7 and 0 otherwise; for class 1, 1; for the rest, 1 when the new square's tile is 59 or higher. So these commands
  depend on what lies ahead (a door or a trap, for example); the commands themselves are listed under "The original dungeon command loop run in the interpreter".
- **The search command** (`0x19DEB`): after the character's detection value is drawn, the square's routine kind decides. A kind of
  0 or 6 and up gets the plain answer (`0x1A011`). Kinds 1 to 5 compare the draw with a value from the settings block at
  offset `0x20` plus the routine number: on a draw at or above it the plain answer is given, otherwise the dungeon's routine is
  called (a kind 5 square calls it with the routine number as the argument; the rest with 0). So kinds 1 to 5 are squares that
  can be found by searching, which fits kinds 1 and 8 being triggers that fire on stepping.

  Details found with the harness and ported in `web/src/game/dungeon/search.ts`. The square searched is the one in front of the
  active character (the availability check at `0x1929:0x027D` leaves its coordinates in `DS:0x78E4` and `DS:0x78E6`), and the
  command is ignored when that square is outside the 30 by 30 grid. The character's value is the larger of record byte `0x17`
  and the skill at record byte `0x41` (readied items add the amount in their slot byte 5 when slot byte 4 is 16, capped at 255;
  record byte `0x21` is then taken off, down to 0), halved by the same dark test as the lock draw. `random(value)` is drawn
  first, always, even when the value is 0. With the settings byte at `0x20` plus the square's type as the threshold: a threshold
  above the draw gives the plain answer for kind 5, otherwise `random(value)` and `random(threshold)` are drawn and the routine
  runs with argument 0 when the first is below the second; a threshold at or below the draw calls a kind 5 routine with the
  square's type as the argument, and for the other kinds asks "A trap is found. Will you attempt to disarm it (y/n)?": yes calls
  the routine with argument 1, no clears the threshold byte and counts as a failure. The plain answer and a refused trap are
  failures: the clock moves 5 minutes and, in dungeons B and C, the fight draw of a failed lock runs (`applyFailure` in
  `doors.ts`). After every outcome the order prompt is printed again.

- **What a square routine looks like** (dungeon A's routine 3, `0x1AAC8`, as an example). It is ordinary compiled code that
  calls shared helpers rather than a data script: `0x17F6:0x01A4` shows message number `n` of the dungeon's text list (`0x17F6:0x0207`
  shows a message by pointer), `0x0FB6:0x0141` draws a random number, `0x0FB6:0x04F1` with the keys `0x6E` and `0x79` asks for
  `n` or `y` and returns whether the player said yes, `0x0FB6:0x007C` clears the text window, `0x1929:0x015C` is a check on one
  character (called with the character, 1 and 4), and the routine reads and writes the settings block (`DS:[0x8BD0]`, for
  example byte `0x23` as a flag), the party's records and the map. This one: if the leading character's record byte `0x42` is
  set, it shows message 5 and clears settings byte `0x23`, or message 6 when it was already clear; otherwise it draws 0 to 7
  and jumps through a table to messages 3 or 7, a yes or no question (`0x1AB6F`, which lowers byte `0x18` of every
  character that passes a check, then shows message 10 or 9), or another routine. So each routine is a small story event: a
  message, a question, a random draw, a check on the party and a change to the settings block.

- **Running the routines.** The routines run unchanged in the interpreter `web/src/game/cpu86.ts`, with the program image loaded at
  physical address 0 (so the segment numbers in the file are the real ones), the data segment at `0x2225`, the stack in its own
  segment, the stack limit word `DS:0x12` set to `0x100` and the dungeon's buffers placed in free data space (the extras, map,
  settings and message pointers at `DS:0x8BC6`, `0x8BC8`/`0x7B82`/`0x8BC4`, `0x8BD0` and `0x8BD2`, the grid limits `DS:0x2222`
  and `0x2224` set to 29). Only the edges are taken over by the engine (`web/src/game/dungeonMachine.ts`): the random draw
  (`0xFCA1`, a Wichmann-Hill generator whose seeds the program sets at start-up), showing a message by number
  (`0x17F6:0x01A4`, `0x18104`) or by pointer (`0x18167`; a pointer taken from the pointer table at `DS:0x8BD2` stands for the message
  of the same number), clearing the text window (`0xFBDC`), the yes-or-no question (`0x10051`), the three routines that save and
  reload the dungeon's files (`0x18C5B`, `0x18C86`, `0x18CB9`) and the call that leaves the dungeon (`0x12AE8`). The engine
  gets a list of events (message n, question and answer, save, leave) and the changed records and settings block back.
  Dungeon A's routine 3 is the bartender of the Rusty Nail: it shows message 3 or 7, or asks to be bought a drink (message 8, then
  10 for yes or 9 for no) or whether the player wants to start something (message 11), which on yes saves and leaves.
  Run in the interpreter with random draws and varied keys, 230 of the 231 routines (30, 10, 30, 19, 24, 32, 15, 15, 9, 27, 5 and 15
  in dungeons A to L) run to their end in at least one of three tries; routine 8 of dungeon H is a camp menu that waits for the
  `x` key at the right moment and is left out of the test. More edges are taken over for them: the blocking key read (`0x6724`,
  the function `0x066E:0x0044`; routines such as the character chooser wait for a letter, `x` leaves), the wait for Return
  (`0x1B874`, which every message helper ends with), the helper that shows two messages in a row (`0x1812C`, messages `n` and
  `n + 1`), the print-string routine (`0x61FE`, which the routines also call directly with a pointer from the message table),
  the BIOS call helper (`0x1393`, the C library's `int86`, which hands back its flags in `ax`; interrupt `0x16` reports no key
  waiting) and the two loaders that read a file by name (`0x18E4E`, `0x18F4D`). The port instructions `in` and `out` are accepted
  and do nothing. A routine that ends in an endless jump to itself (dungeon L's routine 9 after its last message) is the end of
  the game; the interpreter stops there and the engine reports it. What the events mean for a player (the text of each
  message number from the version's own list, the answers, the party's changes) is still to be put in front of a player.

The program also writes the state of a dungeon back (routines at `0x18C5B`, `0x18C86` and `0x18CB9`): it changes the last
letter of the file names (`ddat?.src`, `dmap?.src` and `dun?ptab.msg` templates, byte `0x62` or `0x63`) and saves or reloads
them, so a dungeon being played has its own working copy of the files. The reading of what `b` and `c` stand for has not
been checked.

### Square routine survey (DOS, from the disassembly)

The 231 per-square routines (`30, 10, 30, 19, 24, 32, 15, 15, 9, 27, 5, 15` for dungeons A to L) are small compiled C functions of the overlay block that starts at image offset `0x1A4F0`. `npm run survey-routines` walks each from its handler and counts what it finds.

- **Size:** 7,424 instructions in all, a median of 25 and at most 144 per routine; 29 routines have at most 10 instructions, 90 have 11 to 25, 73 have 26 to 50, 33 have 51 to 100 and 6 have more.
- **Shape:** 32 routines contain a loop, 9 a jump table (`jmp cs:word [si+table]`, bounded by the `cmp si, n` before it), none a string instruction, `int`, an indirect call or an undecodable byte. All 231 are decoded by the disassembler.
- **Calling convention:** a function starts with `mov ax, -n` and `call far 0000:1558`, which pops the return address, pushes `bp`, lowers `sp` by `n` (`ax` is `0x10000 - n`), sets `bp` to the new `sp` and puts the return address back. So locals are at `[bp+0]` to `[bp+n-1]`, the saved `bp` at `[bp+n]`, the return address after it and the arguments from `[bp+n+6]` (far call) or `[bp+n+4]` (near call). Plain functions use `push bp`, `mov bp, sp`. A `push cs` followed by a near call is a far call inside the overlay. Arguments are pushed right to left and the caller removes them with `add sp, n` or `mov sp, bp`. Results are in `ax`. The routines are called with the tile number and the pointer to the active character's record.
- **What they call:** 59 distinct far callees. The ones most routines use are the frame helper above (163 routines), `message` (`0x17F6:0x01A4`, 97), `clear` (`0x0FB6:0x007C`, 67), the message text printer (`0x17F6:0x0207`, 56), `0x1B85:0x0005` (54), `0x1973:0x043F` (38), `0x1B85:0x0024` (the wait for Return, 32), the message pair (29), the random function (`0x0FB6:0x0141`, 23), `0x1C5D:0x0008` (21) and the yes/no question (`0x0FB6:0x04F1`, 12). 54 routines also call near helpers of the overlay.
- **What they write:** absolute addresses in the data segment; 24 distinct ones for the routines' own writes, the rest goes through `si` pointers (the settings, the party records).
- **Functions the routines share.** Following calls down, the routines meet shared functions: `0x03C0F` (adds time to the clock with a carry from the minute byte into the hour byte; 70 routines), `0x0FB61` (reads the clock bytes and loops over the party records; 70), `0x19B6F` (the uncover routine of the squares above) and the shared entry routine `0x1A58A`. With loops supported the extractor lifts all of these.

### Square routine scripts (spike)

`web/src/game/dungeon/routines/extract.ts` (command line `web/tools/extractRoutines.ts`, `npm run extract-routines [-- out.json]`; the page runs it too, for the engine check) lifts each routine and the functions it calls from `wc.exe` into a version-neutral script (`web/src/game/dungeon/routines/script.ts`) and `web/src/game/dungeon/routines/runner.ts` runs it on a byte array standing for the data segment, with no 8086 instruction involved.

- **Format (JSON):** `entries` maps a routine's label (`A3`) to a function name; `functions` maps names to `{params, body}`. A body is a list of statements: `load` (a byte or word of the data segment into a temporary), `store`, `call` (a library function or another script function; its result goes into a temporary), `if` (a comparison expression with a `yes` and a `no` list), `switch` (a value, one list per case) and `ret`. Expressions are numbers, `arg` (parameter `i`), temporaries and `add`, `sub`, `and`, `or`, `xor`, `shl`, `shr`, `sar`, `mul`, `not`, `neg` and the comparisons (`eq`, `ne`, signed `lt`, `le`, `gt`, `ge`, unsigned `ult`, `ule`, `ugt`, `uge`, of byte or word width). Registers and the frame's locals do not appear; the extractor follows them symbolically along every path. Paths are duplicated rather than joined.
- **Library functions** are the ones the interpreter hooks, by name: `message`, `message_text`, `message_pair`, `clear`, `yes_no`, `random`, `save`, `load_file`, `wait_key`, `read_key`, `interrupt`, `battle` and `camp`. The extractor keeps the table from the DOS addresses to these names; the script itself has none. Any other function that cannot be lifted becomes a call to `lib_<address>` and has to be provided by the engine.
- **Loops:** a backward jump target starts a `loop` statement. Every register and frame slot that holds a value at the header becomes a numbered variable (`v`); the back edge is an `assign` (all right-hand sides are evaluated first) followed by `continue` with the loop's number. A jump to itself is `halt`, which the runner reports as the end of the game (dungeon L's routine 9).
- **Stack frames:** a function the symbolic lift cannot handle (a pointer to a local, an indexed frame access, an argument the caller never pushed, a function too large) is lifted again in stack mode. Locals and arguments then live in real stack-segment memory (`sload` and `sstore` at `bp` or `entry` plus an offset), every push is a store, the runner writes each call's arguments, return address and saved `bp`, the frame helper's leftover return bytes are reproduced, and the callees are lifted as `s_<address>` variants. A join reached from two or more paths is cut out as a continuation function `j_<address>_<lifter>_<registers>` (with the enclosing loop ids when it sits inside a loop, because a loop's variables and its `continue` belong to that loop), called with the registers that hold values. With this all 231 routines lift (`failures` is empty) and the seven stack routines A27, E19, G6, H4, H6, I6 and J4 are compared including their frame bytes. A routine that uses the program stack is not run by the live engine routines or the shadow check. The random item generator `0x17435` and the fight setup `0x12AE:0x0008` (outdoor branch included) lift in this mode; the allocator `0x21736` is not lifted but provided by the host (`Host.allocate`, script name `lib_21736`). The camp function `0x15CE6` lifts the same way (394 functions) and runs from real entry snapshots; a callee that reads an argument its caller never pushed (the window clear `0x6164` called from `0x1044E`) is served correctly now that calls to provided and symbolic callees write their frames. The setup, the quick combat and the camp function run as one chain in the engine from the setup entry snapshot (`fightChain.test.ts`).
- **The `start` trials that had been open:** the five differing trials of the full run (1194, 1831, 1839, 1862, 1868) came from the test's random source, which returned values up to 65,535 for a range of 31 one time in 16. The program uses such a value as an index into a local 32-flag array and reads the dead stack below it, which the Interpreter has filled with the frames of its deeper calls and the engine has not. With in-range draws, which the program's random function always gives, all 3,000 trials agree. The stack-frame functions are therefore only tested with in-range draws.
- **Result:** without stack mode 224 of the 231 routines lift (with 272 functions); stack mode (above) lifts the other seven. The ones that needed it: A27, G6, H4, H6, I6 and J4 pass a near pointer to a local (`lea ax, [bp+n]`; G6 and J4 to the file loader at `0x18E4E`, the others to a callee that fills a small array) and E19 calls a function that reads its first argument from a stack word its caller never pushed. The program header puts the stack segment (`SS` `0x2B02`) apart from the data segment (`DS` `0x2225`), so a callee that stores through such a near pointer writes into `DS:` at the stack offset while the caller reads its own stack, and the interpreter's file hook leaves the buffer untouched; what the caller reads is stale stack contents, which the engine does not model. Seven further routines now lift through three constructions: a jump table bounded by signed compares (`sub si, k`, `jl` out, `cmp si, n`, `jge` out, or the same with the taken branch inside), a search over a table of (value, target) pairs in the code segment (`mov si, 4n`, then `sub si, 4`, `jns`, `cmp ax, cs:word [si+table]`, `jnz`, `jmp cs:word [si+table+2]`, which becomes a chain of equality tests, so the scripts never read the code segment) and `idiv` after `cwd` (two library functions, `divide` and `remainder`, which raise a script error on a zero divisor as the interpreter does). A function that starts `push bp`, `sub sp, n`, `mov bp, sp` (the string comparison at `0x21DFE`) lifts too, and so does an indirect far call through a table in the data segment (`0x1A011`): the lifter evaluates the pointer's address expression against the memory of each of the twelve dungeons, lifts every target it finds and writes a `calltable` statement that lists them, and the runner reads the far pointer from the data segment at run time and picks the listed target. A routine's callees are lifted down to 12 levels and 60,000 statements per function. Two more library functions are named in the script: `heap_free` (the program's free-list `free(pointer, size)` at `0x21BAC`) and `fatal` (the disk error screen at `0x18EF7`, which the runner reports as an error because no routine reaches it). A callee that is called with `mov sp, bp` after it takes exactly the arguments it reads, taken from the top of the pushes, so `push si` as an argument is no longer taken for a save.
- **Library helpers:** the functions the lifter leaves as `lib_<address>` are hand-written assembly. These are provided by the engine (`web/src/game/dungeon/routines/library.ts`): `0x0790` (remove the object of group `DS:7B24`, member `DS:7B68` and clear the square's occupied bit when nobody else stands there), `0x0743` (place it at the cursor `DS:78E4`/`DS:78E6` when its entry is free), `0x0843` (rebuild the 128-entry occupant table at `DS:78FA` and `DS:797A`), `0x09D5` (move the cursor by the direction mask `DS:20EE[DS:7AFA]` and restore it when the way is off the grid), `0x08DD` and `0x08C9` (read and write the square under the cursor), `0x01154` (centre the view on the cursor and redraw 10 rows of 20 squares), `0x05568` (put an 8-byte item into the first free slot of a character's 10 or the party's 18; for a character with an item of class above 0, with the class read from the item table at `DS:0336` in steps of 26, it refuses when 5 carried items have a class above 0, or when the item is of class 2 and two carried ones are), `0x193EC` (pay an amount from the four coin bytes of a record, borrowing from the lower coins at ten times the value), `0x01410` (fill bytes) and `0x01276` (draw an 8 by 8 glyph of the font table at `DS:18D8`, 16 bytes a glyph, at text row `r` and column `c` of the 320 by 200 screen: video offset `r * 320 + c * 2`, four lines of one word in the even bank, then the same in the odd bank at `+0x2000` from the source word two bytes on; the registers are restored, so the call writes only video memory). The square drawing at the end of `0x0378` is the same kind of effect: after the tile image is chosen, `0x03EC` copies the 16 by 16 cell from `DS:[7B7C] + tile * 64` to video offset `(row - DS:78F0) * 0x280 + (column - DS:78EE) * 4` (eight lines of two words per bank, source stride 8, the odd bank starting four bytes on; with the shade flag `DS:7AFE` set every word is or-ed with `0x5555` on the first line of the even bank and the last line of the odd bank, otherwise the first word with `0x0040` and the second with `0x0100`), unless the hide flag `DS:7B6C` is set. The fight-lost screen is provided too (`web/src/game/dungeon/routines/screens.ts`): `0x1C30` (the fight result handler: nothing to do for result 0, which is all the battle hook gives), `0x10355` (clear the window, list the party with `0x03EE9`, choose a character with `0x03E04`, store the choice in `DS:6DEA`, then wait for a digit 1 to 9 for the leader in `DS:6DEB`), `0x066EC` (the video interrupt, an event), `0x06196` (the video mode word `DS:20D8` and the palette calls for modes 1 to 4) and `0x18CDC` (writes `0x63` to `DS:5768` and `DS:575E` and clears the DOS error word `DS:0059`). `0x10355` clears the window with an argument it never pushes: `0x06164` reads the word the frame helper of `0x1C30` left on the stack, `0x04C8`, so the mode word becomes `0x48`. A fight result other than 0 raises a script error, and so does `0x189BD` (the level reload after a won fight) as a library entry; the post-fight chain lifts it, `0x18CDC` and `0x18D49` instead (they are called from the glue after the camp function, not from the camp function). The file delete `0x1309` and rename `0x1346` are provided and only clear the DOS error word. The sight list at `0x0F0D` is provided too (`web/src/game/dungeon/routines/sight.ts`), with the walk it calls at `0x0C55`. It fills `DS:78FA` to `DS:7AF9` with `0xFF`, saves the cursor, and for each member of the group in `DS:7B16`, last first, takes the observer from the slot `DS:7B10`/`DS:7B14` (`0xFF` means the saved cursor) and the member from `DS:7B12`/`DS:7B16`. It then walks the line between them one square at a time (step bytes at `DS:7B0C`, direction bytes at `DS:7B0E`, accumulators at `DS:7B0A`, the slope index from the table at `DS:210D`, the position bytes at `DS:7B08`), reads each square's record from the tile table at `DS:7B7A` (byte 1 is the height, byte 2 the cost) and keeps a budget in `DS:7B38`. The line is blocked when the budget runs out, when the number of squares reaches `DS:7B4E`, or when the sector test of `0x1032` finds a wall side; the turn count in `DS:78D8` lets the walk swap its ends and try again. Visible members are stored from `DS:79FB` with their square counts 128 bytes further and sorted by count (a bubble sort); the number of entries goes in the byte at `DS:79FA` and in `DS:7B22`. The word at `DS:7B8E` is cleared by the scan and nothing in the scan sets it, so the scan's wall test is kept but only reached if another write lands on it. The pause at `0x0FEF4` (a busy wait on the timer that the interpreter's tick hook ends at once) is provided as a call with no effect on the data segment; the program's own clock is the party header, not this timer. Every one of the 224 lifted routines now has all its callees in the engine (211 before): the jump-table helper at `0x1CC7F` and the string comparison at `0x21DFE` lift, and the table call at `0x1A011` is a `calltable`.
- **Check:** `web/tests/routineScripts.test.ts` runs each lifted routine in the interpreter and in the runner from the same memory, the same random draws, answers and keys, a varied story and counters, and in half of the trials random item slots in the records, and compares the events and the whole data segment afterwards. All 224 routines (4 trials each; 24 with `WC_PARITY_FULL=1`) match in both, each trial with a square type that the dungeon's type table sends to that routine (3 for a routine that no type reaches), including the clock functions with their carry loops, the uncover routine's loops and the helpers above; the test reports which library helpers the trials reached (full run: removal 676 times, placement 144, cursor step 735, item placement 70, payment 29, view 6, fill 24, fight result and leader screen 281 each, video interrupt 30). A routine that reaches a function the engine does not provide is not compared on that trial. `web/tests/routineLibrary.test.ts` checks each helper on its own in the interpreter against the engine on randomised memory (see the developer notes), and `web/tests/routineFunctions.test.ts` does the same for three lifted functions (`0x21DFE`, `0x1CC7F`, `0x1A011` with its three targets), for the pause, and for `divide` and `remainder` against the 8086 `idiv` without game data.
- **Assumptions the lifter makes:** a call keeps `si` and `di` and loses `ax`'s old value, `bx`, `cx` and `dx`; writing half of a register that holds no value sets the other half to 0; the arguments of a call are the pushes counted by the `add sp, n` after it, or all pending pushes not made as saves of `si` and `di`. The differential test is what checks them.

## Dungeon data

Two blocks per dungeon, read by `web/src/data/dungeonData.ts` and kept raw, as the meaning of their fields is not known.

- **Settings, 288 bytes:** `ddata.src` to `ddatl.src` (DOS, 289 bytes with the `1A`, 312 in dungeons A and B), `DUNDATA.A` to
  `DUNDATA.L` (ST) and `DUNDATA A` to `DUNDATA L` (C64, behind a load address). The first byte is `80`. Most of the rest is
  zero, with small values from offset 34 on and a table of small numbers from offset 160. DOS and the ST are identical in
  nine dungeons (C to G and I to L); A and H differ in the last 32 bytes, B in three bytes near the start. The C64 settings
  (disk first, else cartridge) equal DOS's in all dungeons but A (25 bytes differ) and B (3).
- **Extras, 2,120 bytes:** `hardataa.src` to `hardatal.src` (DOS) and the first 2,120 bytes of `DUNXDAT.A` to `DUNXDAT.L`
  (ST, which pads to 2,364). It is two 30 by 30 layers of 900 bytes followed by 320 bytes of records. The first layer holds
  small numbers on some squares; the second holds mostly `80` (128) on a part of the squares. In every dungeon, 17 to 32 of the first 32
  8-byte slots of the records start with `FF`. What the numbers mean is not known. DOS and the ST agree except 6 bytes of dungeon A
  and 1 of C. The C64's extras are part of its `DUNGEON` programs and are not read.

## Ending screens

Three pages of text shown after the Crown is returned: `fm1.src` to `fm3.src` (DOS, text pages), `FM1` to `FM3` (C64) and
`FM.0` (ST, one file of three pages, each ended by a `00` byte, with `0D 0A` line breaks). All three tell the same story
with small wording differences; the third page is a short note that the game is over and the characters are saved, laid out
differently in the ST.

## Starting party

The ready-made party: a 544-byte header and 8 character records. DOS keeps them in two files, `party1.dst` (the header)
and `party2.dst` (8 records of 162 bytes); the ST in `PARTY.DAT` (1,824 bytes: the header and 8 records of 160 bytes).
A record starts with a 20-character name (the first is `LORD MILES OF ESLAKE`) and the
rest is raw; the DOS and ST records carry the same values with a different layout (the DOS has 2 more bytes). The
headers agree except for 11 bytes. The C64's `PARTY` (1,824 bytes, disk and cartridge, 1,312 bytes equal) is laid
out another way, as arrays of one field each for all characters, and is not read. `web/src/data/party.ts` reads the
DOS and ST ones, keeping the records raw.

## Party in the DOS program's memory

The program reads `party1.dst` (the 544-byte header, by the routine at image offset `0x188A`) and `party2.dst` (the 8 records,
into `DS:0x6DF7`), so slot `n` is at `DS:[0x6DF7 + 162 * n]`. The record byte that says whether the slot is in use (the
program tests for `1`) is at record offset 31; the file has `2` there for all eight characters, which may mean "can be
recruited", not confirmed. The offsets below are record offsets, found by adding 31 to the offset counted from that byte.

- **The in-use byte** (record offset 31) takes the values 0 to 3 in the program. 0 means no character; the menu for choosing
  who goes on the adventure (`0x03A8`, keys for "all" and "select") writes 1 for the chosen ones; the routine at
  `0x1E9E`, which the town menus call, turns every non-zero value into 2; values 3 are written when characters are
  added or removed (`0x15DB6`, `0x16A4E`). The tavern, the temple and the dungeon battle set-up test for exactly 1, and
  the file has 2 for all eight characters. The engine counts any non-zero value as a character that is in the party.

- **Tavern** (events 1, 12, 15 and 17, routine at image offset `0x10ABD`): every character in use whose byte at record offset
  33 is above 0 pays 10 over and over, and each time it is paid that byte drops by 1, until the byte is 0 or the character
  cannot pay. The program then moves the clock on in steps (`0x03A8:0x018F`, argument 72) until the hour (`DS:0x6DE3`) is
  0 or at least 16, sets `DS:0x6DF0` to 1, and, if a random number from 0 to 255 is 128 or more, shows one of four rumours.
  Byte 33 goes up by 1 at the end of every battle round (see "End of a round"), so it works like fatigue.
- **Money** (payment routine `0x03A8:0x026F`, which the shops use too): a character carries four coin bytes at record
  offsets 37 to 40, worth 1, 10, 100 and 1000 each. A payment adds the coins from the smallest kind up until the sum
  reaches the price, takes the price from that sum, and writes the rest back as coins of the kinds used so far (as many
  of the largest as fit, then the next, and so on); coins of larger kinds stay as they were. The starting characters have no
  coins in these bytes.
- **Buying an item** (engine rule, inferred from the starting records and not yet checked against the program's own
  routine): the item goes into the first free slot (item number with the top bit set) as an 8-byte entry: the item number,
  five bytes of 255, the item's hands value and a flags byte of 0 (not equipped). The price is paid first and only if a slot
  is free. The routine at `0x1E9E`, which the town menus call, removes every item numbered 2 (the torch) whose
  flags byte has the top bit set.
- **The rumours** (one of four at random): the password is "Breakfast"; there is a magic shop in the north-east corner of
  the inner wall; an emerald key will be needed for something; and without a +5 weapon the party will not last five
  minutes past the first temple. That settles the spoken word of the magic gate for
  event 28.
- **Temple** (routine at image offset `0x10F0F`): for every character in use, the byte at record offset 43 is set to the
  byte at record offset 77. In the starting records the two are equal (62 and 61 for the two characters that have any, 0 for
  the rest), so it looks like a current value restored from its maximum, probably magic points; not confirmed.
- **Other record bytes that fit a pattern:** offsets 24 and 25 are equal in all eight records (55, 50, 50, 65, 50, 45, 50, 40),
  probably current and maximum hit points.

The header is copied byte by byte into variables of the data group:

| Header offsets | Goes to | What it is |
|---|---|---|
| 0 to 13, 15, 16 | `DS:0x6DE0` onward, the same order | Mostly unknown. Offsets 6 and 7 are the position on the current map (15 and 28 in the file, which is the south side of map 0, the walled city), 8 is the current map number (0 in the file), 12 and 13 are the position in the whole world (0 in the file), from which the program works out the map number as `(y / 30) * 2 + x / 30 + 1`. |
| 18, 19, 20, 21, 22 | `DS:0x6DF2` to `0x6DF6` | Offset 18 is 1 in the file and `DS:0x6DF2` is the program's mode (it is set to 4 while on the map). |
| 60 to 164 (105 bytes) | `DS:0x7BED` | The 105 counters, one for each tile number, kept by the routine at image offset `0xF5C0`. |
| 316 to 322, 324 to 333 | `DS:0x7307` to `0x730D` and `0x730F` to `0x7318` | State such as the map entered from and the dungeon selector (`DS:0x7311`, header offset 326). Offsets 334 and 335 go to `DS:0x8C65` and `0x8C64`. |
| 400 to 543 (144 bytes) | `DS:0x7319` | 144 bytes, all `FF` in the file. |

## Fighters in a battle (DOS program)

When a fight starts the program builds up to 32 fighter entries of 50 bytes at `DS:0x7C58` (routines at image offsets
`0x12B52` to `0x12E98`). What it sets, and no more than that has been read:

- Byte 0 is the fighter's identity: `0x80 + slot` for a character of the party, or the number of the monster group slot
  (0 to 3, the position of the monster in its `encount.dat` record) for a monster. Byte 3 starts at 3 for both.
- For a character, in a dungeon fight (`DS:[0x7311]` not 0) bytes 1 and 2 are taken from character record offsets 79 and 80,
  and byte 46 from offset 81, which look like the character's starting square and a facing or order; on the map those
  are left unset.
- For a monster in a dungeon fight, bytes 1 and 2 are copied from two tables that the caller passes in (one square pair
  for each monster), and byte 46 is twice a random number from 0 to 3. The squares 64 to 127 of the battle board are
  filled with `0x0D` in that case.
- A monster's 56-byte record is loaded as it is (see above), and stat byte 18 (record offset 39) is put on the battle board
  next to the monster's slot, which fits a picture number but is not confirmed.

What the 35 stat bytes mean is still not known. The C64 notes name the first three as strength, dexterity and life; the
party's record has values of a similar size at offsets 21 and 22 (6 to 20) and a current and maximum pair at 24 and 25, but
that has not been tied to the monsters' bytes.

## Skills and the hit roll (DOS program)

- **The skill table.** The data group of `wc.exe` holds 30 skill names 18 bytes apart, the first (Close Combat) at data offset
  `0x106`. Each name from the second on is preceded by a letter (`D`, `I`, `S` or `E`) and a number from 1 to 6; the
  first has neither. The names, in order (the number in
  brackets is the skill's number): Close Combat (0), Sword (1), Axe (2), Spear (3), Mace (4), Flail (5), Bow (6), Crossbow (7),
  Shield (8), Awareness (9), Scan (10), Swimming (11), Stealth (12), Hunt (13), Track (14), First Aid (15), Search (16),
  Disarm Trap (17), Picklock (18), Haggling (19), Treat Poison (20), Treat Disease (21), Turn Undead (22), Alchemy (23), Luck (24),
  Read Ancient (25), Evaluate Magic (26), Cast Spell (27), Karma (28) and Power (29). The letters fit the attributes
  (Dexterity, Intelligence, Strength) and the other letter `E`; what the number is is not known.
- **A character's skills** are the 30 bytes from record offset 49 (offset `49 + skill number`) in the 162-byte record. The
  starting party fits: Lord Miles has Sword 81, Shield 57; "Battleaxe" Harold has Axe 74. The attributes sit before them,
  at record offsets 21 to 25: strength, dexterity, intelligence, life and a second life figure (55 and 55 for Lord Miles; the
  two are equal in all eight records, so probably current and maximum). Offset 43 is probably the current Karma, as the
  temple sets it from offset 77, which is Karma's skill byte (`49 + 28`).
- **A monster's skills** are read by the routine at image offset `0x8BE2` (called with a fighter and a skill number) from the
  monster's 56-byte record: skill 0 from record offset `0x2F`, 8 from `0x2E`, 9 from `0x30`, 10 from `0x31`, 11 from `0x1F`
  and 12 from `0x32`. As stat bytes (the record's name takes 21 bytes) these are stats 26, 25, 27, 28, 10 and 29, so
  those six of the 35 stat bytes are Close Combat, Shield, Awareness, Scan, Swimming and Stealth. A skill the monster
  has no byte for counts as 0. For a character the routine adds the bonus of the carried items that name that skill, and
  for skills 22 and 24 limits the value to the byte at record offset `0x2B`.
- **The hit roll** (routine at image offset `0xB4AD`, called by the attack routine at `0xB13F`): the attacker's number `a`
  and the defender's number `d` are prepared before the roll. Both are halved by a series of
  conditions that depend on the state of the fighter entries (for example when the attacker's byte 3 is 2, when a
  fighter's byte `0x1F` is 7 or more, when the defender is not where the attacker is aiming); the program then draws
  `x` from 0 to `a` and `y` from 0 to `d`, and the margin is `x - max(y, d / 4)`. A margin below 0 shows " but misses.",
  otherwise the attack goes on to the wound. The routine that gives the margin and its helpers have been read once;
  which condition means what is not known.
- **The reduction helper** (image offset `0x8DF2`, far call `0x080A:0x0D52`) takes a fighter entry and a number and
  returns the number reduced twice, never below 0. For a character (entry byte 0 has the top bit set) it first subtracts
  the byte at record offset `0x21` of that character's 162-byte record (if that byte is not smaller than the number, the
  result is 0). Then, for any fighter, it subtracts the entry's byte `0x30` the same way (a number not above that byte
  gives 0).
- **Defence value** (image offset `0xB345`, takes the attacker's and the defender's entry): the base is half of the
  defender's entry byte `0x31` when its byte `0x0A` is 6 or more, otherwise half of byte `0x10`. If the entry's shield byte
  (`0x11`) is 0 the base is the result. If its byte `0x26` is not 0 the result is 0. If the attacker's byte `0x0A` is 5
  the base is the result. For a monster whose record byte `0x19` is not 0 the base is the result. Otherwise a direction
  test on the defender's byte `0x2E` (routine `0xB40A`, which compares eight-step directions against `DS:[0x7AFA]`) decides:
  if it passes the base is the result, if not the shield byte is added to the base (at most 255).
- **Lower bound** (image offset `0xB457`, takes an entry and a number): the number is raised to at least half of the
  entry's byte `0x31` and at least its byte `0x04`; the result is 0 if the entry's byte `0x26` is not 0.
- **Order inside the attack routine** (`0xB13F`, arguments: attacker's and defender's fighter number): it calls `0xB2DC`
  for the attacker, takes the attacker's byte `0x10`, the defence value of `0xB345` and the lower bound of `0xB457`, and
  rolls with `0xB4AD`. A negative margin gives " but misses.". If the attacker's number is 8 or more, the defender must
  also pass a draw: `random(255)` must not be below the defender's Luck (skill 24), otherwise " but misses." appears. After a hit " and hits." is shown. When the defence value used the shield (flag `DS:[0x7BD0]`),
  two draws are made, `w = random(attacker byte 0x10)` and `c = random(defender shield byte 0x11)`; if `w` is not above
  `(max(c, shield / 4) + shield) / 2` the defender's byte
  `0x15` is put in `DS:[0x7BD2]` (the shield absorbs the blow and its strength is reported). The wound itself is worked
  out by the routine at `0xB77A` (called with both entries and the defender's number), which runs three passes over the
  helpers at `0xBADE`, `0xBBA8` and `0xBBFE`, which are described next.
- **Damage strength** (`0xBADE`, takes the attacker's entry, the defender's number and the weapon's damage number from
  entry byte `0x0C`, with the damage kind from entry byte `0x0B` kept in `DS:[0x7BDC]`): a damage number of 0 stays 0.
  The number gets +2 if the attacker's byte 3 is 4, and +4 if its byte `0x1B` is 2 and byte `0x1D` names the defender.
  The attacker's strength (character record offset `0x15`, or the monster record's byte `0x15`) minus 16, if positive,
  adds a quarter of that. If the attacker's byte `0x0A` is 4 and the defender is a monster whose record byte `0x19` is 4,
  the number becomes 128. For damage kinds 0 to 3 the final number is `random(n - 1) + 1`.
- **Shield wear** (`0xBBA8`): only when the shield absorbed the blow (`DS:[0x7BD2]` not 0). For kinds 1 and 3 (unless the
  attacker's byte `0x0A` is 2) a draw `random(63)` is added to it; for any other kind with byte `0x0A` not 2 nothing
  happens. If the sum (low seven bits) is below the damage strength, the shield-damage counter `DS:[0x7BE0]` goes up.
- **Protection** (`0xBBFE`, takes the defender's entry): for kinds 0 to 3 the protection is the defender's byte
  `0x16 + kind` (0 stays 0, otherwise `random(p - 1) + 1`); for kinds 4 and up it is the defender's byte `0x1A`. If the
  protection is at least the damage strength nothing more happens. Otherwise, if the shield absorbed, the shield's
  strength (low seven bits of `DS:[0x7BD2]`) is added to the protection, and the remaining damage is dealt: for kinds 0
  to 3 the damage strength minus the protection goes to the routine at `0xBD4E`; for kind 4 and up the damage strength is
  divided by the protection plus 1 and handled by `0xBC8F`/`0xBCE6`, which have not been read.
- **Hit location** (`0xBEB7`): a location 0 to 4 is drawn from a 32-byte table at data offset `0x2C2F` with index
  `random(15)`, plus 16 when the damage kind is 2 or more. The table is
  `0 0 1 1 1 2 2 2 3 3 3 3 4 4 4 4` followed by `0 1 1 1 1 1 1 2 2 2 2 3 3 4 4 4`. Four more 5-byte tables are indexed by
  the location: `0x2C1B` = 5 1 2 3 4, `0x2C20` = 2 4 3 1 1, `0x2C25` = 5 4 1 0 0 and `0x2C2A` = 31 15 15 63 63.
- **Wounding** (`0xBD4E`, takes the remaining damage and the defender's entry): the damage is multiplied by the location's
  value from `0x2C1B` (at most 250) and passed to `0xBCE6`. A monster whose record byte `0x19` is not 0 and for which a
  check at far address `0x0D34:0x0179` (with 4) is true takes nothing more. Otherwise the damage becomes
  `random(damage - 1) + 1` minus the protection (nothing if not above 0). Half of that times the value from `0x2C20` (at
  most 250) is the bleeding; it is added (to at most 255) to the defender's entry byte 7, or byte 8 if
  `random(255)` anded with the value from `0x2C2A` is not below it. The damage times the value from `0x2C25` (at most
  250) is compared with `random(99)`; if larger, `DS:[0x7BD4]` is set to 255, which marks a serious injury (the wording
  is a guess). The meaning of the locations is not known.
- **Injury** (`0xBCE6`, takes a number and the defender's entry): the number is added (to at most 255) to the attack's
  running total `DS:[0x7BDA]`. Then `random(31)` is drawn; if it is below the number the number is added to the entry's
  byte 6, otherwise to byte 5 (both at most 255). The combat text names "injury" and "serious injury", so these two bytes
  are probably the two kinds of injury. For damage kinds 4 and 5 (`0xBC8F`) the damage strength is first divided by the
  protection plus 1; kind 4 then goes to `0xBCE6` and kind 5 is added (to at most 255) to `DS:[0x7BD4]`.
- **Out-of-action check** (`0xBF2D`, takes an entry): the sum of its bytes 5 and 6 is compared with its byte 9. If byte 9
  is smaller than the sum the result is 1. If half of byte 9 is not below the sum the result is 0. Between those,
  `random(99)` is drawn and the result is 1 when the draw is not below byte 9.
- **Special monster and shattering weapons** (`0xB68E`): when the attacker's number is below 8 and the defender is a
  monster whose record byte `0x19` is 8, the blow is checked before the wound: if the attacker's entry has byte `0x0C`
  not 0 with byte `0x0B` above 2, or byte `0x0E` not 0 with byte `0x0D` above 2, the weapon is destroyed instead of
  wounding (the text says it shatters in a pyrotechnic explosion). The routine looks the weapon up among the character's
  items, resets the entry's bytes `0x0A` to `0x0E` and the weapon's damage bytes, and ends the turn. If no item is found
  the normal miss text follows. Otherwise the blow goes on to the wound as usual.
- **Turn order** (battle loop at `0x6A76`): a round is 12 ticks. In each tick every one of the 32 fighter slots has its
  counter (array at `DS:0x8298`) cleared of its top bit and raised by the entry's byte 4 (a character's record offset 22,
  a monster's stat 1), keeping 7 bits. Then the slots are visited once each in random order (the program draws `random(31)` and
  draws again when it hits a visited slot; the engine instead draws from the slots that are left, which gives the same
  distribution); a slot whose counter is 30 or more acts (routines `0x70EF` and `0x79A7`; one of
  them returning -1 ends the battle) and loses 30. After the 12 ticks the routine at `0x7E86` (end of a round) runs.
- **Start of a battle** (routine at `0x132FF`): the turn counters of the eight character slots start at 20 and those of the
  monster slots at 0, so the party is a little ahead in the first tick. For a battle in a dungeon the start squares come
  from the character records and the monster group's squares; where a battle on the map takes its start squares and its
  terrain from has not been found.
- **Starting an action** (`0x70EF`): a monster first draws `random(7)` and does nothing if the draw is below the byte at
  `DS:0x730E` (a value from the party header); entry byte `0x1E` counts down and the fighter does nothing while it stays
  above 0 afterwards. The entry's byte `0x30` (the injury penalty subtracted from attack and defence numbers) is set to
  the sum of bytes 5 and 6 (at most 255) only when `random(99)` is not below the fighter's life, otherwise to 0.
- **Fighter actions** (`0x70EF`): the action depends on entry byte `0x1B`; for a monster the usual action is the routine
  at `0xD34A`, for a character a command menu. The monster routine looks for ability codes in the four monster stat bytes
  6 to 9 (record offsets 27 to 30; helper `0xD4B9`): 2 sets entry byte `0x25` (the recovering flag of the end of a round),
  15 sets byte `0x21`, 16 sets byte `0x0A` to 6 and byte `0x21`, 14 sets byte `0x0A` to 5, 17 sets it to 3, 18 sets it to 2,
  1 (only if the byte at `DS:0x7BAB` is 0) sets byte `0x24`, and 19 leads to a separate routine at `0xD7D0`. The meaning
  of the codes is not named in the program. The routines for the other values of byte `0x1B` are at `0x90E:0x785`,
  `0xC3D0`, the spell routine at `0x80AE` and `0xD34:0x129F`.
- **Board directions** (routine `0x80A:0x4F8`, image offset `0x8598`): the direction from one square to another is found from
  four comparisons (first x less than second x, equal x, first y less than second y, equal y) combined into a code and
  looked up in the table `2 1 9 5 6 4 8 0` at `DS:0x243F`. The index is the direction: 0 north, 1 north-east, 2 east,
  3 south-east, 4 south, 5 south-west, 6 west, 7 north-west (y grows downward); the same square gives 8. The routine
  returns how far the fighter's facing (byte `0x2E`) is from that direction, `(facing + 8 - direction) mod 8`, and the table
  `0 1 2 3 4 3 2 1` at `DS:0x2D16` turns that into a cost. A monster picks the target with the lowest cost, that is the one
  it has to turn least for. The routine at `0xDB9C` tells whether the neighbouring square in a direction can be entered:
  the square must hold no fighter and its terrain must be passable. Passability uses a 64-byte table at `DS:0x22C4`
  indexed by the tile number (low 6 bits), where the value `0x80` blocks. The tiles that block are 1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61 and 62; all
  others can be entered.
- **Monster movement and targets** (`0xD4FF` onward): battles are fought on a board; fighters have a facing (byte `0x2E`,
  0 to 7) and a position (bytes 1 and 2). A monster finds the closest target in the list at `DS:0x7A7B` (the distance
  comes from a table at `DS:0x2D16` and a direction routine at `0x80A:0x4F8`), turns toward it, steps toward it, and
  attacks when the target is in front of it (helpers `0xD99A`, `0xDAB2`, `0xDB9C` and `0xDC15`). The board is 20 squares wide and 10 high (the program sets the largest x to 19 and the largest y to 9 at `0x68B8`; a
  tile is found at `row * 20 + column` in the board buffer at `DS:0x7B82`; a step off the board counts as blocked). The
  engine's runner uses that size, puts the party on the left facing east and the monsters on the right facing west, and
  lets every fighter turn toward the target it has to turn least for, step toward it, and attack when it stands next
  to it and faces it. The program's own start squares and how it builds the board's terrain are not known; the runner's
  board is open ground.
- **End of a battle** (`0x79A7`): a fighter takes part while its byte 3 is between 1 and `0x7F` and its byte `0x26` is 0
  (byte 3 is `0x80` for a fighter that is down and 255 for one that is dead). The routine returns -1 when no monster
  (numbers 8 to 31) is left, and also when no character (numbers 0 to 7) is left, and 1 otherwise. For monsters
  whose record byte `0x19` is 0 it first sets entry byte `0x20` to 255.
- **End of a round** (routine at `0x7E86`, run for every fighter whose byte 3 is between 1 and 254): for a character, the
  byte at record offset 33 goes up by 1 (to at most 255); that byte is what the reduction helper subtracts from attack
  and defence numbers, so it works like fatigue, and the tavern lowers it. If the entry's byte `0x2B` is not 0 it counts
  down, byte `0x29` is added to byte 5 and byte `0x2A` taken from life (at 0 the effect ends, byte `0x28` is cleared);
  the program does not say what causes this, but it follows the "treat poison" and "treat disease" skills. Then life
  (byte 9) goes down by bytes 7 plus 8 (the bleeding); at 0 the fighter is dead (byte 3 becomes 255). If byte `0x25`
  is not 0 the injuries and bleeding in bytes 5 to 8 go down by 4, 8, 3 and 5 (never below 0; table at `0x230C`) and
  life goes up by 5 to at most the maximum (the character record's offset 24, or the monster's stat 2). Last, if
  bytes 5 plus 6 reach life the fighter goes down (byte 3 becomes `0x80`).
- **Fighter numbers and set-up**: fighter numbers 0 to 7 are characters and 8 to 31 are monsters (the routines
  at `0xB1C6` and `0xB212` compare against 8). The battle set-up (routines at `0x6B47` for characters and `0x6CAA` for
  monsters, using byte tables at data offsets `0x2328` to `0x2354`) fills the 50-byte fighter entries.
  For a character the entry gets: byte 4 from record offset 22, byte 5 from offset 30 and byte 6 from offset 29 (the two
  injury counters), byte 9 (life) from offset 25, byte `0x0F` from offset 76 (Cast Spell), byte `0x11` (shield skill) from
  offset 57, byte `0x31` from offset 49 (Close Combat) and byte `0x0C` from offset 21 (strength) divided by 4; byte `0x10`
  starts as the same Close Combat value. For a monster the entry gets, from stat numbers (the record bytes from
  offset 21): byte 4 from 1, byte 9 (life) from 2, byte `0x0B` from 12, byte `0x0C` from 11, byte `0x0D` from 14,
  byte `0x0E` from 13, byte `0x0F` from 30, byte `0x10` and `0x31` from 26, byte `0x11` from 25, bytes `0x12` and
  `0x13` from 27 and 28, bytes `0x16` to `0x1A` (protection per damage kind) from 19 to 23 and byte `0x2F` from 15. A monster
  weapon (stat 31) adds its damage to byte `0x0C` and sets the kind and the weapon's skill; a monster shield (stat 32)
  gives the shield strength 4 if its number is `0x31`, otherwise 6. The routine at `0x9020` resets a character's
  entry to unarmed.
- **Item records and weapons** (DOS, 26 bytes at data offset `0x322`; a character's items are ten 8-byte entries from
  record offset 82: item number, a subtype, two more bytes, a skill number and a bonus for it (bytes 4 and 5), one
  more byte and flags whose top bit means the item is equipped; the top bit of the item number marks an empty slot). In the 26-byte record bytes 13 to 17 are five protection values, one per
  damage kind 0 to 4 (for example the first armour-like item has 20, 5, 5, 5, 3), byte 18 is the damage and byte 19 the damage kind (the dagger has 4 and 2,
  the scimitar and swords 1, the mace 0), bytes 20 and 21 are the hands, 22 and 23 the value, byte 24 the skill the item
  uses (0 Close Combat, 1 Sword, 2 Axe, 4 Mace and so on, the numbers of the skill table) and byte 25 the power. The routine at
  `0x52E4` collects these from a character's carried items into a buffer of protection values plus up to two damage and kind
  pairs; `0x8E4C` copies them into the fighter entry (damage to bytes `0x0C` and `0x0E`, kind to `0x0B` and `0x0D`), and
  adds the protection values to the entry's bytes `0x16` to `0x1A`, never above 255.
  The fighter's skill byte `0x10` is the character's skill for the item's skill number, raised by an item bonus for
  that skill, and byte `0x0A` is that skill number.
- **Shield message** (`0xB77A`): after a hit the program names the defender's shield. The text says the shield deflects
  the blow when `DS:[0x7BD2]` has its top bit set, otherwise that it blocks it, and adds that the shield is broken when the
  shield-damage counter `DS:[0x7BE0]` is not 0.

## Other texts

- `qstn.src` (DOS, 1,092 bytes): questions about the game's manual with the page that answers them. It is the DOS copy
  protection; it is not read.
- The ST keeps inn, combat and help texts in `TEXTAND.STR`, `TEXTX.DAT` and `TEXTQ.DAT`, as `00`-ended strings. DOS keeps
  the same kind of text inside `wc.exe` (for example the combat words from offset 168,734 and the inn menu from 161,761,
  with `02` marking the key letters), and the C64 inside its programs. They are not read; an engine writes its own.

## DOS files

The GOG copy, 93 loose files in one folder, read by `web/src/data/dosFiles.ts`. The programs run under DOSBox there.

| Files | Notes |
|---|---|
| `wc.exe` (185,894), `wiz.exe` (6,772), `wiz-p.exe` (3,249) | MS-DOS executables (`MZ`). `wc.exe` is the largest and probably the game. |
| `map0` to `map6` | 901 bytes each. The ST's `MAP.0` to `MAP.6` are 1,800. |
| `enc0` to `enc6`, `encount.dat` | 901 bytes each, and 648. Encounter tables, and the monster groups they lead to. |
| `ddata.src` to `ddatl.src`, `dmapa.src` to `dmapl.src`, `hardataa.src` to `hardatal.src` | Per-dungeon data, maps and hard-mode data (A to L). |
| `dunaptab.msg` to `dunlptab.msg` | Per-dungeon message tables. |
| `dunmess.src`, `dunmess2.src`, `dunmess3.src`, `dunmaze.src`, `fm1.src` to `fm3.src`, `innmap.src`, `qstn.src` | Dungeon messages, maze, and other `.src` data. |
| `addshp.ds3`, `altshp.ds3`, `batshp.ds3`, `charshp.ds3`, `townshp.ds3` | 4,097 bytes each. Shape sets. |
| `batterr.dst`, `innter.dst`, `outterr.dst`, `party1.dst`, `party2.dst` | Terrain and party data. |
| `e000e104.dat` | 2,100 bytes. Entries for each encounter number (see above). |
| `conver.wcr`, `monsrec.dat` | *unknown* |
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
| `WIZARD.DAT/WIZPIC.DAT` | 32,034 | The title picture, on the program disk: a Degas low-resolution file (a zero resolution word, 16 palette words, then 200 rows of 160 bytes in four bit planes, 320 by 200 pixels, 16 colours). The engine decodes it in `web/src/data/picture.ts`. |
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
| `ITEMDATA.DAT` | 2,250 | Items: 90 records of 25 bytes (see the item table below). |
| `MONSTBLS.DAT` | 5,014 | Monster tables. |
| `PARTY.DAT` | 1,824 | The party. |
| `FM.0` | 1,989 | The ending text, in plain lines; DOS has it as `fm1.src` to `fm3.src` and the C64 as `FM1` to `FM3`, in the screen layouts above. Not read yet. |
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

### G64 images (version 1.3)

`Wizard's Crown (v1_3) (Side 1).g64` and `(Side 2).g64` hold the same game as raw GCR tracks (333,744 bytes: a header
`GCR-1541`, 84 half-track slots and 42 stored tracks). `web/src/data/g64.ts` decodes the GCR sectors of tracks 1 to 35 into a
D64 image with error bytes (a sector it cannot read gets error 4), and the rest of the code treats it as a disk.

- **Side 1** is the complete game disk: 44 files with the label blank (`BOOT`, `W`, `INN`, `MONSTER`, `CAMP`, `QUICK`, the maps and
  encounter tables, `TOWN.SET`, `TOWN.SHAPE`, `CHAR.SET`, `CHAR.SHAPE`, `ALT.SHAPE`, `BATTLE.SHAPE`, `INN.SHAPE`,
  `MON.INIT`, `CROWN.INIT`, `ITEMDATA`, `PARTY`, `FM1` to `FM3`, `BOOT2`, `PREGAME.O`, `W.PRO.O`, and more). Every data file
  equals the cartridge's byte for byte; `BOOT`, `W`, `INN` and `BOOT2` differ in a few bytes or in size (the disk's loader
  and copy check). Track 35 (17 sectors) holds nothing readable, and no file needs it. Because it holds the tile
  files, **a C64 copy from this disk alone can draw its own pictures**, unlike the `.d64` disks.
- **Side 2** is the dungeon disk (label `WC`, 45 files), but on every track the last sector is cut off in the image (35
  sectors), so most of the dungeon programs and some maps and messages cannot be read; they are treated as
  missing, and the other C64 sources are used for them. `DUNMAP`, `DUNDATA` and `DUNMESS` files that read in full equal
  the cartridge's.

The viewer and tests list `.d64` disks first, then `.g64` ones, then the cartridge; a file is taken from the first one that can
read it whole.

## C64 EasyFlash cartridge


A CRT image with a 64-byte header, hardware type 32 (EasyFlash), and 59 CHIP packets of 8,192 bytes over 30 banks:
bank 0 has only the `$A000` chip, banks 1 and up have a chip at `$8000` and one at `$A000`.
`web/src/data/easyflash.ts` reads the chips; the files inside are read as described below.

### The cartridge's file directory

Inside the flash is a directory of 158 files, found by `web/src/data/easyflashFiles.ts`. It starts at `$8362` in the
first game bank (physical bank 1), 24 bytes an entry, ended by a zero byte. The two 8 KB windows of each bank (`$8000` and
`$A000`) are joined into one 16 KB area. An entry is a 16-byte name (NUL padded), then four little-endian 16-bit numbers:
the bank (counted from bank 1), the address in the `$8000` window, the load address and the length. Each file follows the
one before it. The list runs from `BOOT` to `$`.

- **It holds the disk files and more.** Every one of the 68 disk files has a namesake on the cartridge, some of them
  twice. Files the disks do not hold: `BOOT`, `BOOT2`, `CROWN.INIT`, `MON.INIT`, `ITEMDATA`, `TOWN.SET`, `CHAR.SET`,
  `TOWN.SHAPE`, `CHAR.SHAPE`, `ALT.SHAPE`, `BATTLE.SHAPE`, `INN.SHAPE`, `FASTLOAD.O`, `DRAW.CROWN.O`, `DISKH.O`,
  `PREGAME.O`, `W.PRO.O` and a second `DUNGEON` (`DUNGEON` followed by a space). So the cartridge alone is enough for the
  C64's maps, text, monsters, items, terrain and town tiles.
- **Disk and cartridge agree on 39 of the 68 disk files**, byte for byte once the disk file's load address is set aside:
  among them the maps, the encounter tables, the messages and the endings. The other 29 are mostly programs and
  overlays (`INN`, `CAMP`, `W`, `MONSTER`, `DUNGEON` and `DUNGEONA` to `DUNGEONL`), which are longer on the disk (a disk's
  `INN` is 23,300 bytes, the cartridge's 23,271): they look padded to whole sectors or built differently. The files of the
  same length that still differ are `PARTY`, `DUNMAP A` to `C` and `DUNDATAA` to `C`.
- `web/src/data/c64.ts` joins the two and gives a file from either, with its load address in front (a cartridge file
  carries it in the directory, a disk file in its first two bytes); a disk file is preferred when both have it.

## Post-battle code (DOS, work in progress)

The routine at `0x15CE6` is the camp menu, not the reward step. It reads a key, dispatches through a table at `cs:0x109`, and returns to its caller when the party leaves. The reward step runs before it through the near call at `0x5F38` (physical `0x15F38`), unless `DS:0x7312` is non-zero, in which case `0x5ECC` runs instead and clears that byte.

What `0x15F38` does, as far as it has been read:

- The battle leaves one 50-byte state per party member at `DS:0x7C59 + 50*k`. For every member whose in-use byte (record byte 31 of the 162-byte party record at `0x6DF7`) is 1, the state is copied back into the party record: state byte `+8` to record byte 25 (life), `+5` to 29 (serious wounds), `+4` to 30 (light wounds), `+7` to 46 and `+6` to 47.
- A member whose state byte `+2` has its top bit clear counts as present; one whose byte `0` has its top bit clear counts as standing. The two counts decide the paths below. A member whose state byte `0` is `0xFF` is marked as gone (in-use byte 3). The camp code also marks a member with life 0 as dead the same way (in-use byte 3).
- If no member is left standing, `0x6CFA` runs (the party-lost path, see "What happens to a lost party" below). If nobody is still active, the fight is treated as lost for rewards.
- Otherwise `DS:0x6DF3` (flag byte, top bit = pursuit) is checked. Each fighter that is up and not out is kept; one that is down loses its in-use byte, and `DS:0x6DE0` (the party counter) is decremented.
- Coins: two calls to `0x03A8:0x0127` with arguments 16 and 14, each halved, are summed and capped at 255 after adding 50. The result is passed to `0x6DCA` when any member is active.
- Item loot: for each of 10 inventory slots of the member (8 bytes each, from record byte `0x52`), a random roll `< 200` and, for slot values `>= 0x33`, a second roll `< 50`, calls `0x0FB6:0x0D2B`.

The callees are `0x6CBD` (for one member: clears the wound bytes 29, 30, 46 and 47 of the party record and the byte at `DS:0x7C83 + 50*k`, and copies record byte 24, the full life, to byte 25, the life), `0x6DCA` (the loot, below) and `0x6F17` (the experience step, below).

### Rewards (DOS, read from the disassembly; the step runs as lifted scripts, the item generator does not)

`0x16DCA` and `0x17B0F` hand out coins and items only. The experience step is `0x16F17`, called last by `0x15F38`: it adds up record byte `+0x1A` of the monsters (the ones counted as taken above), divides the sum by the party size (`DS:0x6DE0`, a zero stops the program), and for every member whose in-use byte is neither 0 nor 2 divides it again by the member's party record byte 27 divided by four plus one; a non-zero result sets record byte 28 to `0x80` when it was 0 and to `0x0A` otherwise, and adds the result, at most 8, to record byte 26 up to 255; a zero result adds 1 to record byte 26 up to 255. The engine runs these as lifted scripts (`web/src/game/dungeon/fightRewards.ts`), checked against the program.

- `0x16DCA(chance)` walks the monster states `DS:0x7C59 + 50*k` for k = 8..31. A monster counts when its state byte `+2` has the top bit set, or when it is above 0 and its byte `+3` is 0 (down or fled-and-gone). It is marked taken (`+2 = 0xFF`), then the monster record (56 bytes at `[0x7C56] + 56*id`) supplies the loot: record bytes `+0x34..+0x36` are three item numbers, each added to the loot list with a one-in-three roll (the item roll `random(255) < 3`); an extra roll `random(255) >= 210` adds a random item `random(11)`; and a roll against record byte `+0x26` (`random(255) < chance` and a second roll below `+0x26`) adds one more. Coins are then paid by `0x7B0F(record byte +0x25, chance)`.
- `0x7B0F(amount, chance)` pays four coin kinds, from the smallest to the largest (multiplier 1, 10, 100, 1000). Per kind it stops when `random(255) >= chance`; the roll is shifted right by `amount / 100`; the kind is paid only if the roll is below the cap from the word table at `DS:0x5460` (250, 120, 50, 10). A random member (`random(7)` in use) is named and told "finds some money."; the payment is `random(amount) * multiplier`.
- The loot list is at `DS:0x832C`, eight bytes per entry, count at `DS:0x8B2C`. `0x73DD(item)` appends an item entry; `0x7435` appends a random item chosen by the tables at `DS:0x5316` and `DS:0x5352`.

These readings are provisional. The exact test around state byte `+3` and the table-driven item choice still need checking against a running routine before they are ported.

The engine (`web/src/game/rewards.ts`) pays the coins as read above and hands over the items a monster carries (stat bytes 31 to 33). The monster record is 21 name bytes followed by 35 stat bytes, so the record offsets `+0x25`, `+0x26` and `+0x34` to `+0x36` used by the program are stat bytes 16, 17 and 31 to 33. The random-item generator at `0x7435` (a large table-driven routine that rolls item class, material, quality and magic from tables at `DS:0x5316` to `DS:0x53D0`) and the extra rolls that call it are not ported yet; the random function `0x0FB6:0x0141(n)` returns 0 to n including n (a draw of `random(7)` picks one of eight party slots).

### Camp menu (DOS, read from the disassembly)

The camp menu (`0x15CE6`) reads a key and dispatches through a table at `cs:0x109` of nine letters, each in both cases: `x` leave, `m`, `t`, `s`, `v` (the loot list, with "No items left." and "You are unable to take this item."), `u` (cure poison), `h` (first aid), `p` (pray) and `c`. The routines are `0x16297` (first aid), `0x164CB` (pray), `0x166E9` (cure poison) and `0x16B1C` (loot).

- **First aid** (`0x16297`): the healer's skill 15 (with the bonuses of equipped items) divided by 4 is the power; 0 gives "You have no skill at firstaid". A bandage item (category 21) is needed. The amount healed is a draw from 0 to the power; the serious wounds (record bytes 29 and 46) go to 0 and whatever the amount did not cure is added to the light wounds (bytes 30 and 47, at most 255). A draw of 230 or more from 0 to 255 uses up the bandage.
- **Prayer** (`0x164CB`): the praying member needs record byte 34 non-zero, power (byte 43) at least the cost, and must not be dead. The prayer table at `DS:0x0EB6` has 26-byte entries (a 22-byte name, a level word and a cost word); the camp offers six of its seven prayers (not "Bless"): costs 4, 8, 15, 20, 30 and 45. The effect handler (`0x1664C`) falls through a chain: Raise Dead sets the in-use byte to 1, Restore Life Forces and Raise Dead set life (byte 25) to its maximum (byte 24), and from the third prayer on the light wounds and byte 47 are cleared; every prayer except the third also clears byte 29 from the second on, and every prayer clears byte 46. The level word (10, 20, 25, 30, 40, 50, 60) is not used on this path.
- **Poison** (`0x166E9` cure, `0x1699F` effect when the party leaves camp): poison lives in the battle entries (50 bytes at `DS:0x7C58`), not in the character record: byte `0x2B` is the remaining duration, `0x2A` the life taken, `0x29` the amount added to the light wounds and `0x28` the skill that last failed to cure it. A cure draws 0 to 99 against skill 20 (Treat Poison) if that is greater than the stored `0x28` value, and otherwise always fails and stores the new skill. The engine does not model poison yet (nothing in it causes poison), so the cure is not ported.
- **Leader screen** (`0x10355`): its first window clear (`0x6164`) reads its video mode argument from `[bp+8]`, but the caller pushes none, so the word is the leader function's own local at `bp+0`, 6 bytes below its entry, which holds whatever the code that ran at that depth before left: `0x04C8` (the return address the frame helper of `0x1C30` pushes) after a quick fight, `0x0000` (a local of `0x1699F`) after a board fight. The window clear ORs `0x80` into it and the video mode setter keeps the low 7 bits in `DS:0x20D8`, so the mode word ends as `0x48` or `0x00`. A DOS open of a missing file (`0x12D0` and the error mapper at `0x165D`) stores error 2 in `DS:0x59`, the mapped code in `DS:0x6BE2` and returns -1; the level reload shows this when `DS:0x7311` is 0 and the level letter is below `a`.

The engine models poison as follows (`web/src/game/fight.ts`, `camp.ts`, `session.ts`). A monster whose ability bytes (stats 6 to 9) hold 6, 7 or 8 poisons the target on a wounding hit: the duration becomes 10 rounds and the per-round light wounds (4, 8 or 16) and life loss (2, 4 or 8, tables at `DS:0x2C4F` and `DS:0x2C52`) become the larger of the old and the new value (the setter is at `0xBF93`, called from the hit-message routine; that it only fires on a wounding hit is an assumption). Each round a poisoned fighter loses life and gains light wounds, and the poison ends after its last round. The session keeps one poison entry per member, so it survives between fights and in a save (older saves load with none). Leaving camp (`0x1699F`) applies all the remaining rounds at once, kills a member whose life runs out and lists members who are dead, have light-injury bleeding (byte 47) or a bleeding value of 3 or more (byte 46); a member without those has byte 46 cleared. A second poison source, a chance-based effect at `0xCC1B` that sets 30, 15 and 2 rounds, is not ported.

### Town event routines (DOS)

The event dispatcher at `0xF784` jumps through a table of 31 handlers (`cs:0x87E`, code base `0xEF10`). Each handler calls its routine in the segment at `0x10AB0`: events 1, 12, 15 and 17 the tavern (`0x10ABD`), 2 `0x10BF1`, 3 the temple (`0x10F0F`), 4 `0x10F79`, 5 the Armory (`0x113BA`), 6 `0x1163B`, 7 to 11 the general shop (`0x11751`, called with goods 2, 7, 8, 9 and 11 in that order), 13 `0x11865`, 14 `0x119C4`, 18 `0x11ABB`, 19 `0x11DFC`, 20 `0x11F43`, 22 `0x11FFE`, 23 `0x12114`, 24 `0x122F4`, 27 `0x12359`, 28 and 29 `0x127D1`, 30 `0x1290F`.

The Armory lists items 26 to 57 (loop from `0x1A` to `0x39`), each with the item's value as its price. Pressing `b` asks who buys; the buying routine (`0x11479`) pays the price with the payment routine, adds the item with the hands value of the goods record, and if the member has no room it hands the coins back and says so. That is the engine's `buy` rule. When `DS:0x6DF0` is non-zero the Armory calls `0xEF1:0x063C` instead and returns; what that case means has not been read.

The Moneychanger (`0x1163B`) charges 10 copper with the payment routine and then, for the kinds 1 to 3 in turn, adds a tenth (rounded down) of the next lower kind to the kind and keeps the remainder in the lower one; the lower kind used is the one already changed, so the change cascades. The sums are 8-bit.

The general shop (`0x11751`) and the Armory use the same buying routine (`0x11479`): the price is the item's value, the hands value is that of the goods record, and a member without room gets the coins back.

The market square (event 4, `0x10F79`) is a caravan merchant who buys items. The party's best Haggling skill (skill 19, from members whose in-use byte is 1, with the bonus of equipped items; helper `0x3BA7`) sets a factor, at least 32. An item's worth (`0x1122A`) is the value of its type, plus the value of the part named by its second byte (a plain item number up to `0x7F`, or an item number from 12 to 17 when the top bit is set), plus, for items whose second byte is at most `0x7F` or exactly `0xFF`, the price of the spell in its third byte (a word at offset 21 of the 24-byte records of the spell table that starts with "COUNTER MAGIC", 24 records) and 40 times its sixth byte when the fifth byte is not `0xFF`. The merchant pays the worth times the factor divided by 256, shifted right by `DS:0x730D` (a penalty, non-zero after robbing a guild merchant; where it is set has not been read). The keys are `S` (sell), `E` (evaluate) and `X` (exit); selling empties the slot and adds the coins. The engine does all of this except the penalty, which is always 0.

The Alchemist (event 2, `0x10BF1`) rents his equipment to a member whose Alchemy skill byte (offset 72) is above 0 and who has a free item slot ("You are carrying too many items"). The potions a to i are spells 2, 5, 10, 12, 13, 16, 17, 19 and 20 of the spell table, for 50, 50, 150, 300, 300, 500, 500, 600 and 350 copper (words at `DS:0x3A37`), with difficulties 0, 0, 15, 20, 25, 50, 50, 75 and 45 (bytes at `DS:0x3A4B`). The price is paid first ("Not enough money for the ingredients"). The potion succeeds when the member's Alchemy skill (skill 23, with item bonuses) is above the difficulty plus a draw from 0 to 100. On success the free slot becomes item 4 (the vial) with the spell in byte 2, byte 3 set to `0x80`, hands 1 and flags 0; on failure the money is gone and the slot stays empty. The routine stops for good with the key `X`, and `V` views the character.

The trainer (event 18, `0x11ABB`) lists the skills of a member that are numbered below 28, are not 9 (Awareness), 22 (Turn Undead) or 24 (Luck), and have a value from 1 to 99. The price of one more point is the skill's cost byte times its current value; the cost byte is the byte at offset 17 of the skill's 18-byte record in the skill table (1 to 6; the numbers that the table notes put in front of the following name). The price is paid with the payment routine ("Not enough money to buy it"); when the skill reaches 100 the list is rebuilt. The engine reads the table with `dosSkillTable` in `web/src/data/items.ts`.

The four coin kinds (record offsets 37 to 40) are named in the program Copper, Silver, Electrum and Gold.

The Wizard's Shop (event 27, `0x12359`) improves one magical item "in one day for 50 gold pieces". The 50 gold are the fourth coin kind (offset 40) collected from the members whose in-use byte is 1, in member order, each giving as much as they have until 50 is reached (helper `0x125F8`); with less than 50 in the party the shop says it cannot help. The items on offer are those whose second byte (the modifier) is from `0x3E` to `0x50` and not the last step of its group of five (the modifier modulo 5 is not 1): improving adds 1 to that byte, takes the gold from the members as collected and lets a day pass (`0x03A8:0x018F` with 68 and 1; the engine adds the day). With no item to offer the shop says "We cannot change any of your weapons."

The magic gates (events 28 and 29, `0x127D1`) are called with the word "Breakfast" (event 28, at `DS:0x3667`) or "Robin" (event 29, at `DS:0x3671`). The routine tells the party "Before you lies a massive magic gate.", offers Go on or Leave, asks "As you turn your key you say ?" and reads a word; a matching word gives "The Gate opens" and moves the party on (`0x0EF1:0x024B`), a wrong one "The Gate remains closed" and asks again. If the party holds no suitable item (the check at `0x0FB6:0x0441` with 0 and 14) it says "None of your items can open the lock." and the party steps back one square. The check at `0x0FB6:0x0441` walks the eight members: for each member whose in-use byte is 1 it looks through the ten item slots for one whose byte 0 is 0 and byte 1 is 14 (the arguments are 0 and 14). The call after a correct word only redraws the screen (`0x03A8:0x1E9E` and `0x0EF1:0x024B` are screen routines); it does not move the party. The engine reproduces the key check, the word check and the step back in `web/src/game/gate.ts` and the viewer's Magic gate button.

Story bytes: header bytes 316 to 333 are kept at `DS:0x7307` onwards (byte `i` of the 18 at `DS:0x7307 + i`) and the engine keeps them as the session's story bytes. Byte 4 (`DS:0x730B`) is set once the Town Mayor (event 14, `0x119C4`) has paid; the Mayor pays 2000 copper (two Gold) to each member whose in-use byte is 1 when counter 14 (`DS:0x7BFB`) is below `0xBF` and counter 15 (`DS:0x7BFC`) is at least `0xF5` (these are the encounter counters, counters 60 to 164 of the header). Byte 6 (`DS:0x730D`) is the guild penalty of the market square: the brigands event (19, `0x11DFC`) raises it by one each time and the merchant's price is shifted right by it. The engine reads it for the market but does not play the brigands event yet.


### Explore mode and the session

Explore mode now keeps a session next to the interpreter. Before each dungeon routine the viewer writes the session's party records, story bytes (`DS:0x7307`, index 7 skipped) and encounter counters (`DS:0x7BED`) into the interpreter's memory. Afterwards it copies them back. Quest flags set by dungeon routines, such as the Lord of the Manor flag in story byte 8, therefore reach the town events, and poison and rewards persist across fights.

### Event 19: merchants with guards

Routine `0x11DFC`. The choices are Attack, Talk and Leave (keys a/A, t/T, l/L). Talk prints the guild merchant's warning about brigands. Attack rolls `random(7)` against story byte 6. When the roll is below it, the merchants turn out to be brigands: story byte 5 is set to `0xFF` and the fight group is `0x30`. Otherwise story byte 6 is raised by one, story byte 5 is set to 1 only when byte 6 was 0 (else 0), and the fight group is `0x2D`. Byte 6 is the same byte the market uses as its price penalty. Event 20 is a crowd flavour text (`web/src/game/crowd.ts`): it prints "There are many people in the square." (`DS:0x4654`), then a roll of `random(255)` below 64 picks one of three two-line rumours (pairs of string pointers at `DS:0x4648`, stride 4: the shopkeeper who is too busy, the whisper about the Thieves Guild, the overheard orcs in the east woods), otherwise the fixed pair "The Party spends some time watching and" / "listening to the crowds." (`DS:0x4679`, `DS:0x46A1`).

### Event 22: thugs and the girl

Routine `0x11FFE`, only while story byte 8 is 0. Help (h/H) sets story byte 8 to 1, prints the thugs and the girl's call for help, and starts fight group `0x2F`. Ignore (i/I) sets story byte 8 to `0x80`. Byte 8 is the flag the Lord of the Manor (event 23) reads, so only a helped girl leads to the magic sword.

### Event 30: the temple's magical front door

Routine `0x1290F`. It offers Attempt to enter or Leave and asks "Guard word ?" against the string `shalpa` (`DS:0x4BA6`). A match leads to "You are in the Temple." with the choice Rest for an hour or Leave. A rest advances the clock by one hour and, for each member whose in-use byte is 1, adds record byte 21 to byte 32 when the sum stays below byte 78, and raises power (byte 43) to half of byte 77 when it is lower. The engine reproduces the word check, the rest and the hour on the clock. The words of the magic gates (events 28 and 29) are held in the same module; their item check at `0x0FB6:0x0441` is not ported.

### Event 24: bones and the random item generator

Routine `0x122F4`, only while story byte 12 is 0. It sets that byte to 1, prints the bones text, stores 20 (`0x14`) in story byte 11 and enters the post-battle routine at `0x15CE6`, which hands out the loot list. The random item generator lives at image offset `0x17435` (far address `0x15CE:0x1755`; the jump tables are relative to code base `0x15CE0`). It takes no arguments, picks an item class from the tables at `DS:0x5316` and `DS:0x5352`, fills an eight-byte item entry (type, modifier `0xFE` by default, spell, charge, bonus skill and amount, hands, flags) and appends it through `0x73DD` to the loot list at `DS:0x832C` with its count at `DS:0x8B2C`. Rather than rewriting its tables, the engine runs the original routine in the interpreter (`web/src/game/lootRoll.ts`) with its own dice and gives the 20 entries to the first members in use that have a free slot (`web/src/game/bones.ts`).

**The camp loop in detail** (`0x15CE:0x0006`, read from the disassembly and checked against the loop with the camp hook out). Entry: for each of the 30 slots at `DS:0x117` with stride 18 whose first byte is 0 it prints a string (not seen in a dungeon), sets `DS:0x6DF2` to 3, clears the loot count `DS:0x8B2C` and fills the 256 loot entries at `DS:0x832C` with `0xFF`; when `DS:0x7312` is non-zero it runs `0x5ECC` (leftover loot), otherwise when `DS:0x6DF1` is not `0xFF` the reward step `0x5F38` (the `M` key sets `DS:0x6DF1` to `0xFF` first, so neither runs); every character with life 0 and in-use 1 gets in-use 3. The menu draw `0x61DB` clears the window, prints the party list `0x03A8:0x0469(8, 1)` (in-use 1, or 3 while `DS:0x6DF2` is 3; the status is the camp status function `0x0FB6:0x0C83` while `DS:0x6DF2` is 3: in-use 3 "Dead", battle entry byte `+0x2B` (`DS:0x7C83 + 50k`) above 0 "Poisoned", otherwise "O.K."), then the date and time `0x03A8:0x1C25` (day and month as numbers, "/" and a word chosen by the hour through a jump table at `cs:0x1C68`: hour 0 the first string, 1 to 7 the second, 8 the third, 9 to 14 the fourth, 15 the fifth, 16 to 23 the sixth, 24 and above an error string) and the seven menu lines (an eighth, the minstrel, only when the dungeon selector is 0) plus the exit line. The key table at `cs:0x109` has `x` (leave), `m` (the money screen `0x0FB6:0x0860(1)`), `t` (does nothing when the selector is not 0), `s` (the status sheet `0x6475` and a key wait), `v` (the loot loop `0x6B1C`), `u`, `h`, `p` and `c` (the character check loop `0x03A8:0x0002(1)` until it returns a negative value), each in both cases. A redraw flag starts at 1, is set to 1 by every known key but `t`, and to 0 by an unknown key (no redraw then). `x` asks the question `0x6835`; `n` returns to the loop, `y` calls the leave check `0x699F` and, when it returns a non-zero mask, prints the warning lines and asks again (a second `n` returns to the loop; a second `y` sets in-use 0 and decrements the party count `DS:0x6DE0` for each character in the mask). The leave check clears the window, then for every character with in-use 1 or more applies the poison rounds from the battle entry (byte `+0x2B` is the remaining count, `+0x2A` the life taken, `+0x29` the light wounds added), and lists and masks a character that is dead (in-use 3), has byte 47 non-zero or byte 46 of 3 or more; any other has byte 46 cleared. On the way out `DS:0x6DF2` becomes 2 in a dungeon (4 outside) and `DS:0x7312` is cleared. The poison rounds of the leave check (`0x1699F`), per character with in-use 1 or more and remaining rounds `r` at `DS:0x7C83 + 50k` not 0: the byte is cleared, `r` times the byte at `DS:0x7C82 + 50k` (16-bit product) is taken off the life byte (life 0 or less sets it to 0 and in-use 3), `r` times the byte at `DS:0x7C81 + 50k` (16-bit product) is added to record byte `0x1E`, which becomes `0xFF` when the sum would pass 255 (the test is a 16-bit compare of the byte against `0xFF` minus the product), and bit 8 of the returned mask is set; the listing test follows on the new bytes. The hour jump table of the date and time routine sends hours 24 and above to the string "Error in clock_d" (`DS:0x182A`). The keys `h` (`0x6297`), `p` (`0x64CB`) and `u` (`0x66E9`) clear the window, print the party list (`0x03A8:0x0469`, camp statuses, no letters) and call the chooser `0x03A8:0x0384(8, prompt, 1)`, which returns -1 for `x` or `X` (the camp is redrawn) and ignores other keys; the prompts are at `DS:0x501F`, `0x50A5` and `0x50E0`.

### Camp keys without rules

Four of the camp keys only show screens and change nothing in the party. `s` (`0x16475`) draws the status sheet of each member whose in-use byte is neither 0 nor 2, two lines apart. `m` calls `0x0FB6:0x0860` with 1 (a map screen). `c` loops on `0x03A8:0x0002` with 1 until it returns a negative value (a character check). `t` calls `0x0177:0x031A` and only works when the dungeon selector `DS:0x7311` is 0, that is outside the dungeons. The engine leaves all four to the viewer's party panel.

### The second poison source is the Poison spell

The battle spell dispatcher (`0xC541`, a 24-way switch through the table at `cs:0x199`, code base `0xC3D0`) takes the spell index in its second argument; the spell table lists 24 spells, from COUNTER MAGIC (0) to LIFE STEAL (23). Case 20 (POISON) calls `0xCBE7`, and that is the poison setter at `0xCC1B` found earlier. The routine takes the caster's target (battle entry byte `0x1D`), checks that it is a valid fighter, draws `random(20)` and lets the target resist when its entry byte `0x14` is greater than the draw. Otherwise the target's entry gets light wounds per round `0x1E` (30), life loss per round `0x0F` (15) and a duration of 2 rounds (bytes `0x29`, `0x2A` and `0x2B`). The engine does not cast spells in battle yet, so this source is not played.

### Spell effects (DOS)

Damage spells call `0xC035` with the strength, the damage kind and the caster's entry; the target is the caster's entry byte `0x1D`. The strength is used as it is (no `random(n - 1) + 1` step), the hit location is drawn as for a blow of that kind, and the protection is the one of the kind. MAGIC BOLT (4) is kind 2 and WOUND (8) kind 3, both with a strength of `random(7) + 1` and the normal wound rules. LIGHTNING BOLT (16) is kind 4 with strength 40: the strength divided by the protection plus 1 becomes an injury (serious when `random(31)` is below it). LIFE BLAST (17) is kind 5 with strength 60: the divided strength is taken directly from the life byte. LIFE STEAL (23, `0xC813`) is kind 5 with strength 30 and adds the life it took to the caster's life (at most 255), then removes that amount from the caster's entry bytes 5, 6, 7 and 8 in that order. If the target's life reaches 0 the target is dead (entry byte 3 set to `0xFF`), otherwise the out-of-action check decides whether it is down (`0x80`). ARMOR (18, `0xCB16`) adds 6 (at most 255) to the five protection bytes `0x16` to `0x1A` of every fighter on the caster's side, and only once per side (flag at `DS:0x7BA4`, `0x7BA5`). POISON (20) is described above. The other spells set flags for their side or the target that the rest of the battle code reads: NIGHT VISION (5) sets party record byte `0x30`, REGENERATE (19) entry byte `0x25`, MISSILE PROTECTION (11) the flag at `DS:0x7BA8` or `0x7BA9`, PARALYZE (13) gives each enemy a one in four chance to get entry byte `0x26` set to 1 and bytes `0x04`, `0x1B` and `0x1E` cleared. UNLOCK (7) and the unnamed spell 3 do nothing in battle. The engine plays the damage spells, Poison and Armor in `web/src/game/spells.ts`; 

Casting from an item (routine `0xAF67`, reached from the battle command menu) reads the item slot's spell byte (2) and charge byte (3). A charge byte of `0x80` means a single-use item: after the cast the routine at `0x1088B` fills the whole slot with `0xFF`. A charge from 1 to `0x7F` is counted down and the spell byte becomes `0xFF` when it reaches 0; a charge of 0 never runs out. When the spell table says it needs a target, the target's number goes into the caster's entry byte `0x1D` and the spell number into byte `0x1C`; the cast routine at `0xC4E3` prints "casts" and the spell name and runs the effect from the dispatcher. The engine's battle round takes a command for each party member (attack a chosen monster, wait, or cast the spell of a carried item), the viewer asks for them before each round (`web/src/game/battleRun.ts`, `fightGroup.ts`, `spells.ts`), and the Poison spell is played with a resistance of 0, because the entry byte `0x14` it reads has not been tied to the monster stats. How monsters choose to cast has not been read, so they only attack.

### Casting by power (DOS)

The spell table (`DS:0x0C46`, 24 records of 24 bytes) holds the name in the first 19 bytes, then the power cost (byte 19, 255 when the spell cannot be cast), the difficulty (byte 20, 255 when the spell cannot be cast), the price word (bytes 21 and 22) and a target flag (byte 23, 1 for the spells that need a target). The Magic command (`0xAAD7`, list builder at `0xAC5A`) offers every spell whose cost is not above the member's power (record byte 32) and whose difficulty is not 255; there is no list of known spells. The cast routine (`0xC3D0`) needs the power to be at least the cost, takes the cost off first, and then compares the member's casting ability (battle entry byte `0x0F`) with the difficulty: the spell works when `random(99)` is below ability minus difficulty (never when that is negative). The casting ability is the magic skill (record byte 49 + 27 = 76) reduced by the wounds when `random(99)` is not below the entry's life (by light plus serious injuries, or to 0 when they are not smaller than the skill) and then by the fatigue (record byte 33, to 0 when it is not smaller). The COUNTER MAGIC spell halves that entry byte for the other side. The routine that fills the entry byte (`0x1598B`) is run when the fight starts. No write of the spell number into a monster's entry (byte `0x1C`) was found, so monsters do not cast. The engine offers the castable spells as Magic commands (`web/src/game/magic.ts`); a fizzled spell is shown in the log and still costs power.

### Rule tables in the Atari ST and C64 versions

The weapon and armour numbers are not missing from the ST and C64 versions: they sit in the padding of the item records. In the 25-byte records of `ITEMDATA.DAT` (ST) and `ITEMDATA` (C64) the 20-byte name field holds the name and then, from byte 12, the five protection values, the damage (byte 17) and the damage kind (byte 18). The DOS records hold the same numbers one byte further on (21-byte name field). All three versions agree on all 90 items. `web/src/data/items.ts` reads them for every version (`itemEffects`).

The spell numbers differ between the versions in four places, and all other spells agree. Format cost / difficulty:

| Spell | DOS | Atari ST | C64 |
|---|---|---|---|
| 3 (WARDS on ST and C64, no name in DOS) | 0 / 255 | 255 / 0 | 255 / 0 |
| 7 UNLOCK | 1 / 255 | 255 / 30 | 255 / 30 |
| 13 PARALYZE | 3 / 0 | 3 / 40 | 3 / 40 |
| 19 REGENERATE | 255 / 255 | 255 / 100 | 6 / 100 |

Where the tables are: in the C64 program `W` the 24 costs start at offset 82 (after the load address) and the 24 difficulties follow them directly; the 24 target flags are a separate run (offset 12,600). In the ST program `WIZAR.PRG` the tables are built by program code: every value is the immediate of an instruction `move.b #n,(a1)+` (bytes `12 FC 00 nn`), so the values sit four bytes apart. The 24 costs are followed by one other instruction (four bytes) and then the 24 difficulties; the target flags are a separate run. Many more tables are made this way in the ST program, among them the hit location table. Spell names are plain text in `TEXTAND.STR` (ST) and screen codes in the C64 `MONSTER` program; both list the third spell as WARDS. `web/src/data/spells.ts` finds the tables by their first values.

In the viewer the "Battle rules from" selection chooses which version's weapon, armour and spell numbers fights and magic use. It is separate from "Rules from", which covers monsters and items (see the monster tables). A saved game keeps both choices; a save made before they were kept loads with the default monsters and items and the DOS battle rules. The monsters-and-items choice has not been run in a real browser, and the original tactical battle only reads the monster stats from it.

The skill costs and the spell prices were looked for in the same way. In the ST program the 24 low bytes of the spell prices are an exact run (four bytes apart, from file offset 45,529) and equal the DOS prices. The ST skill costs are a run too (from file offset 33,407) and match DOS up to skill 21, but the ST list has one more entry after that (cost 3 at position 22), so the skill numbers after 21 are shifted by one between DOS and ST. Skill numbering therefore differs between versions and has to be settled before any rule that names a skill (haggling, training, casting) can be shared. This has not been done yet.

The ST and C64 skill lists carry a skill that DOS does not have, SENSE SPIRIT, between TREAT DISEASE and TURN UNDEAD. With it taken out, the 30 ST skill costs are exactly the DOS costs in DOS order, so the engine keeps the DOS skill numbering for its party records and reads the ST costs into that order.

The C64 skill costs (31 bytes, with the extra SENSE SPIRIT entry) are found in the programs `INN`, `MONSTER` and `CAMP`, and the 24 low bytes of the spell prices are a run in `INN` that is followed directly by the 24 high bytes. In the ST program every spell price is a 16-bit word that is the operand of an instruction, four bytes apart, with the high byte directly before the low byte. With these, the prices and skill costs of all three versions are read, and they are equal in all three.

### Event 13: the old man in the park

Routine `0x11865` (`web/src/game/oldMan.ts`). The story is picked by the day counter (`DS:0x6DE4`, header byte 4; the clock is minutes `0x6DE2`, hours `0x6DE3`, days `0x6DE4` counting to 200, then `0x6DE5`) masked with 7 and compared with story byte 9 (`DS:0x7310`). When they are equal the routine only prints "Nothing is found." (`DS:0x37DB`); otherwise the picked number is stored in story byte 9 and the old man asks "Stay or Leave". Staying prints four opening lines (pointer words 3 to 6 of the table at `DS:0x4358`), the four lines of the picked story (words 7 + 4 x pick to 10 + 4 x pick, eight stories about "Two Sword" Bealar and his friend Deld) and four closing lines (words 39 to 42). One story names the temple's guard word `shalpa`, another the emerald key and the last the orcs outside. Earlier notes that called story byte 9 temple-related were wrong: it records which tale was last heard.

### Enhanced pictures

The engine can draw the Atari ST tiles and the title picture in an enhanced look (`web/src/data/enhance.ts`). Size and pixel grid stay as they are; each pixel's colour gets a shade level from minus 3 to plus 3. Light comes from the upper left: a pixel next to a clearly darker neighbour on its upper or left side is lightened, on its lower or right side darkened. Tiles are shaded so that they tile without seams: a tile's neighbours wrap around its own border, so a tile next to a copy of itself is shaded as if it continued, and nothing changes with the position in the tile except a pattern that repeats every four pixels. Pixels whose four neighbours all share the pixel's colour get that pattern, one in four lightened and one in four darkened, which gives flat areas a fine texture. Between two different tiles the shading cannot match, because each tile is shaded on its own. The title picture, which does not tile, fades along each vertical run of one colour from five pixels long. Each shade is a new palette entry with raised saturation (highlights warmer, shadows cooler); black stays black. The originals stay selectable.

### The clock

The clock is the bytes `DS:0x6DE2` (minutes, 0 to 59), `0x6DE3` (hours, 0 to 23), `0x6DE4` (days, 0 to 199) and `0x6DE5` (counts each 200 days), which are header bytes 2 to 5 (the setup copies the header to `DS:0x6DE0`; the DOS start file holds 0, 0, 0 and 10, so a new game starts at the epoch 10). The routine `0x03A8:0x018F` adds to one of them, selected by the letter in its first argument: `M` (77) minutes, `H` (72) hours, `D` (68) days, carrying up to the next byte. The tavern lets hours pass one at a time until the hour is 0 or at least 16, the temple rest adds one hour and the Wizard's Shop a day. The engine keeps the clock in `web/src/game/clock.ts` and in saved games (older saves hold only the day).

### The original tactical battle run in the interpreter

The DOS program's own battle code runs in the interpreter (`web/src/game/tacticalBattle.ts`), instead of an engine port. The battle is a chain of far calls: the setup routine `0x12AE:0x0008` (takes the group at `DS:0x8B41`-style pointer and a second pointer to 24 column bytes followed, at offset `0x18`, by 24 row bytes for the monsters of a dungeon fight; returns a pointer to the result byte at `DS:0x82CA`), the dispatcher `0x0177:0x04C0` (result 2 runs the fight at `0x06A0:0x000F`, result 5 the quick combat at `0x13CD:0x0006`) and the camp `0x15CE:0x0006` that follows (treasure, healing, Xit Camp, two "Do you really want to leave" questions). For a dungeon fight the setup reads the group's up to four monster numbers backwards from the end of its 8-byte group (counts four bytes after each), reads each 56-byte `monsrec.dat` record into the buffer at `DS:[0x7C56]`, fills the fighter entries from slot 8 (monster number at byte 0, state 3 at byte 3, column and row from the two position arrays at bytes 1 and 2, a draw of 0 to 3 doubled at byte `0x2E`) and the party's from slot 0 (`0x80` plus the member at byte 0), and ends with the quick combat question; the board answer goes on to `0x12F34` (near calls `0x2F34` and `0x3008`, which load the shape files and draw), and for an outdoor fight on to `0x3125` and `0x346C` as well. For a dungeon fight the program then reads no key before the loop `0x06A0:0x000F`, which `0x1C30` enters at `0x1C65` after the setup returns to `0x1A8AA`; the preparation opens 13 files through the C runtime wrappers (open `0x12D0`, close `0x12E3`, read `0x12F3`, seek `0x1423`, device information `0x1707`; each clears the error word at `DS:0x59` on success, and seek returns the high word of the position in `ax` and the low word in `bx`) and changes only bytes inside the data segment. The engine port is in `web/src/game/dungeon/fightSetup.ts`. Before them the program's own start-up routine `0x0000:0x1A06` allocates the four buffers (`DS:0x7B84` shapes, `0x7B86`, `0x7B8A` terrain table, `0x7B88` map).

What the interpreter must supply: a DOS file layer (INT 21h open, close, read, seek and the device query, with names lowercased and a trailing dot removed, so `map0.` is `map0`), the C library's allocator at `0x21736` (a bump allocator in the data segment from `DS:0xB200` to `0xE800`), and the stack in the data segment (`SS = DS`, top `0xF800`) because the program passes near pointers to locals to its system-call helper. The keyboard is read through `0x066E:0x0044` (hook at image `0x6724`): ordinary keys return their character, extended keys return `0x80` plus the scan code (up `0xC8`, down `0xD0`, left `0xCB`, right `0xCD`), and a read with no key waiting makes the interpreter back up to the call and stop (`Cpu.retryInstruction`) so that the next key press resumes it. The yes or no questions (`0x0FB6:0x04F1`) work the same way.

A dungeon fight is fought on the dungeon map itself: the party members' squares are bytes 79 and 80 of their records (the facing is byte 81), and the monsters' squares are the position arrays the dungeon routine passes. The terrain table (`batterr.dst`, 512 bytes) is written into the buffer at `DS:0x7B8A`. An outdoor fight sets the selector `DS:0x7311` to 0, the map number `DS:0x6DE8`, the column and row `DS:0x6DE6` and `0x6DE7` and the group `DS:0x6DF1`, runs the map loader (`0x0EF1:0x01D9`, which reads `map0` to `map6` and `enc0` to `enc6`) and the setup then picks the monsters itself from `encount.dat` (8 bytes per group, from byte `group * 8`), loads `batterr.dst` and lets the player place the party ("Get character") before the first round. The screen is the CGA picture at `B800:0000`, drawn by the program in video memory (even rows from offset 0, odd rows from `0x2000`, 80 bytes a row, two bits a pixel), which the engine copies to a canvas. The program asks "Use quick combat (y/n)?" first; the answer `y` resolves the battle and shows the party's state.

The board is the map the fight stands on, shown through a window of 20 by 10 squares. The battle commands are the letters of its menu (A attack, C cast spell, D defensive attack, E stand erect, F fall prone, G stand on guard, I inspect, K attack to kill, L load bow or crossbow, M use magic item, O open or close door, P pray, Q quit your turn, R ready item, S begin sneaking, T aim at a target, U turn undead, V view with scan, W what targets, Z dodge and zigzag), `<` and `>` to change facing and the digits to move in a direction. The routine at `0x07B74` suggests that a member leaves a fight by stepping onto a square whose flag byte has `0x40` set, after the question "Do you want to flee (y/n)?" (the member's square becomes `0xFF` and the member is removed), and at once for a square with `0x80` set; this has not been checked against the terrain tables.

#### Battle looks

The battle screen is always the CGA picture the DOS program draws, so the other looks are made by repainting it (`web/src/ui/battleLook.ts`). Each 16 by 16 cell of the board (the first nine rows of the 320 by 200 picture) is compared pixel for pixel with every tile of the DOS `batshp.ds3`, `charshp.ds3` and `altshp.ds3` sets; a cell that matches a tile is redrawn with the same tile number from the chosen look's set and palette. A cell that matches no tile, such as the dithered ground, keeps its pixel pattern but is recoloured: each of the four DOS colours is replaced by the colour the chosen look uses for it in the tiles that did match (the most frequent pairing). Text and the status rows stay in the DOS colours.

The "Battle look" menu lists Atari ST (enhanced), Commodore 64 (enhanced), DOS (enhanced), Atari ST, Commodore 64 and DOS (the original picture). Atari ST (enhanced) is the default; the three originals are always offered.

The placement phase of an outdoor fight is left with `x` ("Xit placement phase") followed by `y` to the question "Do you wish to exit the placement phase"; the fight then begins. The other prompts of the phase are "Get character", the arrows `^>V<` and the digit keys that move the cursor.

### The original dungeon command loop run in the interpreter

The DOS program's own dungeon loop runs in the interpreter (`web/src/game/dungeonLoop.ts`, tested in `web/tests/dungeonLoop.test.ts`), in the same way as the tactical battle. Its entry is the far routine `0x181A:0x000F` (linear `0x181AF`), which the main program calls once from `0x1876` and which takes no arguments. It sets `DS:0x8BBE` and `DS:0x8BC2` to 1 and then repeats while the dungeon selector `DS:0x7311` is not 0: `0x1893:0x008D` and `0x1893:0x0419` (the party list and the screen), the near routine `0x181A:0x00A6` (clears `DS:0x7B8C` and `DS:0x8BBA`, and calls `0x1929:0x0352` for the active character) and the near routine `0x181A:0x00F1`, one turn, which returns at once when the selector is 0 or has bit `0x80` set. When the selector is 0 the routine calls `0x17F6:0x000D`, then `0x21BA:0x000C` once for each of the four dungeon buffers (the extras, the map, the settings and the messages, with the numbers `0x084A`, `0x0384`, `0x0138` and `0x0C08`; what it does with them has not been read) and returns 1 if byte `DS:0x6DF3` is 0 and 0 otherwise; the main program goes on to the camp `0x15CE:0x0006` after a 1. What the other routines of the module do has not been read.

What the interpreter must supply is what the tactical battle needs: the program's start-up routine `0x0000:0x1A06` run first, the DOS file layer and the allocator (the loop loads the dungeon's shape files itself; with the loader hooks of the per-square routines still in place it prints "Disk error !", "Not enough memory" and "Press any key to continue."), and the stack in the data segment (`SS = DS`, top `0xF800`). The active character's records carry the square and facing in bytes 79 to 81 of every party member, as in a dungeon fight, and the selector is the dungeon's letter plus 1. Keys are read through `0x066E:0x0044` and the keyboard interrupt hook, and a read with no key waiting is retried when the next key arrives (`Cpu.retryInstruction`), so the loop yields at every prompt. The picture is the CGA picture at `B800:0000`; about 8,500 of its first 16,384 bytes are not zero once the view is drawn.

The loop asks for input in two places. The party prompt `0x03A8:0x03CB` is the character chooser: it lists the party ("Current party members :", "Id Name Status", then "Active", "Independent" or "Following" for each) and waits for a letter `a` to `h` (upper or lower case), `x` leaves it; it is used for "Who will be active", "Alter who's status" and "Select which character". The command prompt "Type order (<,>, ? for help)" reads its key at `0x181A:0x0331` (linear `0x184D1`). That routine lowercases the key with the table at `DS:0x6BE9` (bit 0), compares it with 13 keys in a table at `0x181A:0x0375` (the key, then the target, four bytes each): `n`, `m`, `c`, Escape, Return, `/`, `?`, `a`, `w`, `<`, `,`, `>` and `.`. Every other key goes to the default at `0x187B0`, which looks the key up among the command letters at `DS:0x6268` (`A C E F M N O S T W ?` and a byte `0x18`), calls `0x1929:0x027D` with the ring index minus 2 for the checks, and, when the key is no order or the check fails, reads another key (`0x181A:0x0721`, which is where the loop waits after an ignored key). The command texts shown by the help are the strings that the word table at `DS:0x5688` points to.

What each key does, seen from the entrance of dungeon A (square 2, 14, facing 2 which is east) with character `a` chosen as the active one:

| Key | Result |
|---|---|
| `<` `,` | The facing in record byte 81 goes down by 2, modulo 8 (2 to 0, 0 to 6), without moving. |
| `>` `.` | The facing goes up by 2, modulo 8 (2 to 4, 4 to 6, 6 to 0). Facing 0 is north, 2 east, 4 south. |
| `8`, `2`, `6` | One square north, south or east, facing that way. `6` onto square 3, 14 shows message 18. |
| `7`, `9`, `1`, `3` | One square diagonally (north-west, north-east, south-west, south-east); from facing 2, `9` ends facing 0 and `3` ends facing 2, and `7` from the entrance of A ends facing 6. |
| `5`, `0` and any move that is refused | Ignored; the loop waits for another key. A move onto an open square was refused in many places; see "All twelve dungeons". |
| `A` | "Alter who's status" with the party list; a chosen character asks "Active, Independent or Following?". |
| `C` | "Select which character (a-h) or eXit" with the party list. A letter shows the character's sheet ("Name :", strength, dexterity, intelligence, life, experience, the coins, "Item name" and "Readied Size" with the items, then "Ready, transfer, and evaluate items, Trade coins, Next page, or eXit"); `x` returns to the prompt. Measured on the sheet (not ported; the engine hands it over): `?` prints the two prompt lines again; `n` (either case) shows page 2 (the name, "Close Combat", "Sword", "Axe", "Spear", "Mace", "Flail", "Bow", "Crossbow", "Shield", "Awareness", "Scan", "Swimming", "Experience", "Press any key to continue."), after which any key returns to the party list; `x` on page 1 returns to the party list and `x` there to the prompt; other keys are ignored. Each item row prints the item name (preceded by the names of its modifier bytes), "Yes" or "No" for readied and "Lrg" (armour), "Med" (weapons, shield, crowbar) or "Sml" (the rest); empty slots (id 255) print nothing. `r` shows "Ready, Transfer, Drop, Evaluate, or eXit" with arrow marks, `e` an item's "Defense Ratings" page ("Bash", "Cut", "Thrust"), `t` the party list without the character. The numbers are drawn through the digit routines (`0x62BF`, `0x6377`) and the glyph drawer (`0x1276`), not the string routine the text log hooks; capturing the glyphs (string hook removed) and emulating the BIOS mode set and scroll on CGA memory gives them. The page-1 draw (`0x400E`) always clears the screen first, and dropping an item scrolls the rows below up. Item byte 20 of the DOS table is the size class (0 Sml, 1 Med, 2 Lrg). Ported as engine code (`sheet.ts`) and compared on every key of 66 screens and 600 random sequences with 0 mismatches; item and spell names come from the Common model, and all 90 items print the same names as the program (ids 86 to 89 have empty names and differ on `r` and `e`, so they are excluded). Key table at `0x3B3B`: `n` page 2, `r` item mode (only with items), `t` coin trade, `x` exit; the coin amount accepts keys `0x30` to `0x39` and `0xB0` to `0xB9` with signed-byte arithmetic. |
| `E` | The search command (`0x19DEB`); on most squares it prints "Nothing is found." and takes 5 minutes from the clock; see "The search command" above. |
| `F`, `O`, `T` | Ignored unless the square in front of the party is the right kind; see "What the fight, open, talk and cast commands do" below. |
| `S` | Ignored for characters without spells; for the character that has them (`h`, Soul Wind) it clears the window and shows "Foxfire, Night Vision or eXit". `x` returns to the prompt; `f` (Foxfire) and `n` (Night Vision) return to the prompt with the active character's name line and show no message, but each takes 1 from the caster's record byte 32 (5 to 4 for Soul Wind), and a dark dungeon's "Visibility: poor" on the view then reads "Visibility: good" (dungeons C and D tried). Foxfire sets `DS:0x8BCA` to 1; Night Vision sets the caster's record byte 48 to 1 (`DS:0x7295` for the eighth character). Capital `F` and `N` do the same. What the two effects do beyond the visibility text, and how long they last were not examined. Byte 32 is the spell points: Soul Wind has 5 at the start and each Foxfire, Night Vision or unlock at a door takes 1. The engine's version (`web/src/game/dungeon/movement.ts`, dialog step `spell`, checked key by key against the program) adds: every other key than `f`, `n` and `x` (either case) is ignored while the screen shows; a cast takes 1 from byte 32 and draws once, `random(99)`, and the spell works when the draw is not above the caster's Cast Spell skill (byte 76, `0x4C`; a draw of 0 works even with a skill of 0, a skill of 200 always works); when it works Foxfire sets `DS:0x8BCA` and Night Vision the caster's byte 48, when it fails "The spell fails." is printed before the caster's name line and the visibility reads "poor" again if nothing else lights the dungeon. Both outcomes cost the point and the draw. After the cast the prompt comes back; `S` is ignored from then on when the points are 0. A cast with a Cast Spell skill other than 0 also writes 10 to `DS:0x8B36` (the byte in front of the eight passability bytes; the unlock spell, the pick and the force question at a door do the same when the skill asked for, byte `0x4C`, `0x43` or `0x15`, is not 0). That byte matters only to followers: see "The follower step in detail". |
| `M` | Fills the follower buffer with 8, sets `DS:0x6DF1` to `0xFF`, calls the camp hook (`0x15CE:0x0006`) and then the chooser `0x1893:0x000C` (every Active status becomes Following, the party list, "Who will be active (a - h)?"; `x` returns `0xFF` and asks again). The engine's version is `web/src/game/dungeon/camp.ts` (see `docs/developer-notes.md`, "Camp"). With that hook taken out of `cpu.hooks` (`HOOK_ADDRESSES.afterBattle`) the program's own camp menu runs: the party list, then "Pray for healing", "Heal a character", "Check a character", "View captured items", "Unpoison a character", "Show party health", "Move money around" and "eXit Camp"; `x` asks "Do you really want to leave ? (y/n)" and a yes returns to "Who will be active" in the same dungeon, so this is leaving the camp, not the dungeon. |
| `N` | The next character becomes the active one (byte `DS:0x6DEB` goes from 0 to 1) and the status lines are printed again. The previous leader takes over the new leader's status byte (`+0x2C`, normally 2) and the new leader gets 0; the 900-byte buffer at `DS:[0x8BC8]` is reset to 8. |
| `W` | Returns to the prompt with the view redrawn (the party waits for the active character). The Following characters take their step towards the leader (`0x19D9C`, below) without the leader moving and without resetting the buffer; every one of them whose way is closed draws `random(1)`. |
| `?`, `/` | Clears the window and shows the first help page ("`<`,`>` change facing", "`#` move in direction", "`A` alter active status of characters", then "Press Esc for the main menu, a command letter to order or `<` or `>` for more help"). Escape goes back to the prompt. |
| Escape | Ends a help page with the order prompt (`0x181A:0x05CC` returns when the help-page variable is not negative) and is ignored at the plain prompt. |
| Return, `b`, `d`, `x` and the other letters | Ignored at the prompt (Return pages the help). |

Keys `0x20` to `0x7E` were each tried once at the prompt of dungeon A; none ended the loop and none reached an interrupt or a DOS service that the interpreter lacks. The `interrupt` event is no longer recorded for a keyboard read that finds no key (the read is retried instead).

**How a move is decided** (checked key by key against the loop for all squares, see `docs/developer-notes.md`, "Replacing the Interpreter"). The key goes through `0x0FB6:0x0DDB`: the digits `1` to `9` index the table at `DS:0x37C7` (`5, 4, 3, 6, 10, 2, 7, 0, 1`) and the extended keys `0xC7` to `0xD1` the table at `DS:0x37D0` (`7, 0, 1, 10, 6, 10, 2, 10, 5, 4, 3`); 10 is no direction. The directions run clockwise from north (0 north, 1 north-east, 2 east and so on) and the step tables are at `DS:0x59C2` (x: 0, 1, 1, 1, 0, -1, -1, -1) and `DS:0x59E2` (y: -1, -1, 0, 1, 1, 1, 0, -1). `0x19CF2` (`0x1973:0x05C2`) fills the eight passability bytes at `DS:0x8B38`: a direction is closed when the step leaves the grid (limits at `DS:0x2222` and `DS:0x2224`, 29), when the object scan `0x083F` finds a party object on the target (a party member, category 0 of the table counted at `DS:0x226E`) or when the tile class at `DS:0x5982` (indexed by the tile byte `& 0x3F`) is 128. The class is 128 for tiles 1, 3, 5, 6, 7, 10, 11, 21, 54, 55, 59, 60, 61 and 62, 1 for 8, 9, 12 to 20, 22 to 24, 47 and 48, and 0 for the rest, so tile 18 can be entered and a diagonal step may cut a corner. A move writes the new square into record bytes 79 and 80 and `direction & 6` into byte 81 (`9` ends facing north, `3` facing east); it leaves the clock alone. Tile 24 then runs the water rule in the move routine (`0x19A36`): draws `random(99)` while the draw is above record byte `0x3C`, counts them, subtracts the count from record byte `0x19` (to at least 1) and prints the character's name and " swallows some water" when the count is not 0. The area of the destination (second layer of the extras) is uncovered as `enterSquare` does, and kinds 1, 8 and 9 of the destination call the dungeon's routine. When the mover is the leader, `0x19D9C` steps every character with in-use byte 1 and status byte (`+0x2C`) 2 (Following) after it through `0x989E`: a breadth-first search from the leader over the 900-byte buffer at `DS:[0x8BC8]` (reset to 8, the direction stored is the one back towards the leader, at most 64 queue pops, four times as many on each retry), then the step in the stored direction or, when that is closed, the direction one to either side picked with `random(1)`. These steps run the same move routine, so followers also uncover areas, swallow water and call routines.

**The follower step in detail** (`web/src/game/dungeon/movement.ts`, checked key by key for 3 and 8 characters, see `docs/developer-notes.md`). `0x19D9C` goes through the characters from 7 down to 0 and calls `0x989E(follower, leader, index)` for each one with in-use byte exactly 1 and status byte 2. The step first looks at the buffer cell under the follower: while it still holds 8 (not visited), `0x973D` (below) is run with a budget that starts at 64 and is multiplied by four after every run that ended with work left. The cell then holds the direction towards the leader; 8 means that the leader cannot be reached and the follower stays. If that direction is open (`0x19CF2` for the follower's own square, which counts the other characters, the leader included, as closed) the follower steps. If not, `random(1)` decides the side: 0 means one step counterclockwise, otherwise one step clockwise; the sum is taken modulo 8 with the sign of the dividend, so direction 0 with a draw of 0 gives -1, which reads the byte at `DS:0x8B37` (0 in every run; the step is then refused). If that side is open the follower steps there, otherwise the other side (the first direction minus twice the offset, again with a signed remainder) is tried and the follower stays when it is closed too. The first direction minus twice the offset is -2 when the heading is 7 and the draw is not 0, and then the program reads `DS:0x8B36` as the passability byte: when a spell, unlock, pick or force step wrote 10 there (see `S` above) the follower "steps" into direction -2, which stays on the same square and turns it to face west (`-2 & 6`); with the byte 0 it stays and keeps its facing. The engine keeps this byte as `passageLead`. A follower's step is the move routine of the leader except that the buffer is not reset, the followers are not stepped again and only the routines of kind 1 and 8 are called, not kind 9. The events of the leader's move come in this order: the leader's square, water, area, every follower's square, water, area and routine (the followers from the highest number down), and last the leader's own routine.

`0x973D(leader, budget)` clears the buffer to 8 and runs a breadth-first search from the leader's square over a ring queue of 120 entries (two byte arrays on the stack). Each pop reads the next queue slot, skips tiles of class 128, and for the eight neighbours in the order of the table at `DS:0x59D2` read from its last entry to its first (the table is `1, 3, 5, 7, 2, 4, 6, 0`, so the search tries 0, 6, 4, 2, 7, 5, 3, 1) writes the candidate into the next free slot and, when it is inside the grid and its buffer cell still holds 8, stores `(direction + 4) % 8` in the cell and keeps the slot. The leader's own cell is not marked at the start; it can be marked later from a neighbour. The routine returns 0 when the queue ran empty and 1 when the budget (64 pops, then 256, 1024 and so on) ran out first.

**The object table and the party set-up.** `DS:[0x7B7E]` is 0, so the object table is at `DS:0`, four bytes an entry (column, row, two other bytes), counted per category by the bytes at `DS:0x226E` (the party is category 0 with eight entries). An entry holding `0xFF, 0xFF` is free. `0x0743` puts the object `DS:[0x7B68]` of category `DS:[0x7B24]` on `DS:[0x78E4]`, `DS:[0x78E6]` and sets bit 7 of the map byte of the square; `0x0790` takes it off again. The program places the whole party with routine `0x1A58A` (it takes three near pointers to column, row and facing arrays, clears the eight party entries and calls `0x0743` for every character in use); it is called from ten places between `0x1BD36` and `0x1F9AB` and not from the command loop. The loop of the interpreter harness starts the command loop without it and the loop places only the leader, so the entries of the other characters hold other data (they overlap bytes of the data group, such as 32, 51 for entry 1), and the first follower step then wrote those values into the follower's record bytes 79 to 81. `DungeonMachine.placeParty` now places every character in use as the program's own routine does (clear the entry to `0xFF`, call `0x0743` with the character's square) between the start-up routine and the loop; after that a leader cannot step onto a follower's square and followers' positions stay valid.

**All twelve dungeons.** The loop was started for each of the 23 entrances of `web/src/data/dungeonEntries.ts` (A 1, B 2, C 1, D 4, E 3, F 1, G 3, H 3, I 2, J 2, K 2, L 1), with the entrance square written into the records as for dungeon A. Each one starts, lists the party, takes `a` as the active character, draws the view (7,400 to 11,400 bytes of the CGA picture are not zero) and waits at "Type order (<,>, ? for help)" with the party on its entrance square and the dungeon selector `DS:0x7311` equal to the dungeon's letter plus 1. The view text says "Visibility: good" in A, B and L and "Visibility: poor" in the other nine. At the start the loop uses the squares that it is given, so a caller picks the entrance; after stairs the program picks the entrance itself (probably through `DS:[0x8BBE]`, which was not read). Party members stand on squares around the leader that the program works out itself (a character chosen as active other than `a` is not on the entrance square), and a move onto a square held by one of them may be what is refused: with all eight members written onto the same square, a move north, south or west from 5,14 in dungeon A onto an open square was refused while east, north-east and south-east were taken, and from 6,14 facing east a move south was taken and one north was not. The cause is the other characters of the party: after the first order the program stands the characters around the leader (with all eight written onto 5,14 the others stood on 2,13, 5,13, 5,15, 3,14 and 4,14 and two kept 5,14), and a move onto a square that another character holds is refused. With the leader on 5,14 the squares north, south and west were held and east was free; from 6,14 north and west were held and south and east were free; with a party of one character all four moves from 5,14 and from 6,14 were taken.

**What the fight, open, talk and cast commands do** (found by standing on a square next to every kind of square of the dungeons, facing it, with the random draw fixed to 0; "ahead" is the square in front of the party, its tile being the map byte `& 0x3F` and its kind the routine kind described under "How a square calls its routine"):

| Key | Ahead | Result |
|---|---|---|
| `F` | Tile 59 to 62 with a routine of kind 10 | The battle hook (`0x12AE8`) runs: events `save`, `battle`, `camp`, `save`. The group is every monster of the dungeon, not the one in front: in dungeon A monsters 3, 2 and 0 in groups of 2, 1 and 18 (21 monsters), whose columns and rows are 21 entries of the two 24-byte position arrays (255 ends the list), the same from each of the four monster squares of A. Other dungeons gave other lists (monster 28 by 19, monster 64 by 2, monster 65 by 24, monsters 64 and 70 by 14 and 1; the dungeon of each was not noted). In G, tile 59 first prints "As you hit the statue the stone breaks. All about the room statues shatter, revealing the laughing demons which had been trapped inside." and in H two messages come first. In D (tile 59 at 11,10) only a message and the view followed. |
| `F` | Tile 61 with no routine (kind 0 or 5, in I) | Only the view is drawn again. |
| `T` | Tile 59 to 62 with a routine of kind 10 | The person's offer: "Psst. Do you want to buy a magic dagger for 500 copper (y/n)?" (A, tile 59; a yes shows message 1), "Hey, will ya buy us some drinks (y/n)?" (A, tile 60; yes shows message 10, no message 9), "Will you make the bargain I spoke of?" (F, tile 60, after four messages), a message and the view (A tiles 61 and 62, D, F, G) or, in H, the statue's riddle "West can open if north and south are open and east is closed." |
| `T` | Tile 61 with no routine (kind 0 or 5, in I) | "There is no response." |
| `T` | any tile from 59 up | Checked against the program at every such square of the twelve dungeons: when the square's routine (settings byte `0xA0` plus the type) is of kind 10 it runs (the routine, no draw), otherwise "There is no response." is printed (273 of the 296 squares) and then the prompt again. |
| `O` | Tile 6, 7 or 18 with a routine of kind 6 | "It is locked." (read from the code, not run: a difficulty of 0, or the open routine's third argument being 7, opens it at once, and an argument of 4 opens it after a yes to the force question without a draw). Which of the questions follow depends on the active character: a character with spell points (record byte `0x20`) is first asked "Do you wish to cast unlock (y/n)?" (Soul Wind, the only character with spell points at the start, 5 of them and a Cast Spell skill, record byte `0x4C`, of 49, is asked it when she alone stands at the door; with the whole party on the square she is not asked, because the party is spread out and she is not the one facing the door). A no goes on to the next question. A yes takes 1 from byte `0x20`, draws one random number from 0 to the Cast Spell skill (skill 27, `0x1929:0x0007`, the record byte plus the bonus of readied items for that skill) and adds 1; the door opens when the sum reaches the difficulty, and otherwise "The spell fails." is shown and the lock text and the question come again (the question is skipped when the points have run out). The draw is not halved in the dark. The `S` command of the same character shows only "Foxfire, Night Vision or eXit" and does nothing to a door; a character whose picklock skill (record byte `0x43`, skill 18) is above 0 is asked "Do you wish to pick the lock (y/n)?". A yes looks for a readied lockpicks item (item 9, a slot whose eighth byte has its top bit set) and prints "To pick the lock you must ready your    lockpicks." when there is none, after which "Do you want to force the lock (y/n)?" follows; with lockpicks the draw is one random number from 0 to the picklock skill (halved when the routine at `0x1929:0x00CC` answers 1, which in a dungeon happens only when nothing gives light: the dungeon's light word `DS:0x8BCC` is 0, Foxfire has not been cast (`DS:0x8BCA` is 0) and the leading character's record byte `0x30`, Night Vision, is 0, and all eight bytes at `DS:0x8C54` are 0, as they are at the start; a lit dungeon, Foxfire, the leader's Night Vision or a non-zero byte among those eight stops the halving, the Night Vision of another character does not. The force and the spell draws are never halved) and the lock opens when it reaches the door's difficulty (60 with a draw of 50 opens the door at 23,3 of A from 23,2, 49 prints "You fail to open it."). A no, or a character without the skill, goes straight to the force question. A no to the force question returns to the prompt. A yes draws once with the active character's strength (record byte `0x15`) as the most and, if the draw is below the difficulty, prints "You fail to open it." (a strength of 0 draws nothing and always fails) and runs the dungeon's own failure routine (the table at `DS:0x5F1A` names it by the dungeon: A and D to L share `0x1B855`, which moves the clock on by 5 minutes, `0x03A8:0x018F` with `M` and 5, and calls `0x0FB6:0x0001` with 5, which does something only when the five minutes cross midnight; in these dungeons nothing else happens, no fight and no change to the door, and the prompt comes back. C has its own: after the same five minutes it draws 0 to 255, halved when the dungeon is not lit (`DS:0x8BCC` is 0), and when the draw is below byte `0x28` of the settings block, 10 in C, a fight begins, after which the door at 10,22 has become tile 1. B's routine, read from the code and not run because B has no door, calls the common one, sets the light word from the hour (lit before 16 o'clock) and makes the same draw against its own byte `0x28`, 11); otherwise nothing is printed and the door's own square routine runs and changes the tile. The lock code itself never writes the map. The tile it leaves depends on the routine and the dungeon, not on the tile alone: run unstubbed with a draw at the difficulty, tile 18 became 19 at all 56 doors, tile 6 became 2, 4 or stayed 6 (the kind 7 and kind 2 doors), and tile 7 became 4 (stayed 7 or became 0 at two kind 7 doors; routine 3 turns tile 6 into 2 in some dungeons and 4 in others). The engine's lock code (`web/src/game/dungeon/doors.ts`) therefore reports the routine to run and leaves the tile to the routine. Two draw details found with the differential test: a halved pick draw of 0 (skill 1 in the dark) makes no random call and fails, while a Cast Spell skill of 0 still makes the call. The clock the program keeps at `DS:0x6DE2` to `0x6DE5` is header bytes 2 to 5 of the party file (the setup copies the header to `DS:0x6DE0`), and the start value of the fourth byte is 10 The difficulty of the door at 23,3 in A is 50 (a draw of 49 failed and 50 opened it, with a strength of 100); it is not a constant: for every door the difficulty is the byte at `0x20` plus the square's type in the settings block (the type is the value of the first layer of the dungeon's `hardata?.src` at the square, the same value that selects the routine through the settings block at `0xA0`). The open command was run with a draw one under and one at the difficulty at eleven doors in A, D, E, F, G, H and L, and a search for each door's difficulty over every kind 6 door agreed with it for all of them except C's door (a failed draw there starts a fight, which a search cannot tell from an opened door; 79 failed and 80 opened it), the two J doors of the fight below, and the doors of kind 7 and 2. The 141 squares of tile 6, 7 or 18 (134 of kind 6, six of kind 7 and one of kind 2) have these difficulties: A 50 at 23,3, 20 at 14,5, 40 at 14,16, 0 at 23,5; B and K have none; C 80 at 10,22; D 10 at 6,5, 13,8, 6,9, 6,19, 13,20 and 6,24, 5 at 21,22 and 21,27, 0 at 21,14; E 20 at 18 doors, 0 at 12,3, 20,4, 15,8, 18,8, 4,14 and 19,21, 8 at 3,6, 27,11, 8,12, 8,16, 27,16, 22,22 and 3,23, 40 at 7,9, 2,13, 14,14, 7,19, 7,20 and 7,21, 50 at 12,9, 15 at 17,21, 10 at 12,24 and 15,25; F 20 at 1,3, 40 at 1,5, 1,6 and 4,15, 0 at 1,7; G 10 at 1,2, 1,5, 4,5, 5,6, 13,21 and 13,22, 0 at 12 doors, 5 at 8,4, 24,17, 24,22 and 23,25, 40 at 19,5, 30 at 4,8, 20 at 3,20 and 13,23, 15 at 19,20; H 40 at 26,3, 5,14, 6,14, 7,14, 1,26, 1,27 and 1,28, 8 at 27,6, 30 at 27,13, 10 at 11 doors, 0 at 17,17; I 70 at 9,1; J 40 at 20,2, 26,2, 24,5, 26,5, 24,8, 26,8, 26,11 and 26,14, 8 at 4,3 and 7,3, 20 at 17,5, 0 at 20,13, 22,13, 20,15, 22,15, 25,15, 10,19 and 24,22, 60 at 11,21, 70 at 13,27, 30 at 24,27; L 20 at 3,1, 3,4 and 3,8, 100 at 12,5. A kind 6 door with difficulty 0 opens at once without a question (31 doors were seen to). The doors of kind 7 (D 6,14 and J 14,10, 10,14, 18,14, 14,18 and 12,26) and the one of kind 2 (H 25,7) ask no question; the code runs the routine of their type there (read from the code, the command printed nothing but the usual screen). The J doors at 7,3 and 13,27 open onto a fight (with a random source that is not constant; with a constant draw the routine never finishes), and the doors of E with difficulty 0 print what lies behind them ("The door opens onto the nursery ..."; not followed further). The starting characters' strengths are 16, 12, 16, 12, 12, 12, 10 and 6, so none of them can draw 50 by force. The force path looks for a crowbar (item 11) with the item search `0x1929:0x021D`, which takes the character and a restart flag, and multiplies the strength by 4 when it finds one. The calls at `0x1A26D` and `0x1A28C` push only the flag, so the character the search reads is the flag's value and it looks at the ten eight-byte slots at `DS:0x52` in the data group instead of the character's own (`character + 0x52`). A readied crowbar in a character's slots therefore changes nothing in the draw (the most stays the strength, 13 or 40), while a readied crowbar (item 11, top bit of the eighth byte set) written into those slots in the interpreter's memory makes the most four times the strength, 160 for 40; so the multiplication exists but the party cannot reach it |
| `O` | Tile 6 with a routine of kind 6 in E (standing on 11,3 facing east, routine 3) | Message text "The door opens onto the nursery which is occupied by handsome men. As one smiles you see pointed teeth." and then the battle hook as for `F`. In A, the door at 23,6 shows message 32 first and then the battle hook. |
| `O` | Tile 6 or 7 with a routine of kind 2 or 7 (D, H, J) | The view is drawn again, with a message in D, H and one J square; no question. |
| `S` | Anything | The cast menu above, for a character with spells. |

After a battle hook the dungeon selector `DS:0x7311` is 0 and the loop shows "Which character will be on point ?" with the party list ("Travelling" for each). A letter chosen there asks " Pointman lead ( 1 = none, or 2 - 9)"; the digit is written to `DS:0x6DEB` (the leader) and the loop returns with 0 in AX (`DungeonLoop.finished`, `outcome` 0). The engine's battle hook writes result 0 into the result byte `DS:0x82CA` and the program goes on as if it had been won. The byte is the dispatcher's code (see the original tactical battle below), not a won or lost flag: with the hook writing 1, 3, 4, 6, 7 or 8 instead, the program prints "monster return error" and "Press any key to continue." and goes on to the camp hook and the choice of the point character as for 0; 2 (the fight) and 5 (the quick combat, which prints "Pause, or Magic") need the structures that the setup routine `0x12AE:0x0008` builds, which the hook skips, so the dispatcher runs on empty state and ran into the step limit here. That is the program's behaviour with the setup left out, not a gap of the interpreter: with the battle hook (and the camp hook) taken out of `cpu.hooks`, the loop runs the setup itself and then the whole fight inside the loop, in the same video memory. After `F` it lists "Monster types spotted" and asks "Use quick combat (y/n) ?" (the result byte holds 255 while the question is open); a `y` makes it 5 and plays the quick combat to "Pause, or Magic" and "Press any key to continue.", an `n` makes it 2 and draws the board with its own prompt "Type order (" and waits for battle commands. Making every character's life byte 0 after the engine's hook changed nothing visible (the party list still says "Travelling"), because the engine's hook skips the code that looks at the life bytes.

**What happens to a lost party.** With the hooks out, the code at `0x15F38` (inside the camp routine) calls `0x16CFA` when no member is left standing, and `0x16CFA` goes by the byte `DS:0x6DF3`, which says what the monsters do to a party they beat:

| `DS:0x6DF3` | What the program does |
|---|---|
| 0 | Prints "You wake up and find your enemies gone." and goes on to the camp. The party keeps its coins and items and stays in the dungeon. |
| 1 | Prints "The characters are robbed." and, for each of the eight characters (`0x16133`), tries each of the ten inventory slots (a slot is emptied when a draw of 0 to 255 is below 200, and for an item number of `0x33` or more only when a second draw is below 50) and sets the four coin bytes at record byte `0x25` to 0. Then the camp follows, and after the camp the dungeon turn ends: `DS:0x7311` is 0, the loop asks "Which character will be on point ?", and after the point character is chosen it finishes with outcome 0, which is how the party leaves the dungeon. |
| 255 | Prints "Everyone is killed, the adventure is" and "over for these brave warriors." and then jumps to itself (`jmp short $` at `0x16DC3`): the game is over and the interpreter neither finishes nor waits for a key. |
| any other | Returns at once without a message (2, `0x80` and `0x81` were tried); the camp follows. |

The engine port of this code is `web/src/game/dungeon/fightEnd.ts` (`partyLost` for `0x16CFA`, `robCharacter` for `0x16133`, `dropItem` for `0x0FB6:0x0D2B`, `adjustStatus` for `0x03A8:0x17AC`; `pressAnyKey` for `0x03A8:0x1E9E` is in `routines/screens.ts`). Details read from the disassembly: `0x16CFA` first clears the window with 1, then copies byte `DS:0x6DF6` to the counter byte `DS:0x7BED` plus `DS:0x6DE9` and goes by `DS:0x6DF3`; value 255 prints two texts at rows 10 and 11 and loops on itself, 1 prints the robbery text at row 10, column 7, robs the eight characters and waits for a key, 0 prints the wake-up text at row 10, column 0 and waits for a key, and any other value returns with that value in `ax`. Robbing a character draws `random(255)` for each of the ten inventory slots and empties the slot when the draw (signed 16-bit) is below 200, with a second draw below 50 for item numbers of `0x33` and above, then zeroes the four coin bytes. Emptying a slot whose flag byte (`+7`) has bit 7 set first takes the item's amount (`+6`) off the two low bits of the gear byte (record byte `0x23`) through `0x03A8:0x17AC` (a result of 0 clears both bits, 1 sets bit 0 only, 2 sets bit 1 only, 3 and 4 change nothing, and any other value changes nothing) and clears bit 2 of that byte for item numbers `0x1A` to `0x30` or bit 3 for `0x33` to `0x39`; then all eight slot bytes become `0xFF`, and a slot that already starts with `0xFF` is left alone. The fight result dispatcher `0x0177:0x04C0` returns at once for a result byte of 0, runs the quick combat for 5 and the board fight for 2, and for every other value clears the screen, prints the text at `DS:0x00F1` and waits for a key (the same step as above). Proven against the Interpreter in `web/tests/fightEnd.test.ts`.

**Quick combat (`0x13CD:0x0006`), read from the disassembly.** The function has a 51-byte frame and takes the group pointer as its argument. It copies the group's four monster numbers to `DS:0x8317` and the four counts to `DS:0x831B`, clears the 32-byte array `DS:0x8298` (an accumulator per fighter, which each round adds byte `+4` of the fighter entry to), sets the side array `DS:0x82D4` and the opponent array `DS:0x82F4` to `0xFF`, clears the counters `DS:0x8314` to `0x8316` and `0x8321` to `0x8323` and the bytes `DS:0x8329`, `0x832A`, `0x831F` and `0x8320`, then calls the monster set-up (`0x13F5C`: fighter entries from the monster records, with a jump table over the record's four special bytes `0x1B` to `0x1E`), the party set-up (`0x141E6`) and the party list (`0x143F4`), and reads a key through `0x03A8:0x1E9E`. It plays 5 rounds (`[bp+0x31]`). In a round it first looks at the key (a new one from `0x066E:0x00DA` when none is held): `F` or `f` outside a dungeon counts in `DS:0x831F`, `P` or `p` waits for another key, `M` or `m` toggles `DS:0x8320` and prints one of two texts. Then every fighter's accumulator grows, and up to 31 times a fighter is drawn at random (`0x0FB6:0x0141`, the routine the random hook `0xFCA1` stands for) that has not acted yet in the round; one whose accumulator is 30 or more and whose state byte is 3 attacks: the opponent picker `0x14670`, then `0x1471A` (the hit) and `0x14B7C` (drawing), and the accumulator drops by 30. The function returns as soon as either counter `DS:0x8322` or `0x8323` is 0 after an attack. When the rounds are over `0x14DC0` runs and, while both counters are non-zero, `[bp+0x31]` becomes 8 and the rounds start again. The engine port of the four helpers that need no stack frame is in `web/src/game/dungeon/quickCombat.ts`. `0x14670` keeps the fighter's current opponent when its entry in `DS:0x82F4` has bit 7 clear and the opponent's side byte has bit 7 clear; otherwise it draws 0 to 31 until the fighter drawn is on the other side (`1 - ` the fighter's side byte), in state 3 and either has a non-zero byte `+0x15` or passes a second draw of 0 to 255 that is at least `0xC4`; it then copies one counter byte (`DS:0x8314 + side + 1` to `DS:0x8314`), stores the fighter in the opponent array and returns it. `0x14FF8` (monster) and `0x150E3` (party) fill the value bytes `+0x0F`, `+0x10` and `+0x11` of a fighter entry from the monster record (bytes `0x2D` to `0x2F` and `0x33`) or the character record through the converters `0x1591F` and `0x1598B`. `0x1523E` takes a slot and an amount, does nothing for an amount of `0x10` or less, and otherwise adds the amount less `0x10`, divided by 4, to bytes `+0x0C` and `+0x0E` of the fighter entry when they are not 0, with a ceiling of 255. Proven against the Interpreter in `web/tests/quickCombat.test.ts`. The whole function and its callees are now lifted and run from the dispatcher `0x0177:0x04C0` (`dispatchFight`); the dispatcher calls `start` with the address of the result byte plus one, and returns to `0x1A975` in the function `0x1A8AA`. The reward step `0x15F38` is called later from `0x15D88` in the camp function `0x15CE:0x0006`. See "The quick combat" in `docs/developer-notes.md`.

Which value applies comes from two places. The dungeon command routine sets `DS:0x6DF3` to 1 and `DS:0x6DF1` to `0xFE` before it calls the battle setup, and in that path the setup leaves the 1 alone, so every lost fight in a dungeon is a robbery and the party leaves the dungeon. For the fights of the world map the setup copies a byte from the table at `DS:0x4C60`, indexed by the monster group number: of the 81 groups, 3 hold 0 (groups 0, 38 and 55), 28 hold 1 and 50 hold 255. A fight that the party wins runs the reward step, which sets `DS:0x6DF3` to 0 again at `0x160CC`; the dungeon loop then goes on at the party prompt ("Who will be active (a - h)?"). Proven in `web/tests/dungeonLoop.test.ts` with a one-life party (so that it loses) and a seeded random number generator. The engine's fights through `TacticalBattle` do not run the dungeon routine, so a dungeon fight there starts with `DS:0x6DF3` at 0. `TacticalSetup.defeat` writes the byte before the battle setup runs (dungeon fights only; world-map fights keep the table value). The byte survives the setup, the fight and the camp to the check at `0x16CFA`: proven in `web/tests/tacticalBattle.test.ts` with a one-life party and a seeded random number generator, where a defeat of 1 gives "The characters are robbed.", zero coins and fewer carried items, and a defeat of 0 or none gives the wake-up text with the coins kept. `TacticalBattle.robbed` is true when the program printed the robbery text. In the viewer the "Lost fights rob the party" box (on by default, kept in a saved game as `rules.robbed`; saves made before it load with it on) chooses 1 or 0 for dungeon fights; after a robbery the viewer copies the characters back, logs that they are robbed and ends the dungeon visit like a leave. That is the path with "Fights inside the dungeon loop" switched off. It does not pass a won or lost result back to the loop, since the result byte is not a won or lost flag.

**Board fight (`0x06A0:0x000F`), inventory.** Reached from the dispatcher for result 2. Segment `0x06A0` holds the loop and its setup and turn functions, `0x0B13` the action functions (`0xB2DC` to `0xC360`, `0xB8A5`), `0x080A` the stat getter `0x8BE2` (takes a fighter entry and a stat number and returns the stat: stat `0x1B` is the entry's byte `+0x0F`; for the other numbers a party fighter reads its character record and a monster its monster record, the monster's numbers through a search table of seven keys in the code segment at `cs:0x0C4E`), `0x0594` the text and window functions, `0x0FB6` shared helpers (`0x141` is the random function, `0x1088B` is lifted too). The loop adds byte `+4` of each fighter entry to the accumulator at `DS:0x8298` in 12 ticks and calls the turn `0x70EF` for a drawn fighter whose accumulator is `0x1E` or more; the turn dispatches on byte `+0x1B` of its entry through the jump table at `cs:0x099A` (10 actions, anything else goes to `0x7412`). Many functions start with `mov ax, -N; call far 0:0x1558`, the frame helper: it returns the new stack pointer in `ax`, so a void function's `ax` on return is a stack address. The program's own generator at `0x213E1` is `seed = (seed * 0xE5D + 3) & 0x7FFF` on `DS:0x6CEA`. Lifted and proven in `web/src/game/dungeon/boardFight.ts` and `web/tests/boardFight.test.ts`; the turn function `0x70EF` and its helpers (`0x6EF` draws a 10-cell column, `0xB2E` advances along an axis with `bx` as the axis and `ax` kept in its high byte, `0x1091` is the slope, `0x11F0` clears `DS:0x78FA` for 256 bytes, `0x1540` is a far `rep movsb` with the arguments segment, di, si and count, `0x540`, `0x570` and `0x596` are video-only blits) are in `routines/sight.ts` and the lifter; `0x5430` (give an item to a character; the item screen `0x4306` calls it only when the program mode `DS:0x6DF2` is not 5, so a board fight never reaches it) lifts since the rep-movs unroll of the lifter (see "The board fight" in `docs/developer-notes.md`). The turn function runs in the engine on every captured turn (409 of 409) and the whole loop on the 14 of 48 fights that ended within the key budget, all identical to the Interpreter on the data segment, events, draws and keys (video memory excluded). A fight's end: the loop returns when the turn `0x70EF` returns -1 or when `0x79A7` returns -1; `0x79A7` scans the monster slots 8 to 31 for an entry whose state byte (`+3`) is 1 to `0x7F` and whose byte `+0x26` is 0 and returns -1 when there is none (then it scans the party slots 0 to 7 the same way for the other result). Fights played to a natural end in the harness need the fighters' positions in the object table (party from `DS:0`, monsters from `DS:0x20`, 4 bytes per object) and in the view table `[DS:0x7B86]` (x, y, index, flags per fighter); with those filled, 131 of 160 fights ended (90 lost, 35 won) and were identical in the engine. The flee code (`0x7B60`) reads the direction table at `DS:0x7BB0`: entry bit `0x80` makes the move an attack, bit `0x40` (a square off the arena, kept only outdoors: `0x09217` clears it when `DS:0x7311` is not 0) asks "Do you want to flee (y/n)?" and `y` sets the fighter's x and y to `0xFF`. With the party at the arena edge of an outdoor-style fight, 29 of 160 natural fights ended in a flight and matched the Interpreter.

**Board preparation and the C runtime under it.** After the answer `n` in a dungeon fight the setup `0x12AE:0x0008` calls the preparation `0x12F34` (a far-style frame: `push cs`, near call, argument `0x82CF`) and then `0x13008` (argument `0x82CB`); the outdoor calls `0x13125` and `0x1346C` and the setup's `0x1B02:4` run only when `DS:0x7311` is 0. For a dungeon fight the setup then stores 2 in `DS:0x82CA`, returns that address in `ax`, and the caller `0x1A8AA` passes it to the dispatcher `0x1C30`, which enters the loop. Between the preparation's entry and the loop entry no key is read and only the data segment changes (video memory included stays as it was). The preparation loads its shapes through the program's C runtime: `0x18E4E` opens a data file by a name pointer (the preparation passes the constants `0x4D1B` and `0x4D26`), `0x18F4D(number, index)` reads the 64-byte record `number` into the table at `[DS:0x7B84]` (the buffer is `[0x7B84] + ((index + ((1 - local) << 6)) << 6)`), `0x21ADF` is the C `read` (handle, buffer, count), `0x21408` is the C `lseek` (handle, low word, high word, origin; the long comes back in `bx` and `ax`, built on the wrapper `0x1423`, which returns the high word in `ax` and the low word in `bx`), and the two call each other (`lseek` calls `read` once with a count of 1, and `read` calls `lseek`). The handle numbers are stored in the data segment, so a copy of the state needs the matching next handle number. Lifted into the engine and proven in `web/tests/boardPrep.test.ts`, `liftLoaders.test.ts`, `liftPair.test.ts` and `boardChain.test.ts` (see "The board fight" in `docs/developer-notes.md`).

**Fights inside the loop in the viewer.** With "Fights inside the dungeon loop" on (the default, kept in a saved game and read when Explore is switched on, so a change during a visit takes effect at the next Explore start), `DungeonLoop` is built with `inline` set: the battle and camp hooks are taken out, so the program runs its own fight, loss handling and camp, and the viewer only forwards keys and repaints the loop's screen. Proven headless in `web/tests/dungeonLoop.test.ts`: the quick combat question appears (result byte 255), `n` gives the board (2) and `y` quick combat (5); a one-life party is robbed and the loop finishes with outcome 0 after the camp and the point prompts; a party with a great deal of life wins, reaches the camp with its coins and the flag is 0 again. "Lost fights rob the party" off sets `DS:0x6DF3` to 0 when it is 1 before each key (`DungeonLoop.robbery`; the dungeon routine sets the 1 before a key wait and the check at `0x16CFA` comes after the next key), which gives the wake-up text and keeps the coins, also proven. The Rules from choice for monsters reaches the loop through its file layer (`withChosenMonsters` in `web/src/game/monsterFiles.ts`, read each time `monsrec.dat` is opened), and the records in memory hold the chosen stats, proven with changed stats. The Battle look repaints the loop's picture with `renderBattle` only while the battle board is up. That is told from the texts printed (`boardShown` in `web/src/ui/dungeonExplore.ts`: the board's prompt ends in `=Help)`, the dungeon's in `? for help)`, and the quick combat question, "Press any key", the camp and the point prompt turn it off), which is proven for the texts but not by looking at a screen; the board is the same CGA picture as the one of `TacticalBattle` (320 by 200, the same decoding), which is inferred. During the board the arrow keys are sent as the extended keyboard codes, as for `TacticalBattle`, instead of the digits that move the party in the dungeon. When the loop finishes after a robbery the viewer says so and ends the visit. The viewer side is not tested in a browser.

**Leaving the dungeon and the stairs.** Walking onto some squares asks a question; the loop was run for every square of kind 1, 8 or 9 that can be entered, in all twelve dungeons.

| Dungeon | Square(s) | Question | After a yes |
|---|---|---|---|
| B | The 69 squares on the edge of the map, routine 5 | "Do you wish to leave this area (y/n)?" | Event `save`, the selector goes to 0 and the loop returns 1 (`finished`, `outcome` 1). |
| D | 0,14 | "Do you really want to leave (y/n)?" | The same. |
| G | 15,0 | "Do you really want to leave (y/n)?" | The same. |
| D | Three squares from 19,9 to 19,19 | "Do you want to go upstairs (y/n)?" | Event `save`, the selector becomes `0x80` plus the number of dungeon E (5); the party arrives in E at 19,14 facing 6 (E's second entrance). |
| E | 20,9 | "Do you want to go downstairs (y/n)?" | To D, at 17,11 facing 6 (D's third entrance). |
| F | 10,9 | "Do you want to go down stairs (y/n)?" | To E, at 15,11 facing 4 (E's first entrance). |
| G | 26,14 | "Do you want to go upstairs (y/n)?" | To H, at 22,16 facing 6 (H's third entrance). |
| I | 8,3 | "Do you want to go upstairs (y/n)?" | To H, at 14,8 facing 2 (H's first entrance). |
| I | 26,27 | "Do you want to go downstairs (y/n)?" | To J, at 6,1 facing 2 (J's second entrance). |
| J | 27,27 | "Do you want to go downstairs (y/n)?" | To K, at 27,25 facing 4 (K's second entrance). |
| K | 28,28 | "Do you want to go upstairs (y/n)?" | To J, at 25,27 facing 6 (J's first entrance). |
| L | 28,28 | "Do you want to go upstairs (y/n)?" | To K, at 2,4 facing 0 (K's first entrance). |
| C | 18,9 (walked onto from 17,9; the other three sides gave no question) | "You see a hole in the ceiling. Do you wish to go up through it (y/n)?" | The selector becomes `0x80` plus 2 (B) and "You will need 50 feet of rope." is printed (the party has none), and the program goes on to load B all the same, to 19,4 facing 4. Unlike the stairs it does not set the byte `DS:0x6DF1` to `0xFF` (the stairs do, after the yes), so the load routine allocates the dungeon's four buffers again (see below). |

A no returns to the prompt. After a yes on stairs the selector has bit `0x80` set on top of the new dungeon's number, the loop prints the party list and asks "Who will be active (a - h)?", and after a letter it loads the new dungeon itself through the file layer: the map at the `MAP_AT` buffer of `dungeonMachine.ts` holds the new dungeon's map (894 of its 900 bytes equal the file's after E to D), the extras and settings pointers `DS:0x8BC6` and `DS:0x8BD0` point to new buffers, and the party stands on an entrance of the new dungeon that the program chose from the stairs used (the table; "up" and "down" do not follow the letters, E going down reaches D and I going down reaches J). The load routine (the test is at `1893:01B8`) allocates the extras (2,122 bytes), map (900), settings (312) and message (3,080) buffers only when `DS:0x8BC2` is not 0 or `DS:0x6DF1` is not `0xFF`; the first load does, and the stairs reuse the buffers from then on (`DS:0x6DF1` is `0xFF`), so the extras, map, settings and message pointers (`DS:0x8BC6`, `DS:0x8BC8`, `DS:0x8BD0`, `DS:0x8BD2`) keep their values. The program never frees. The hole in C does not set the byte, so it allocates the four buffers a second time, which does not fit the interpreter's heap (`DS:0xB200` to `0xE800`, about 12,900 bytes used after the first load): the allocator returned 0 for three of them, and the program printed "Disk error !" and "Not enough memory" and went on with those pointers at 0. Since the program frees nothing, the interpreter's allocator now answers a request that no longer fits with the block that the same call (the same return address and size) was given before, which the program has just dropped by overwriting its pointer; the dungeon then loads into the old buffers, B's map equals the file's (894 of 900 bytes) and the settings equal `ddatb.src`. What the original does with its larger memory is not known. The settings pointer `DS:0x8BD0` moves to the loaded buffer (`DS:0xD6D2` after the first load) while the machine's own start-up buffer stays at `0xAD00`, so `DungeonMachine.settings()` and `loadState()` use the pointer; the map is read at `0xA900`, which the working map pointer `DS:0x7B82` keeps. The dungeon files are 312 bytes (A and B) or 289 bytes (C to L). `DungeonMachine.settings()` returns the length of the dungeon the machine was built for, so `DungeonLoop.settings()` is used with a loop: it takes the length of the `ddat?.src` file of the current dungeon (the selector without bit `0x80`, minus 1), which is right after the hole in C leads to B (289 then 312 bytes). `LoopSnapshot.dungeon` gives the letter number of the current dungeon (the selector without bit `0x80`, minus 1, or undefined when the selector is 0). The `save` event is probably the program asking for the dungeon's changed map and settings to be written to its files (an inference from the three routines that the hooks take over, `0x18C5B`, `0x18C86` and `0x18CB9`); the viewer now acts on it: it keeps the map (900 bytes) and the settings buffer (the length of the dungeon's `ddat?.src` file) that the loop holds when the event comes, under the dungeon that was loaded before the key (a save event during the load after the stairs is ignored), in the session and in a saved game, and the file layer then hands the kept bytes over the start of `dmap?.src` and `ddat?.src` when the program loads that dungeon again. That the program means these two buffers by the event, and that they are all it writes, is still an inference; the hooks that take the three routines over write nothing themselves. Only squares that can be walked onto and have a routine of kind 1, 8 or 9 were tried, one neighbour each. Running every routine of every dungeon with the answer fixed to yes and listing the cells whose type calls a routine that raises a `save` event (a question followed by `save`) found more: dungeon A routine 25 (kind 9, so it needs its flag) at 0,13, 0,14, 0,15 and 28,2, B routine 5 on its edge squares, D routine 2 at 19,9, 0,14, 26,14 and 19,19, E routine 2 at 11,9, 20,9, 27,14 and 20,19, F routine 29 at 10,9, G routine 2 at 15,0, 26,14 and 15,26, H routine 2 at 9,8, 26,14 and 16,26, I routine 2 at 8,3 and 26,27, J routine 2 at 2,2 and 27,27, K routine 2 at 1,1 and 28,28, and L routine 2 at 28,28. Walking onto the ones that were new:

| Dungeon | Square | Question | After a yes |
|---|---|---|---|
| A | 0,13 (from 0,14 facing north) and 0,15 (from 0,16 facing north) | "Are you leaving the Rusty Nail (y/n)?" | Events `question` and `save`; the loop finishes with outcome 1 and the selector is 0. |
| A | 0,14 (from 0,13 with one character) and 28,2 (from 28,1 with one character) | "Are you leaving the Rusty Nail (y/n)?" | The same as above. |
| H | 26,14 (from 26,15) | "Do you want to go downstairs (y/n)?" | To G, at 20,14 facing 6. |
| H | 16,26 (from 15,26 facing east) | "Do you want to go downstairs (y/n)?" | To G, at 15,18 facing 4. |
| H | 9,8 (from 9,7 with one character) | "Do you want to go downstairs (y/n)?" | To I, at 7,1 facing 2. |
| J | 2,2 (from 2,3) | "Do you want to go upstairs (y/n)?" | To I, at 20,27 facing 6. |
| K | 1,1 (from 1,2) | "Do you want to go downstairs (y/n)?" | To L, at 25,26 facing 4. |

A 0,14, A 28,2 and H 9,8 could not be entered by a party of eight standing on one neighbouring square, but a single character can enter each of them from every neighbouring square that is not a wall (tested with the key that points at the square, from facing 0, in `web/tests/dungeonLoop.test.ts`); the party of eight is stopped by the squares that its other members hold, as described above. A 0,14 is the middle one of the three squares on the west edge and asks the same question as the other two ("Are you leaving the Rusty Nail (y/n)?"), A 28,2 (tile 114) asks it too, and a yes at either finishes the loop with outcome 1 (the events are `question` and `save`). H 9,8 (tile 113) asks "Do you want to go downstairs (y/n)?" and a yes goes to I (dungeon number 8) at 7,1 facing 2. So A has three exits on the west edge and one at 28,2, and H has three staircases, J and K one extra each.

Not verified: what Foxfire and Night Vision do beyond the visibility text and for how long, what `0x0FB6:0x0001` does to the characters' byte `0x21` when the five minutes cross midnight, what the eight bytes at `DS:0x8C54` are, whether a party that carries the lockpicks of a higher skill gets a bonus (the readied lockpicks of the test added nothing to the skill of 60), whether the viewer should run the fight inside the loop, what a party that carries rope does at the hole in C (the rope item was not given to a character), whether the original program has room for the second allocation, and any square other than kind 1, 8, 9, 10, 6, 7, 2 and 5 ahead.
