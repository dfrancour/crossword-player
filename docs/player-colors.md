# Player colors

Each player in a room has a color, and it's how the others know who did what. This is what it may look like and where, so that a new badge, effect or screen says the same thing as the rest. The values are in `client/base.css` (the player tokens, `--p0` to `--p7`), and `test/players.test.mjs` holds what a test can.

## One color each

A player has one color, in as many shades as it takes to read wherever it goes.

| | Token | It says | It's for |
| --- | --- | --- | --- |
| **Solid** | `--pN` | *who* | A fill: a badge, a partner's flag, a result's bar, a pressed stamp, a solved square on the board and in its picture, an acrostic's answers once solved, the number of the player's own clue. The same in both themes, with white on it. |
| **Line** | `--pN-line` | *who* | Text or a line on the page: a name in the chat, a ring, a partner's outline while they solve and the ring round their flag, a stamp's border and text, a partner's letter as it lands. About the solid in light mode, and lighter in dark. |
| **Tint** | `--pN-tint` | *whose* | A paler fill behind ink, while there's still ink to read over it: the player's own word, a name in the lobby once its player is ready, a wash, a solved square a lit badge isn't for. |
| **Rim** | `--pN-rim` | *who* | The outline round a word on a solved board, over squares of any color, and the ring round a badge. Deeper than the solid in light mode, lighter in dark. |

- Text on a solid is `--player-ink`, white on everyone's. Black on some and white on others looks like a mistake, and black on all of them makes purple lilac: one light enough for black letters is no richer than that. Text on a tint is `--ink`. The line goes on the page or a card, not on a tint, but for the moment a letter takes to land.
- `paint(el, color)` in `client/common.mjs` sets them all on an element, as `--pc`, `--pc-line`, `--pc-tint` and `--pc-rim`. Pass a name for another set: `--own` (a square's solver), `--me` (this player, on the room's `body`).
- Don't mix another with `color-mix()`, `oklch(from …)` or opacity. Every place once mixed its own, and a player had a dozen. If none of these works somewhere, ask whether the place should carry a player's color at all.

## Where everyone is

**A color says who, from the lobby to the finished board. Filled is this player, outlined is anyone else, and the yellow tile is this player's square.**

- While they solve, the player's own word is filled with their tint, and a partner's has an outline in the line's shade. Once it's solved the squares are their solvers', so the player's word has an outline as everyone's does, in the rim, and their square keeps the yellow tile.
- A paused board is in the color of whoever paused, for everyone, until it's turned up again: `--pause-back`, their tint in light mode, and in dark nearly halfway from that to their solid: a whole board of a dark tint is dull and orange's is brown, and nearer the solid pink's is too loud for a rest. What's between its squares as they tip is `--pause-ground`, a step nearer the solid: nearly halfway in light mode, and all the way in dark. So is their own press on it, as their tint wouldn't show, or would be brown. These two and `--linked` are the only shades that are mixed: between two of one player's, or one and a plain square, they can't go to mud. The panel that says who paused is `--quiet`, as it would be in this player's color beside the other's.
- The current clue is in the player's color too, over the board and in the lists, after the solve as well: its number on the solid, its row in the tint.
- The words that go with the current one, as a theme's do, are in a paler version of the same: `--linked`, 45% of the tint on a plain square.
- In a room `body[data-me]` in `client/base.css` makes `--word` the player's tint, `--here` their line and `--here-fill` their solid. Use those for anything that says where the player is, and `--fill` for anything to press. Outside a room they're the site's purple.
- A badge's ring is its player's color, never the page's black or white. On the board it's the outline's it sits on, as the two are one mark. Anywhere else (the bar, the clues, the results) it's the rim, which also tells one badge from the next where they overlap. While they talk it stands off the badge, in the line.

## What isn't in a player's color

- Something of the board that's named, in the chat or the top bar, is a quiet button, whoever names it: it's nobody's. After the solve too.
- A revealed letter is gray, with a dot, and so is the corner that marks a checked one (`--right`): in a color it would look like someone's. Not purple either, as that's the first player's.
- A square nobody solved (revealed, given) is gray, `--nobody`, dark enough for white letters as everyone's color is. While a badge is lit, every square it isn't for is in its solver's tint, and nobody's is `--nobody-tint`.
- **No letter on a finished board is black**, but on the yellow tile. On the squares a lit badge isn't for they stay white, and may be lost: what's lit is what there is to read.

## The eight

In the order players get them: purple, pink, orange, teal, blue, green, indigo, olive. Most rooms are two or three people, so the first three are the ones that look best together on a finished board, with the yellow tile on it: they're a sunset, and the tile is in it.

- **Purple is first**, as it's the site's own: someone alone solves in purple and yellow, as the wordmark is.
- Purple, orange and green, with the yellow tile, is Mardi Gras. So green comes late.
- **Blue is late too.** To many who are color-blind it's the same as this purple, and with the yellow tile it's another newspaper's puzzle.
- Indigo and olive are last, as they're the nearest to others: indigo to blue, olive to green.

Yellow and red are taken: the player's own square, and a wrong letter. Brown reads as a color of last resort.

Each color, in each theme, was picked by eye and then checked:

- White reads on a solid: 70, by APCA. WCAG's ratio is no use for this, as it prefers black letters on this purple, and anyone can see that white reads better.
- A line reads on the page and on a card, and ink on a tint: 4.5:1.
- Any two solids are at least 10 apart, and two lines, and two tints 6 (OKLab distance, times 100). A solid is 10 from the yellow tile and `--nobody`, and, but for purple, from the accent.
- A rim is at least 10 from anyone's solid, and from the page.
- A tint is at least 8 from a plain square and from the yellow tile, as it's the player's own word. A wrong letter and a revealed one read on it: 3:1. A word that goes with it is at least 4.5 from both it and a plain square.

The purple is dfrancour.dev's, as this is one of the same family: the violet of its links in light mode, `#9333ea`. **There's one of it**: the first player's squares, and every button to press (`--fill`), in both themes. As text or a line in dark mode it's that site's link color there, lighter (`--accent`). Any redder it's plum, and any paler it's lilac, and neither is ours.

The hex values in `COLORS` (`core/players.mjs`) are only ids, on the wire and in saved rooms. Nothing draws them, and they never change. To change a color, change its tokens: light once, and dark in both of its blocks.

## In motion

**A square washes in its owner's tint, at full strength. What moves otherwise is a mark: a letter, a ring or an outline in the line's shade.** A solid at part strength over a square turns to mud, worst in dark mode, and letters stop reading on it. Fading in and out is fine; resting or peaking partway isn't.

| Moment | What it does | Where |
| --- | --- | --- |
| Ready, in the lobby | The name fills with their tint, a square at a time, from blank with gray letters. Alone, it's filled throughout. | `.name-sq` |
| Start | Squares come in their tint and drain to plain. The last to land drain faster, so that all are done together. | `scenes.deal` |
| A partner's letter | Lands in the line's shade, settles to ink. On this player's yellow square it's the tile's ink throughout. | `.cell.inked` |
| One player's letter over another's | The new one pushes the old one out of the square, 180 ms: a partner's in the line's shade, this player's in ink. The old one goes in the color it had, and if it's erased, back the way a Backspace does, 130 ms. | `client/shove.mjs` |
| A partner's letter in an acrostic's clues | The same letter, where it's shown again in small squares: it washes in the tint and lands in the line's shade. 900 ms. | `inkCopies` |
| A word fills up | A short wash, 520 ms a square. It happens all the time, and held any longer several at once light up the board. | `washWords` |
| A ping, or a clue named in the chat | A border in the line's shade, struck, and one ring that leaves it, slows and fades: 1200 ms. On a solved board it's in the rim. A crossword's clue has the border alone. Without motion there's only the border, for longer. | `client/lights.mjs` |
| A press on a paused board | A band of tint that passes and clears. It stays whole until near the end of its reach: part of one player's tint over another's is brown. | `scenes.paused` |
| Full, but wrong | The one wash that weakens, with distance, till it dies out: less than a win, on purpose. | `nearMiss` |
| **Solved** | Each square becomes a tile in the **solid**, full strength, its letter in `--player-ink` as it lifts off. It comes and goes through the tint. | `scenes.wave` |
| The replay | Squares fill with their **solid**, white letters landing: the board as it stays. A wrong letter comes and goes in red on a plain square, so not in its typist's color. The finale then takes off the grid's lines and black squares. For Replay they come back first, 260 ms, before the wave sets off. With something over the board, so no finale, they fade, as one picture: 400 ms. A board opened solved is that from the start. | `scenes.replay`, `fade` in `client/fx.mjs` |
| The finale | The yellow of the player's tile spreads over all of it, letters in the tile's ink, then each square is its **solid** again, white on it, for good. Nothing's between the two. The last black square is gone, and the board has had half a second to itself, before a badge fades any of it. | `scenes.finale` |
| Talking | A ring in the line's shade, around a badge or a name. The fill doesn't change. | `.speaking` |
| A press in the lobby, without motion | The same ring, in the square pressed. | `.glow.ring` |

While they solve no square is ever the solid. Solving it is when they first are, and then they stay so.

The scenes are in `client/fx-paint.mjs` and take their colors from `client/fx.mjs`: `.t` is the tint, `.c` the solid, `.l` the line. The washes are `client/glow.mjs`.

## Changing any of it

`npm test` catches a color too faint to read or too like another, dark's two blocks apart, a changed id, a shade mixed on the spot, and black letters coming back to the wave or the replay.

It can't see whether something looks good. For a new effect or color, look at it in light and dark, at full size and partway through, with several players at once. Then compare its speed with the last version's with the CPU slowed 4x, as a phone's: frames a second at Start, while a partner types, while you type, at a pause and at the end.
