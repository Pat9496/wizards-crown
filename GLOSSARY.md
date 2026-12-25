# Wizard's Crown

A browser reimplementation of the game Wizard's Crown that reads the player's own copies of the DOS, Atari ST and C64 versions.

## Language

**Version**:
One of the three original releases of the game: DOS, Atari ST or C64.

**Player's copy**:
The player's own game files, which are never shipped with the project.

**Rules from**:
The Version whose numbers a rule reads when versions differ; defaults to DOS. Monsters and items follow one choice, weapons, armour, spells, skills and spell prices follow another, and both are kept with the Session.
_Avoid_: Ruleset

**Robbery**:
The outcome of a lost dungeon fight in which the Party loses its coins and most of its items and leaves the Dungeon; it can be turned off.
_Avoid_: Looting

**Key menu**:
The on-screen list a controller opens to send the keys the game is waiting for, beside a letter picker and the page controls.
_Avoid_: Command wheel

**Common model**:
The version-neutral data that the rules and screens are written against, so nothing depends on the source Version.

**Character**:
A persistent party member record; the Party holds up to eight.
_Avoid_: Member, party member

**Fighter**:
The battle-time entry for either a Character or a Monster.
_Avoid_: Combatant

**Dungeon**:
One of the twelve 30x30 underground levels, lettered A to L, made of Squares.

**Explore mode**:
Walking a Dungeon's Squares while the Interpreter runs each Square event.

**Square event**:
The routine of the DOS program that runs when the Party enters a Dungeon Square.

**Placement phase**:
The step of an outdoor fight before it begins, in which the Party is placed on the Board.

**Camp**:
The menu for first aid, praying, curing poison and leaving camp.

**Counters**:
The 105 per-Encounter-zone counters kept in the Session.

**Story bytes**:
The 18 quest flags kept in the Session.

**Wounds**:
Injury, serious injury, bleeding and serious bleeding, plus poison, as tracked on a Fighter.

**Party**:
The group of up to eight Characters travelling together.

**Session**:
The saved and loaded game state: the Party, its position, the Counters, the Clock, poison and the Story bytes.

**Monster**:
One of the 76 monster records.
_Avoid_: Creature

**Monster group**:
One of the 81 groups of Monsters that can be met together.
_Avoid_: Creatures, group (alone)

**Encounter table**:
The per-Map mapping from each Cell to a Monster group number; 255 means none.

**Encounter zone**:
A run of Cells sharing the same Monster group number in an Encounter table.
_Avoid_: Zone (alone)

**Encounter**:
The event of the Party meeting a Monster group.
_Avoid_: Encounter (for the table, zone or group)

**Tactical battle**:
The DOS program's own battle code, run in the Interpreter.
_Avoid_: Original battle

**Ported battle**:
The engine's own rewritten battle rules.
_Avoid_: Original battle

**Board**:
The whole battlefield a fight stands on, made of Squares.

**Battle window**:
The 20x10 part of the Board shown on the battle screen.
_Avoid_: Board (for the 20x10 view)

**Interpreter**:
The built-in 8086 emulator and DOS layer that runs the DOS program's code.

**Look**:
An alternative tile and colour set used to repaint a map or the battle screen; each version has one, and Enhanced is a variant of a Look.
_Avoid_: Palette, colours, skin, theme

**Mark**:
The top bit of a map cell, whose meaning is not yet known; distinct from Unexplored.
_Avoid_: Marked square (for Unexplored)

**Map**:
One 30x30 grid of Cells; there are seven, numbered 0 to 6.

**World**:
The outdoor Maps stitched into one grid, together with the Walled city.

**Walled city**:
Map 0, joined to Map 1 by the gate.
_Avoid_: City map

**Cell**:
One position on a Map grid; it holds a Tile and a Mark.
_Avoid_: Square (for Map positions)

**Tile**:
The terrain or picture number held by a Cell.
_Avoid_: Cell (for the number itself)

**Square**:
One position in a Dungeon or on the Board.
_Avoid_: Cell (for Dungeon or Board positions)

**Unexplored**:
The flag on a dungeon square showing the party has not yet seen it; cleared on squares around the party.
_Avoid_: Marked
