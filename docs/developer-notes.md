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
npm run map -- 1     # draws a map to a PNG
npm run tiles -- atari-st OUT   # draws a tile set to a PNG
npm run disasm -- W /tmp/W.txt  # disassembles a cartridge program (6502)
npm run disasm86 -- /tmp/wc.txt 0 28000  # disassembles the DOS wc.exe (16-bit x86), offsets in hex into the program image
```

- **Your copy of the game** goes in `gamedata/wizardscrown/` (see [gamedata/README.md](../gamedata/README.md)). It is
  never committed.
- **Node 22 or later.** `npm run inspect` runs TypeScript directly on Node's own type stripping.

## The browser page

`npm run dev` serves it at `http://localhost:5173/`. In development only, "Use the development copy" loads the files from
`gamedata/wizardscrown/` and `src/` through the dev server's `/devdata/` route, which answers requests from the same
machine only (the dev server listens on the network too). A production build has no such route and ships no game data.
The page has been built and its modules served here, and the desktop build (the Tauri AppImage) was tried by hand and looked good so far. No automated browser test exists.

## Controller

The page reads a gamepad through the browser's Gamepad API (`web/src/ui/gamepadView.ts`; the logic is in `web/src/ui/gamepad.ts`). It uses the standard mapping: the d-pad (buttons 12 to 15) or the left stick (a dead zone of 0.5, one direction at a time) and two buttons, A (button 0) and B (button 1). Held directions repeat after 400 ms, then every 120 ms. A small hint bar at the bottom names the current mode.

- **In the game** the d-pad sends the arrow keys and A sends Enter. At a yes/no prompt A is `y` and B is `n`. Otherwise B opens the **Key menu**: the commands valid now (the dungeon command keys at the command prompt, the combat keys in a Tactical battle, search while walking, the options named in a prompt such as "Foxfire, Night Vision or eXit"), then "Other key" (a letter picker with A to Z, digits, space, Enter, Backspace and Escape) and "Page controls". At a prompt ending in a colon B opens the letter picker directly. A sends the chosen key through the same path as the keyboard, and B closes the menu.
- **In page controls** the d-pad moves the focus (up and left to the previous control, down and right to the next), A activates the focused control, and on a focused select up and down change the value. B returns to the game. The installer screen starts here, because no game is running.
- **How the prompt is known:** the last printed line of the dungeon loop is classified by `promptKind` (`(y/n)`, "Type order", a list of options with one capital letter each, a trailing colon). This is a guess from the text; when it is wrong, "Other key" still reaches every key. Prompts in a Tactical battle are not readable as text (the screen is a picture), so its menu lists the combat keys and Yes and No.
- **Not covered:** the browser's own file and folder dialogs cannot be driven by the page, so a controller can open one with A but the dialog needs the mouse or keyboard; the controls of a Ported battle round are ordinary page controls, reached through "Page controls". The logic is tested with fake pad snapshots (`web/tests/gamepad.test.ts`); it has not been tried with a real controller, in a browser or in the desktop window. WebKitGTK reads gamepads through libmanette, which the installed `webkit2gtk4.1` package depends on.

## Design

The engine is meant to combine the best of every version (DOS, Atari ST, C64), so that any one copy gives the best
experience. The readers in `web/src/data/` are per version; what comes next is a common game-data model that all of
them fill, with the rules and the screens written only against that model. Where a version lacks something another
has (a picture, a table, a sound), the model gets it from another version if the player has one, or the engine makes
it. DOS is the first to support well, being the most common copy.

## Where things are

| Path | What it holds |
|---|---|
| `web/src/data/images.ts`, `web/src/data/zip.ts` | Work out which versions a set of files holds (browser and Node alike), and open zips. |
| `web/src/data/tilesets.ts` | The outdoor tile pictures and terrain of each version that has them, richest colour first. |
| `web/src/ui/` | The browser page: `installer.ts` (reads the player's files), `store.ts` (keeps them in IndexedDB), `render.ts` (draws a map to pixels, also used by `npm run map`), `viewer.ts` (the map viewer), `battleLook.ts` (repaints the tactical battle screen and Board with the chosen Look), `keys.ts` (turns browser key names into the key codes the DOS program expects), `gamepad.ts` (the controller logic: reading a pad, repeat, the key menu and the page-controls mode, all pure) and `gamepadView.ts` (polls the Gamepad API and sends the keys and focus moves to the page). |
| `web/src/data/dosFiles.ts` | The DOS version's loose files, found by name whatever the case. |
| `web/src/game/` | The rules, with no browser in them: `battle.ts`, `fight.ts`, `fighters.ts`, `turns.ts`, `board.ts`, `battleRun.ts` (a battle), `fightGroup.ts` (an encounter group against the party), `rewards.ts` (coins and carried items after a won fight), `camp.ts` (first aid, prayer, poison cure and leaving camp), `market.ts`, `alchemist.ts`, `training.ts` and `wizardShop.ts` (the town's merchants), `mayor.ts`, `thugs.ts`, `caravan.ts`, `temple.ts` and `bones.ts` (the town and road events), `lootRoll.ts` (the original random item generator run in the interpreter), `spells.ts` (damage spells, Poison, Armor and magic item charges), `magic.ts` (casting by power), `partyView.ts` (the party sheet), `town.ts` (coins, tavern, temple, buying), `session.ts` (the party, position and counters, with save and load), `clock.ts` (the game clock: minutes, hours, days and the 200-day epoch), `events.ts` (names the kinds of town and road events), `crowd.ts` (the crowd event's rumours and fixed lines, read from `wc.exe`), `oldMan.ts` (the old man's lines, read from `wc.exe`), `gate.ts` (the gate events and the gate key check), `formation.ts` (finds free Squares near a point for placing the Party), `dungeonSquares.ts` (a Dungeon Square's flags, including Unexplored, and the routine it runs), `tacticalBattle.ts` (the Tactical battle: the DOS battle code run in the Interpreter). |
| `web/src/game/cpu86.ts`, `web/src/game/dosMachine.ts`, `web/src/game/dungeonMachine.ts`, `web/src/game/dosEnvironment.ts` | An 8086 interpreter that runs the DOS program's own dungeon routines: the CPU, the loader for `wc.exe`, the dungeon set-up with its host hooks (random, messages, questions, saving, leaving), and the DOS calls and file access the program makes. |
| `web/src/data/bundle.ts` | Packs the player's files into one block for storage and unpacks it again, merges the player's files with a bundled set file by file (the player's winning), and leaves the store metadata files out of a bundle. |
| `web/src/data/availability.ts` | Lists the loops that the loaded data cannot support (no starting party, no DOS files, no encounter tables, no skill table), which the viewer shows at the top of the page. |
| `web/src/data/title.ts`, `web/src/data/picture.ts`, `web/src/data/enhance.ts` | The title pictures (read from the Atari ST's picture files), their pixels and palette, and the Enhanced variant of a Look's tile set or picture. |
| `web/src/data/dungeonData.ts`, `web/src/data/dungeonEntries.ts`, `web/src/data/dungeonTexts.ts` | Read each Dungeon's settings and extras, the DOS program's Dungeon entry points, and the Dungeon texts of each version. |
| `web/src/data/g64.ts` | Converts a C64 `.g64` disk image to the `.d64` layout. |
| `web/src/data/party.ts`, `web/src/data/spells.ts` | Read the starting Party (Atari ST and DOS) and the spell rules, names, prices and skill costs (Atari ST and C64). |
| `web/src/data/atariSt.ts` | Reads an Atari ST floppy image: FAT12, folders, files. |
| `web/src/data/d64.ts` | Reads a C64 `.d64` disk image: its directory and files. |
| `web/src/data/easyflash.ts`, `web/src/data/easyflashFiles.ts` | Read a C64 EasyFlash `.crt`: its CHIP packets by bank and address, and the 158 files in its own directory. |
| `web/src/data/c64.ts` | The C64's files from its disks and its cartridge together. |
| `web/src/data/grids.ts`, `web/src/data/load.ts` | Read the maps and encounter tables of each version and merge them into the common model (`web/src/game/model.ts`). |
| `web/src/data/items.ts` | Reads the 90 items of the DOS program (`wc.exe`), the Atari ST (`ITEMDATA.DAT`) and the C64 (`ITEMDATA`). |
| `web/src/data/monsters.ts` | Reads the 76 monster records of each version (DOS `monsrec.dat`, ST `MONSTBLS.DAT`, C64 `MONSTER`). |
| `web/src/data/screens.ts` | Reads the 24 by 40 text screens of each version (DOS Apple II page, C64 screen codes, ST lines). |
| `web/src/data/shapes.ts`, `web/src/data/terrain.ts` | Read the 16 by 16 tile pictures of the DOS and Atari ST shape files, and the terrain table linking tile numbers to them. |
| `web/src/data/encounterRules.ts`, `web/src/data/encounterGroups.ts` | Read the five encounter tables (DOS program and C64 `INN`), the zone entries (DOS) and the 81 monster groups (all three versions). |
| `web/src/game/encounter.ts` | The encounter roll and the choice of a zone's entry, as the DOS program does them. |
| `web/src/game/world.ts` | The outdoor world: the six maps as one 60 by 90 grid, the walled city, and one step of the party with the passability rule found in the DOS program. |
| `web/src/game/dungeon/doors.ts` | Doors and locks as plain engine code on the Common model, with no Interpreter: `beginOpen` (the `O` command on the square ahead) and `answerDoor` (the answers to the spell, pick and force questions). It returns events (text, question, the per-square routine to run, midnight) and does not change the map. Not yet wired into the viewer. |
| `web/tests/harness/dungeonOracle.ts`, `web/tests/dungeonParity.test.ts` | The differential test: the same door, party, answers and random draws are run through the DOS program (`DungeonLoop`, the oracle) and through the engine, and the texts, random calls, spell points, clock and routine called are compared. |
| `web/src/data/files.ts` | Node only (it uses `node:fs`): finds the player's copy in `gamedata/wizardscrown/` and `src/` (the tests and tools use it). The browser uses `images.ts` instead. |
| `web/tests/` | The tests (vitest, in Node). `synthetic.test.ts` needs no game files; `disks.test.ts` reads yours. |
| `web/tools/` | Command-line tools. |
| `docs/file-formats.md` | What is known of the game's files. |
| `gamedata/` | Your own copy of the game (git-ignored). |

## Replacing the Interpreter

The loops that run the DOS program's own code in the Interpreter (the dungeon command loop, the Tactical battle, road events) get their rules from the DOS files, so they work only when a DOS bundle is present. The plan is to move each of them onto the Common model as plain engine code, in eight milestones, each kept behind an option with the Interpreter path as the fallback until it matches:

1. Doors and locks (`web/src/game/dungeon/doors.ts`; done, not yet wired in).
2. Movement and turning (`web/src/game/dungeon/movement.ts`; done for parties of 1, 3 and 8 including the followers' steps, not yet wired in).
3. Examine, search and character commands (`search.ts` and the command layer in `movement.ts`; done except the character sheet (`C`, a letter), which is handed to the Interpreter; the `S` spell screen and `T` are engine code).
4. Stairs, exits and `save`.
5. The 231 per-square routines (extract their scripts; a spike in `web/tools/extractRoutines.ts` and `web/src/game/dungeon/routines/` lifts 215 of them and compares 214 of those against the Interpreter (211 have every callee in the engine); the engine library for the hand-written assembly is `routines/library.ts`, see "Square routine scripts" in the file formats).
6. Camp inside dungeons.
7. Fights, quick combat and robbery.
8. The Tactical board, last and largest.

The Interpreter stays only as the test oracle. The harness builds a `DungeonLoop` with a one-character party at a chosen square and facing, hooks every distinct per-square routine address so a call is recorded instead of run, scripts the random source (`scriptedRandom` returns the given draws, clamped to the most asked, then a seeded sequence and records the most of each call), presses the keys and reads the screen texts, spell points, clock and recorded routine calls. The engine is driven with the same party, answers and draws and the results must agree. Routines that share a handler address are reported under the lowest number, so the test maps the engine's routine through the same table.

Run it with the player's DOS files in place: `npx vitest run tests/dungeonParity.test.ts` from `web/`. It covers all 141 door squares (981 cases: force, pick lit and dark, spell, each failing and opening), 18 edge cases at one locked door in each of the ten dungeons that have them, 180 runs (crowbar, strength 0, skill 0 and 1, Night Vision, Foxfire, the other eight light bytes, the fight chance in C lit and dark) and 423 seeded random parties. Without DOS files the test is skipped.

Known limits: the opened door's tile is set by the per-square routine, not by the lock code, and the result depends on the routine and the dungeon (milestone 5). B's failure routine is the only part not run against the oracle (B has no doors).

**Milestone 2: movement and turning.** `press(state, key, random)` in `web/src/game/dungeon/movement.ts` takes the dungeon world (tiles with the Unexplored flag, extras, settings), the character records, the active character and a random source, and returns the new state and events (`moved`, `turned`, `refused`, `ignored`, `uncovered`, `water`, `text`, `next`, `waited`, `routine`). It handles the digit keys and the extended keys of the program's direction tables, `<` `,` `>` `.`, `W` and `N`, uses `enterSquare` and `squareRoutine` from `dungeonSquares.ts` for the area logic and the routine call, and the tile-class rule of `board.ts`. `A`, the examine, search and character keys and the stairs are not in it. The rule, as the DOS program does it: the key gives one of eight directions (clockwise from north, `10` for no direction); the step is refused when it leaves the 30 by 30 grid, enters a tile of class 128 (the `BLOCKING_TILES` set; tile 18 is passable) or a square held by another character; otherwise the active character's square and facing (`direction & 6`) are written, tile 24 (water) makes `random(99)` draws while the draw is above record byte `0x3C` and takes that many from the life byte `0x19` (at least 1 stays, the text " swallows some water" follows), the destination's area is uncovered and its routine is called. A move does not change the clock. Diagonal steps may cut corners.

The harness (`web/tests/harness/dungeonOracle.ts`) gained `buildWalk` (a `DungeonLoop` at a chosen dungeon, square, facing and party size of 1, 3 or 8, with the routine stubs installed after the loop has started, because stubbing earlier breaks the program's own party set-up), `captureLoop` (copies the whole machine so one start square can be pressed with many keys), and a frame with the active character, every character's record, the clock, the map flags, the area bytes, the 900-byte follower buffer, the texts, the recorded routines and the random draws asked. The walk harness answers a draw as `list[n] % (most + 1)` (the door tests still clamp), so `random(1)` goes both ways. `web/tests/dungeonMovement.test.ts` presses each key on the engine and on the oracle from the same state and compares after every key; the engine starts from the oracle's records and rebases on them after each key.

**The follower step** (also in `movement.ts`). `MovementState` carries `trail`, the program's 900-byte buffer of directions towards the leader (reset to 8 by every leader step and by `N`). After the leader's own square, water and area, every character with in-use byte 1 and status 2 steps from the highest number down: a breadth-first search over a 120-entry ring queue fills the buffer, the follower takes the stored direction, and when the way is closed `random(1)` picks the side to try first; a follower's step runs the same code as the leader's step, so followers uncover areas, swallow water and call routines of kind 1 and 8. `W` runs the same follower pass without a leader step. `N` swaps the two status bytes as the program does. The details, including the signed remainder in the side choice, are in `file-formats.md` ("The follower step in detail").

What was wrong with the earlier numbers: the harness left the object entries of characters 1 and up unset (the program places the party before the command loop starts, the harness did not), so entries 1 and 2 held other data. That explained the two leader steps onto a follower's square, the junk in the records and most of the follower differences. `DungeonMachine.placeParty` (called by `DungeonLoop` between the start-up routine and the command loop) now places every character in use through the program's own routine at `0x0743`, so the harness and the Explore view start from a valid object table. The two tests in `dungeonLoop.test.ts` that step the leader off the entrance square now use a one-character party, because the other characters now stand on the squares around it as in the program.

**Routine library** (`web/src/game/dungeon/routines/library.ts`, `web/tests/routineLibrary.test.ts`). The routines call about twenty hand-written assembly helpers that the extractor cannot lift (arguments in registers, string instructions, stack arrays, the video segment). The ones now in the engine are plain functions on the data segment, so the runner calls them as `lib_<address>`: the object table (`removeObject` at `0x0790`, `placeObject` at `0x0743`, `rebuildOccupants` at `0x0843`), the cursor step (`stepCursor` at `0x09D5`), square access (`describeSquare` at `0x08DD`, `paintSquare` at `0x08C9`), the view (`centerView` at `0x1154`, the redraw it ends in, and `0x1276` which only draws), `giveItem` (`0x5568`), `payAmount` (`0x193EC`), `fillBytes` (`0x1410`) and the heap's `heapFree` (`0x21BAC`, a runner library function `heap_free`). They keep every byte of the data segment the helper writes, including its scratch variables, so the routine test can compare the whole segment. The screen is not modelled: a draw leaves the video segment alone and only keeps the helper's data-segment effects and its return value. The fight-lost screen is in `routines/screens.ts`: the party list (`0x03EE9`) and the character chooser (`0x03E04`), the leader screen that ends it (`0x10355`), the window clear and video mode (`0x06164`, `0x06196`) and the video interrupt call (`0x066EC`), which print and draw only as events (`text`, `message`, `interrupt`) and keep the cursor and mode words of the data segment. The fight result handler at `0x1C30` returns when the result byte is 0, which is the only value the battle hook and the runner's `battle` leave; any other result, and the reload of the level after a won fight (`0x189BD`), raise a `ScriptError`, because the host decides those. `0x18CDC` (the file renames of that path) keeps its two data-segment writes. The leader screen's first window clear passes the program's stale stack word (`0x04C8`, left by the frame helper of `0x1C30`), which sets the video mode word to `0x48`; the direct test leaves those two bytes out and the routine test checks them. The sight list at `0x0F0D` is in `routines/sight.ts`: it clears the occupant tables at `DS:78FA`, walks the members of the group in `DS:7B16` from the last one down, asks `0x0C55` (a line-of-sight walk from the observer in `DS:7B10`/`DS:7B14` to the member, with the sector test at `0x1032`, the slope table at `DS:210D` and the square list at `DS:78FA`/`DS:797A`) whether the member can be seen, keeps up to 127 visible members with their square counts in the list at `DS:79FA` and sorts it by count. Its helpers are register-based, so they are ported by hand, including the register leaks that reach memory (the high byte of `cx` that ends in `DS:7B66`, the high bytes of `ax` that end in the cursor); the division by zero that the Interpreter raises is raised as a `ScriptError`. `routineLibrary.test.ts` calls each helper in the Interpreter and in the engine from the same randomised memory (object tables crowded onto a few squares, random map bytes and item slots, random free lists) and compares the whole data segment and the returned `ax`: 400 trials per helper by default, 3,000 with `WC_PARITY_FULL=1`, no difference; the screen functions are checked the same way on records, party mode, window cursor and key streams, and compare the events as well. The sight list and the single walk are checked on the same kind of memory, with randomised observers and targets, turn counts, square limits, tile heights and costs, side masks and wall flags; the whole segment and the list's return value are compared, and the Interpreter gets 200 million steps, because a full list runs a walk for every member.

Parity (run with `WC_PARITY_FULL=1` for the full corpora; the default run is smaller so that it stays under a minute): the full run (about 17 minutes) is 75 entrance walks (25 entrances with 1, 3 and 8 characters, 60 keys each: 4,500 presses), 20,300 start squares (every open square of the 12 dungeons with 1, 3 and 8 characters) each pressed with the eight digit keys and the eight extended keys (324,800 presses), 50 seeded random walks of 200 keys (10,000 presses) and 575 keys that do nothing, with no mismatch at all. It exercised 394,000 follower steps, 225,000 `random(1)` draws, 12,600 follower area uncovers, 1,590 follower routine calls and 980 follower water draws. The test compares after every key, for every party size alike: the active character, every character's column, row, facing, life and status byte, the map flags, the area bytes, the follower buffer, the clock (never changes), the routine calls in order (leader's and followers'), the water texts and the random draws asked in order. It also counts what it exercised (follower steps, `random(1)` tie-breaks, follower area uncovers, routines and water). The default run uses every 13th open square for one character and every 59th for 3 and 8, 12 random walks of 100 keys (with turns, `W` and `N`) and the same entrance walks and idle keys.

Known limits: `A` (alter status) is not modelled, so characters keep status 2 after the start and only `N` changes statuses; the harness never starts a character with status 1 (Independent). The byte `0x8B37`, which the program reads for direction -1, was 0 where it was looked at; the engine treats that read as closed, and the parity run would report a mismatch if it were not. The buffer is rebased on the oracle before the first key (its content before the first leader step does not matter, because the leader's step resets it).

**Alter status (`A`)** (in `movement.ts`, `MovementState.dialog`). The dialog is a pending state: `who` ("Alter who's status (a - h), Party or eXit.", preceded by the roster: the two header lines, then `)`, name and status word per character), `status` ("Active, Independent or Following?" for one character, "Independent or Following?" after `p`) and `active` ("Who will be active (a - h)?", with the roster again). Invalid keys are ignored without text; `x` in `who` leaves with the order prompt. Facts found with the harness: `a` for the leader keeps status 0, and for any other member swaps statuses with the old leader and makes that member the leader; either way the trail is reset. `i` or `f` for the leader sets the status, resets the trail and asks "Who will be active"; a member who is not the leader just changes status. `p` then `i` or `f` sets every present character and asks "Who will be active"; `a` is ignored there. In the `active` step a letter makes that character Active (status 0, trail reset); `x` there sets the active character to 255 and asks again (the program then waits for a letter). Texts after other keys, as the program prints them: a successful move or turn prints `? for help)`; a move that fires a per-square routine or makes a character swallow water prints the name, `Visibility:`, `good` or `poor` (the leader's draw-halved test) and the two order lines; `W` and `N` print the full order prompt; refused moves print nothing; a character who swallows water prints the name before the water text.

Parity for `A` (`web/tests/dungeonCommands.test.ts`, shared helpers in `web/tests/harness/commandParity.ts`, which compares the texts exactly as well): 36 scripted dialogs (each followed by `8`, `8`, `W`) from every entrance with 1, 3 and 8 characters, and seeded random walks mixing moves, turns, `W`, `N` and dialog keys. The default run takes about 11 seconds; `WC_PARITY_FULL=1` (about 1 minute) is 2,700 scripted cases (17,475 presses) and 120 random walks (30,000 presses, 28,819 compared) with 0 mismatches. In the walks, `F`/`f` outside a dialog is the `F` command, which is not ported: the test lets the program run it and takes the state back from the program (1,181 presses in the full run); `C`, `E`, `S`, `O` and `T` are not in the key pool. `MovementState` also carries the light model (`Light` from `doors.ts`) for the visibility line.

**Examine, search and the command layer** (also in `movement.ts`, `search.ts`, `doors.ts`). `MovementState` now also carries the clock (`clock`, optional; a missing clock counts as zero) and the help page (`help`). The key layer decides availability the way the program's check at `0x1929:0x027D` does, on the square in front of the active character: `E` needs that square inside the grid; `O` also needs the kind of its routine to be 2, 4, 6 or 7 (and a door tile, as in `doors.ts`); `F` and `T` need a map tile of 59 or more there; `S` needs spell points; the rest are always available. An unavailable command is ignored.

- `E`: the search (`search.ts`, details in `file-formats.md`, "The search command"). It draws as the program does, answers "Nothing is found.", calls the square's routine, or opens the trap question ("A trap is found. Will you attempt to disarm it (y/n)?", the dialog `trap`). The shared failure (5 minutes on the clock, `midnight` event, the fight draw in B and C) is `applyFailure` in `doors.ts`, which the lock failure uses as well.
- `O`: `beginOpen` and `answerDoor` from `doors.ts` are wired in through the dialog `door` (the questions are answered with `y` or `n`; other keys are ignored).
- `F`: the dungeon's routine 1 is called with argument 1 (a `routine` event with that tile).
- `S` and `T`: the engine only reports that the screen opens (a `handover` event with `spell` or `talk`); the screen itself is still the Interpreter's. After the event the order prompt is printed, as the program does when the screen returns.
- `C`: the roster with "Select which character (a-h) or eXit" (dialog `check`); `x` leaves with the order prompt; a letter of a present member opens the character sheet (dialog `sheet`; see the Character sheet paragraph below), or is a `handover` event when no sheet data is set.
- `?` and `/`: the help, three lines per page plus the footer. The program walks a ring of 12 commands, skips the ones not available now, and `Return` shows the next page; the position lives in the command function's frame, so it survives ignored keys and ends when any command runs. `Return` with no help open is ignored. `#` is listed when some neighbouring square is open. Escape is ignored in the Interpreter, and so in the engine.
- The shadow mode's list of keys the engine does not cover (`E`, `C`, `S`, `F`, `T`, `O`, `?`) is now out of date for the movement engine; it was not changed.

Parity: `web/tests/dungeonSearch.test.ts` stands the party in front of every trap square (kinds 1 to 5) of the 12 dungeons and a sample of other squares, with seven record variants (skill and item bonus, penalty byte, night vision, zero skill) and five draw lists, and presses `E` with answers and stray keys; `web/tests/dungeonCommandLayer.test.ts` presses the help, `C`, `S`, `T`, `F` and `O` scripts in front of every special tile, door and openable square and compares the hand-overs by hooking the program's entry points for `S` (`0x1A358`) and `T` (`0x1A3FF`). The check helper now compares the clock and the light word after every key. Both files also run seeded random walks over every command.

**Spell screen and `T`** (`movement.ts`, `tests/dungeonCommandLayer.test.ts`): `S` is a dialog step (`spell`) with the program's texts, one `random(99)` draw per cast and the Foxfire and Night Vision effects; `T` runs the routine of a kind 10 square ahead and otherwise prints "There is no response.". Both are compared key by key, including every other key while the spell screen shows. Full run of the command-layer test (`WC_PARITY_FULL=1`, about 17 minutes): 65,847 cases, 162,516 presses and 120 random walks (9,609 presses) with 0 mismatches. The command-layer test now also compares the Foxfire flag, the spell points (byte `0x20`), Night Vision (byte `0x30`) and the byte at `DS:0x8B36` that casting, unlocking, picking and forcing set when their skill is not 0 and that decides the rare follower step described in `file-formats.md`.

**Character sheet** (`web/src/game/dungeon/sheet.ts`, `tests/dungeonSheet.test.ts`): `C` then a member letter runs the whole sheet as engine code: page 1 (name, stats, coins, item rows with modifier names and Lrg/Med/Sml), page 2 (skills, experience, power, morale, karma, prayer), `?`, `n`, `x`, and the item mode with `r` (ready, unready, torch burning, the map's "Press any key to unready the map."), `e` (evaluate and identify, one `random(100)` draw), `t` (transfer between members, drop with the where prompt, full packs, the Inn's 18 slots) and the coin trade with its amount entry. The sheet is used only when `MovementState.sheet` (built by `sheetData` from the Common model) is set, with `inn` for the Inn items; without it `C` still ends in the `handover` event, so the shadow mode and `viewer.ts` are unchanged. Item and spell names, the modifier names and the size class come from the Common model; the DOS size byte (item byte 20) is carried as the optional `size` field, and the Atari and C64 data use a category-based fallback. Why the numbers were missing from the text log: the program's string hook records whole strings only, and the digits are drawn by the number routines through the glyph drawer (`0x1276`); the harness now emulates the BIOS clear and scroll on CGA memory and, with `oracle.characters(true)`, unhooks the string print and records every glyph, and its yes/no hook answers the `c`/`i` pair of the where prompt. Parity (`WC_PARITY_FULL=1`, about 1 minute): 66 staged screens with all 256 keys each (17,169 presses) and 600 seeded random sequences over party sizes 1, 3 and 8 (55,200 presses), 0 mismatches; the default run is 22 screens (5,723 presses) and 80 sequences (3,040 presses). All 90 items were put on a sheet with and without modifier bytes and printed the same names and sizes as the oracle (ids 86 to 89 have empty names and are excluded from the random corpora and from the evaluate and ready keys). Not ported: the Inn-only paths (character index 8, "Take item") and the `u` use key, neither reachable in dungeons.

Still not ported: Escape's main menu, and `M` (camp, milestone 6). The shadow mode still skips the sheet's keys. The `F`, `O` and trap routines are the per-square routines of milestone 5. `O` runs with the crowbar flag from the data slots absent, and the midnight effect on record byte `0x21` is still unknown.

## Shadow mode

While the Interpreter plays a dungeon in Explore, the ported movement engine runs beside it and the page shows where the two disagree, so real play produces parity evidence. The play itself is unchanged: the keys go to `DungeonLoop` as before, and the engine's result is only compared, never shown as the game.

The code is `web/src/ui/dungeonShadow.ts` (pure helpers and the `Shadow` class) and a few lines in `viewer.ts`: the random source handed to `DungeonLoop` is wrapped so that each draw's largest value and result are recorded, `shadow.begin(key)` runs before the key and `shadow.finish(snapshot)` after it. The "Check the engine alongside" box (default on) shows `Engine check: N keys compared, M differences` and the first 20 differences below the messages; switching it off and on again starts from a fresh resync.

For each key the engine is built from the program's own state just before the key (`frameOf` reads the active character, every record, the map flags, the area bytes, the 900-byte follower buffer, the clock, the light bytes and the passage lead byte at `DS:0x8B36` from the Interpreter's memory; the shadow itself carries the pending dialog and the help page between keys), is pressed with the same key and the program's recorded draws replayed in order, and is compared with the program's state after the key: the active character, each character's column, row, facing, life, status, in-use bytes and bytes `0x20` and `0x30`, the map flags, the first 160 area bytes, the follower buffer, the clock (against the engine's own clock, so a door or a midnight is checked too), the light word, the foxfire flag, the passage lead byte, the texts printed (control characters dropped, whitespace folded) and the largest value of each draw asked.

The keys covered are the movement and turn keys, `W`, `N`, `A`, `E`, `?`, `/`, Return (only while the shadow knows which help page is showing), `C` (the party list), `S`, `T`, `O`, `F` and every key except Escape while one of the engine's dialogs is pending (the `A` questions, the spell prompt, the `C` prompt and the door questions: pick, force, spell, y/n). What is not compared, and then resynced from the program after the key: keys the engine does not cover (`M`, Escape and anything typed at a prompt the engine does not know); a key whose result is a `routine` event (a trap, a talk square, `F`; the Interpreter runs the routine for real) or a `handover` (the `C` character sheet); a key during which a fight, the camp, a save, a leave, a dungeon change or a yes/no question the engine does not model happens; and the first key of a visit (the program sets up its light when it prints the first order prompt, so the state before that key is not yet the state the engine models). The engine takes a key at the order prompt (`? for help)`) or at the foot of a help page, or while one of its dialogs is open. The page shows a second line, `Skipped: ...`, counting the skipped keys by reason: first key, uncovered key, routine event, handover, fight, camp or stairs.

A failure inside the check is caught and shown as a difference of the class `shadow error`; after three of them the check stops for the rest of the visit.

Tests: `web/tests/dungeonShadow.test.ts` (helpers on fake frames, and, with the DOS files, scripted keys in the first dungeon with 1, 3 and 8 characters for the movement keys, `E`, the help pages, `C`, `S`, `T` and `O` at a locked door with answers, the skip reasons, and for each command kind a deliberately corrupted engine state that must be reported). The browser page itself (checkbox, status line, log) has not been run in a browser.

## Reading the DOS program

`wc.exe` is an unpacked 16-bit real-mode program built with the Microsoft C runtime (its start code sets `DS` to `0x2225`,
the data group, and reads the DOS version). `npm run disasm86 -- <out|-> <from> <to>` prints a linear disassembly of its image
(the file after the header, so file offset minus `0x4600`); a data group offset `x` is image offset `0x22250 + x`. A linear sweep
also decodes data as code, so treat lines inside tables as noise. Far calls name a segment and offset that the relocation
table of the file fixes at load time; the tool does not apply it.

Found so far: five arrays of 105 bytes in the data group at `0x338A`, `0x33F3`, `0x345C`, `0x34C5` and `0x352E`, one entry
for each encounter zone number (0 to 104), are read by the routine at image offset `0xF5C0` to `0xF720`, which turns the
encounter cell under the party into a fight or an event; the rule is written out in `file-formats.md` under "Encounter
zones and groups". The party's counters per zone start at `DS:0x7BED`, loaded from the header of `party1.dst`.

A far call written as segment `S` and offset `O` lies at image offset `S * 16 + O` when the tool's unrelocated segment values are
used as they stand (for example `0x0EF1:0x0002` is image offset `0xEF12`); this held for the routines below.

The command loop for the maps is at image offset `0xEF12`. It reads a key, looks it up in a table of key and target pairs (`S`,
`M`, `C` in both cases) and sends every other key to the movement routine at `0xF1DC`. The party position is a byte pair at
`DS:[0x6DEC]`, `DS:[0x6DED]`; the map number at `DS:[0x6DE8]` follows from it as `(y / 30) * 2 + x / 30 + 1`, with 0 used for the
walled city. A map square is read by the routine at `0x08B0` and `0x08DD`: the whole byte goes to `DS:[0x7B66]` and the byte
without its high bit to `DS:[0x7B44]`.

In the movement routine at `0xF393` the square the party tries to enter is blocked when its tile number (high bit removed) is
below 8 and not 5, and also when it is 43 or 59; every other tile lets the party move. On the walled city map the tiles 0 to 7
are the wall and gate pieces, 5 is a gate and 24 is open ground, which fits. What tiles 43 and 59 are is not known. The terrain
attribute tables do not follow this rule (open ground has attribute 0, wall pieces 2 or 50), so their meaning is still open.

The routine at `0xF5C0` turns the encounter cell under the party into a fight or an event: it picks an entry from the 20-byte
record of `e000e104.dat` (the buffer at `DS:[0x82BA]`), and an entry with its top bit set is a record number for `encount.dat`
(opened at image offset `0x12C03`, read as 8 bytes at `record * 8`). The record layouts are in `file-formats.md`.

The program's random number routine is at image offset `0xFCA1`. It is a Wichmann-Hill generator (three seeds at
`DS:[0x82BC]`, `DS:[0x82BE]` and `DS:[0x82C0]`, moduli 30269, 30307 and 30323 with the multipliers 171, 172 and 170). Given a
number `n` it returns a value from 0 to `n` inclusive: the sum of the three seeds, each taken modulo `n + 1`, taken modulo
`n + 1` again. A negative argument seeds it from the clock instead.

The gate between map 1 and the walled city is handled by the routine at image offset `0xFB0A`. Stepping onto the gate of the
city (14, 29) puts the party on map 1 at `(x + 9, 1)`, where `x` is its column in the city; stepping onto the gate of map 1 at
(23, 0) puts it into the city at `(x - 9, 28)`. With the party at the gate's column (14 in the city, 23 on map 1) these are
(23, 1) on map 1 and (14, 28) in the city. The map data has the tile 5 (a gate) on both squares.

The fights are a skill and wound system, not hit points alone. The program's text names, among others, injury, serious
injury, bleeding, serious bleeding, morale loss, falling prone, shield strength and skill, weapon skill and weapon damage
(the data group offsets `0x2397` to `0x2BE7` and `0x4E48` to `0x4F4D`). The order of play, the attacker and defender,
the weapon and shield skill rolls and the wounds are done by routines starting around image offset `0xB13F`: it takes the
attacker's and the defender's numbers as the fighter entries of 50 bytes at `DS:0x7C58`, calls helpers at `0xB2DC`,
`0xB345`, `0xB457` and `0xB4AD`, and ends in the text " and hits." (`0xB244`) or " but misses." (`0xB649`). The monster
check at `0xB1D2` reads the monster's record byte at offset 25 (stat byte 4) and treats the value 8 specially. None of
these rolls has been written out yet; a full account needs a longer trace of those helpers.
