# Corners, lines and fills

What a shape says here, so that a new control, list or screen says the same thing as the rest. The values are in `client/style.css` (the tokens at its top). Players' colors have their own page, `docs/player-colors.md`.

## Corners say what a thing is

| | Token | It's for |
| --- | --- | --- |
| **Square** | none | The puzzle's own structure: the board and its frame, the wordmark, a puzzle's small picture, a row under the pointer, the lines on the page. |
| **Soft** | `--soft` (4px) | Anything pressed: buttons, the tools in the player's bar, keys, the clue above the board, today's puzzle and the newest acrostic on the home page, a field typed in. |
| | `--chip` (3px) | A small mark on something soft: a clue's number, a count. |
| | `--float` (6px) | What floats over the page: menus, sheets, dialogs. |
| **Round** | `50%` | People: badges, a partner's flag, an empty seat. And the puzzle's own circled squares. |

- The yellow tile (the player's own square, and the wordmark's first letter) keeps its own corner, a share of the square's size.
- A new thing takes the corner of what it is, not of what's beside it. There is no fourth radius.
- The site's own picture is the wordmark in three rows of three: square, hairlines between its squares, the yellow tile in the first. In a link's preview (`client/preview.png`) it has the board's frame, on the page's color, as a room's grid has in its own. The home-screen icons are the same on black, which is their frame, and only the phone rounds that. The browser tab's has a deeper lavender and wider lines, as at 16 pixels the wordmark's wash out.

## No cards, no outlines, no lift

- Lists and panels are on the page itself: no card behind them, no border around them.
- A control has no outline. It's a fill a little off the page, `--quiet`, and a little darker under the pointer. The one of a few that's chosen is `--raised`, on a `--quiet` track.
- On a menu, sheet or dialog `--quiet` is mixed from that surface, so a control still shows on it in dark mode.
- Nothing on the page has a shadow. `--shadow` is only for what floats over it.
- The accent, purple, is for the one thing to press: Play, Start puzzle. A page has one; the home page has one for each kind of puzzle, until it's started.

## Lines

- A list has one line, under its heading, as a clue list has on the board. Nothing is ruled off between rows or under the last one: the puzzles' pictures tell one row from the next.
- That line, the rows and today's puzzle all hang 8px past the column on both sides, so a row under the pointer fills to the same edges the line has, and pictures, headings and the wordmark keep the column's left edge.
- What ends a row on the right (a date, an arrow, a button's label) ends on the column's right edge.
- Two edges near each other either meet or are clearly apart. An edge a few pixels off another is a mistake.
- A row's focus ring is drawn inside its band, where its fill under the pointer is.

## Words on a page

Labels, buttons and what someone needs to know to use the thing in front of them. No taglines, credits or explaining what works without being explained.

## The easter eggs

`client/eggs.css` has two other looks for the home page, newspaper and blueprint. Each sets the corner tokens to its own and keeps its own lines (a rule over each heading; a dashed box around each list), so a change to the home page's lists or headings needs a look at both.
