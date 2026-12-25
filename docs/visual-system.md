# Corners, lines and fills

What a shape says here, so that a new control, list or screen says the same thing as the rest. The values are in `client/style.css` (the tokens at its top). Players' colors have their own page, `docs/player-colors.md`.

## Corners say what a thing is

| | Token | It's for |
| --- | --- | --- |
| **Square** | none | The puzzle's own structure: the board and its frame, the wordmark, a puzzle's picture, a row or a puzzle under the pointer, the lines on the page. |
| **Soft** | `--soft` (4px) | Anything pressed: buttons, the tools in the player's bar, keys, the clue above the board, a field typed in. |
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
- The accent, purple, is for the one thing to press: Play, Resume, Start puzzle. A page has one; the home page has one for each kind of puzzle, until it's solved. On the results of a solve it also marks a record: its name and its bar, not the score or the time.

## Lines

- **A line goes over a section and under a list's heading.** The home page is sections: a line over each, on the column's edges, as its titles, pictures and the wordmark are. The archive is lists.
- A list has one line, under its heading, as a clue list has on the board. Nothing is ruled off between rows or under the last one: the puzzles' pictures tell one row from the next.
- A list's line and its rows hang 8px past the column on both sides, so a row under the pointer fills to the same edges the line has. So does a puzzle on the home page under the pointer.
- **Titles start on the column's left edge**, whatever their size, with what's known of the puzzle under them. **Its picture ends on the right edge**, on the home page and in every list. So does what else ends a line: an arrow, a file type.
- Two edges near each other either meet or are clearly apart. An edge a few pixels off another is a mistake.
- A row's focus ring is drawn inside its band, where its fill under the pointer is.

## Words on a page

Labels, buttons and what someone needs to know to use the thing in front of them. No taglines, credits or explaining what works without being explained.

They're in sentence case. The one thing in capitals is the stamp of a badge, on the results, which is also the one thing that's crooked.

## The easter eggs

`client/eggs.css` has two other looks for the home page, newspaper and blueprint. Each sets the corner tokens to its own and keeps its own lines (ink over each section; a dashed box around it), so a change to the home page's sections or headings needs a look at both.

Blueprint, and GRIDLINES (`client/eggs.mjs`), also move the sections and the pictures in them onto a grid of the wordmark's squares, so both need a look when those change.
