# Player colors

Each player in a room has a color, and it's how the others know who did what. This is what it may look like and where, so that a new badge, effect or screen says the same thing as the rest. The values are in `client/style.css` (the player tokens, `--p0` to `--p7`), and `test/players.test.mjs` holds what a test can.

## Two colors each

| | Token | It says | It's for |
| --- | --- | --- | --- |
| **Solid** | `--pN` | *who* | A mark: a badge, a partner's flag, a name in the chat, a ring, an outline, a result's bar, a stamp's border and text. |
| **Tint** | `--pN-tint` | *whose* | A fill behind ink: a name in the lobby once its player is ready, a solved square, the clue card once solved, a pressed stamp, a list's small picture of a solved grid. |

- Text on a solid is `--player-ink`. Text on a tint is `--ink`. The solid as text goes on the page or a card, not on a tint, but for the moment a letter takes to land.
- `paint(el, color)` in `client/common.mjs` sets both on an element, as `--pc` and `--pc-tint`. Pass a name for another pair: `--me` (this player, once solved), `--own` (a square's solver).
- Don't mix a third shade with `color-mix()` or opacity. Every place once mixed its own, and a player had a dozen. If neither color works somewhere, ask whether the place should carry a player's color at all.

The one mix: in dark mode the outline around a partner's word is at 72% while the room is solving (`--peer-line`), since up to seven at full strength outshine the grid. It's at full strength in light mode and once solved.

## What isn't in a player's color

- A clue named in the chat is a purple button, whoever names it: it's a link. After the solve too.
- The player's own word is lavender and their square yellow while they solve. Only once it's solved do the clue card and their marks take their color.
- The word that crosses the current one, after the solve, is neutral.
- A square nobody solved (revealed, given) is gray in an effect and plain at rest.

## The eight

In the order players get them: blue, orange, green, pink, cyan, wine (blush in dark mode), lime, indigo. The most distinct come first, as most rooms are two or three people.

Purple, yellow and red are taken: the accent and the player's own word, their own square, and a wrong letter. Brown reads as a color of last resort, and went.

Each color, in each theme, was picked by eye and then checked:

- A solid reads as text on the page and on a card, and `--player-ink` reads on it: 4.5:1.
- Ink reads on a tint: 4.5:1.
- Any two solids are at least 10 apart, and two tints 6 (OKLab distance, times 100). A tint is at least 5 from the lavender of the player's own word.

Wine and pink are the closest to the eye in light mode. Wine's tint is darker than the rest, and leans away from red, so that it looks like neither pink nor a wrong letter. Change it with both beside it.

The hex values in `COLORS` (`core/room.mjs`) are only ids, on the wire and in saved rooms. Nothing draws them, and they never change. To change a color, change its tokens: light once, and dark in both of its blocks.

## In motion

**A square washes in its owner's tint, at full strength. The solid moves only as a mark: a letter, a ring, an outline, a thrown tile.** A solid at part strength over a square turns to mud, worst in dark mode, and letters stop reading on it. Fading in and out is fine; resting or peaking partway isn't.

| Moment | What it does | Where |
| --- | --- | --- |
| Ready, in the lobby | The name fills with their tint, a square at a time, from blank with gray letters. Alone, it's filled throughout. | `.name-sq` |
| Start | Squares come in their tint and drain to plain. The last to land drain faster, so that all are done together. | `scenes.deal` |
| A partner's letter | Lands in the solid, settles to ink. On this player's yellow square it's the tile's ink throughout. | `.cell.inked` |
| A letter in an acrostic's clues and quotation | The same letter, where it's shown again in small squares: it washes in the tint, and a partner's lands in the solid. This player's own washes only in the quotation, where they aren't looking as they type. 900 ms. | `inkCopies` |
| A word fills up | A short wash, 520 ms a square. It happens all the time, and held any longer several at once light up the board. | `washWords` |
| A clue named in the chat | The same wash, held, 1100 ms a square: it's there to point. | `glowWord` |
| A press on a paused board | A band of tint that passes and clears. It stays whole until near the end of its reach: part of a tint over the purple backs is brown. | `scenes.paused` |
| Full, but wrong | The one wash that weakens, with distance, till it dies out: less than a win, on purpose. | `nearMiss` |
| **Solved** | Each square becomes a tile in the **solid**, full strength, its letter in `--player-ink` as it lifts off. It comes and goes through the tint. | `scenes.wave` |
| The replay | Squares fill with their tint, letters landing as a partner's do. A wrong letter comes and goes in red on a plain square, so not in its typist's color. Pressing Replay starts from the colored board, not a plain one. | `scenes.replay` |
| Talking | A solid ring, around a badge or a name. The fill doesn't change. | `.speaking` |
| A press in the lobby, without motion | A solid ring in the square pressed. | `.glow.ring` |

Solving is the only time a whole square is the solid. That's what makes it the big one, so nothing else gets it.

The scenes are in `client/fx-paint.mjs` and take their colors from `client/fx.mjs`: `.t` is the tint, `.c` the solid. The washes are `client/glow.mjs`.

## Changing any of it

`npm test` catches a color too faint to read or too like another, dark's two blocks apart, a changed id, a shade mixed on the spot, a wash that isn't the tint, and the solid turning up in the replay or leaving the wave.

It can't see whether something looks good. For a new effect or color, look at it in light and dark, at full size and partway through, with several players at once. Then compare its speed with the last version's with the CPU slowed 4x, as a phone's: frames a second at Start, while a partner types, while you type, at a pause and at the end.
