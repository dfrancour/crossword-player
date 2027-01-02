# Corners, lines, fills and motion

What a shape says here, so that a new control, list or screen says the same thing as the rest. The values are in `client/base.css` (the tokens at its top). Players' colors have their own page, `docs/player-colors.md`.

## Corners say what a thing is

| | Token | It's for |
| --- | --- | --- |
| **Square** | none | The puzzle's own structure: the board, its frame and the outlines on it, the wordmark, a puzzle's picture, a row or a puzzle under the pointer, the lines on the page. Solved or not. |
| **Soft** | `--soft` (4px) | Anything pressed: buttons, the tools in the player's bar, keys, the clue above the board, a field typed in. |
| | `--chip` (3px) | A small mark on something soft: a clue's number, a count. |
| | `--float` (6px) | What floats over the page: menus, sheets, dialogs. |
| **Round** | `50%` | People: badges, a partner's flag, an empty seat. And the puzzle's own circled squares. |

- The yellow tile (the player's own square, and the wordmark's first letter) keeps its own corner, a share of the square's size.
- A new thing takes the corner of what it is, not of what's beside it. There is no other radius.
- The site's own picture is the wordmark in three rows of three, as it is on the page: purple squares, white letters, no frame, the yellow tile in the first. The lines are gaps, so they're whatever is behind it. A link's preview (`client/preview.png`) needs a ground of its own, and has the light page's. So do the home-screen icons, or phones put them on white: Android's have the dark page's, as it may cut them to a circle, and the iPhone's (`client/apple-touch-icon.png`) is the nine squares to its edges, its yellow tile rounded with the phone's corner and without its number, which that corner would cut. The browser tab's has none, wider gaps and no letters, for 16 pixels, and in dark mode the accent's lighter purple, as the solid is lost on a dark tab.
- A paused board is squares turned over, as many as the grid has, in the color of whoever paused, with the board's lines and nothing drawn in them. It has no yellow tile, as that's where a player is. All of it is to play with, so Resume isn't on it: it's the button in the clue's place.

- A grid's frame is black in light mode, as its black squares are. In dark mode it's the color of its white squares, so that it shows only where a black square is at the edge, and closes the grid's shape there. A player's name in squares has the same frame, as it's a piece of a board, and may have a black square too, in a name of two words. The wordmark has none: it's a word on a finished board, and NOT FOUND's black square is the page.

## Solved is in color

A grid is ruled, framed and black and white until it's solved. Then it's its solvers', on the board and in its picture in the lists.

- A square is its solver's color, edge to edge, or gray if nobody solved it. The page is behind them all: it's what shows in the lines and where the black squares were, and there's no frame. The pictures have no lines.
- A puzzle's bars, circles and shaded squares stay, the shading as a darker shade of the square's color.
- An acrostic reads along its rows, so there's a little more of the page between those.
- The player's square is still the yellow tile.
- Every word someone's on is outlined in their color, the player's own too: one line along its edge, darker than the squares on a light page and lighter on a dark one. The ring round a badge on it is the same color. Two people on a word have half of it each.
- A badge lit on it leaves full color only on its own squares. The rest fade to their solvers' tints.

## No cards, no outlines, no lift

- Lists and panels are on the page itself: no card behind them, no border around them.
- A control has no outline. It's a fill a little off the page, `--quiet`, and a little darker under the pointer. The one of a few that's chosen is `--raised`, on a `--quiet` track.
- On a menu, sheet or dialog `--quiet` is mixed from that surface, so a control still shows on it in dark mode.
- Nothing on the page has a shadow. `--shadow` is only for what floats over it.
- Purple is for the one thing to press: Play together, Resume, Start puzzle. As a fill it's `--fill`, one color in both themes with white on it, and as text or a line `--accent`. In a room, what says where the player is takes their own color, not the accent ([player-colors.md](player-colors.md)). A page has one; the home page has one for each kind of puzzle, until it's solved. On the results of a solve it also marks a record: its name and its bar, not the score or the time.

## The page's squares

The home page, the lists (the archives, a day's page, Your puzzles) and About are laid out on the wordmark's squares, down the page as well as across. The squares aren't drawn: GRIDLINES draws them, and finds the page on them already. The game sizes its own squares, to the screen.

- A square and its line, `--sq`, are 40px, and the column is sixteen of them. On a phone it's nine, the wordmark's own, in whole pixels.
- **A section starts and ends on a line**, whatever is in it, with an empty square before the next. Its heading is one square.
- Over a puzzle's big title there's an empty square. Each line of the title is a square, and the top of its capitals is on the line, level with the top of the picture.
- **Below 640px, on the home page, the title has the whole column**, as beside a picture a long word would break. The picture is on the line under it, and what's known of the puzzle and its button share the picture's three squares: the date's capitals are level with its top, and the button, or the last line of text, with its bottom. A solve's score stands on the line two squares down, over its two lines, and stays there if there's only one. A solved puzzle whose room has expired has its button a square under them.
- A big picture is four squares wide, three below 640px. Its button is four at any width, for "Play together" and "Resume offline", and one square high. From 640px a solve's score stands on the picture's bottom edge. An acrostic's picture isn't square, so it ends where it ends.
- Small text is two lines to a square (`--line`). A reader's larger text makes that more, and the page then leaves the squares.
- Over a list's first row there's an empty square too. A row is its picture, two squares each way, then an empty square, then its title, its date and, once there's a room for it, how it went. There's an empty square to the next row too. So every row is three squares, whatever it says, and every picture is on the lines. The list ends where its last picture does.
- Only the home page and About have the wordmark, and About's top is the home page's, to the pixel. **The pages between home and a game have a bar**, as a game has: the archives, a day's page and Your puzzles. In its first square is the way back, from the second on is the page's name, as large as a score (`--t-2xl`), and five squares from the right edge is when it's from: an archive's month, with the months either side, or a puzzle's date and, unfinished, how it's going. It's two squares high, over one line, and from 640px that line is where the home page's first is. The squares under it go down from there. Each further line of a long name is another square. Below 640px when it's from is on a line under the name.
- An archive's bar stays in sight, or on a phone its month does.
- A day's page has its picture on the left, where its board will be: ten squares wide, eight below 720px, and the whole column on a phone. It's whole squares high, whatever its shape. What there is to press starts where the date does, level with the picture's top, or on a phone is under the picture and as wide. Solved, its score and who solved it are there instead. If it couldn't be opened, why is under the button. Who made it is half a square under that. Under it all, in a section of their own, two squares high, are the puzzles before and after it, each on its own side and facing out: an arrow on the column's edge, and half a square in from it a title, with its date under it.
- About opens under the wordmark's line from the home page's top: in the clue's place is the page's name, and an × is where "About ›" was. Under that it's sections too, and each one's name is as large as a puzzle's title. What it says starts at the middle of the column, level with the top of the name's capitals, or below 672px is under it. A paragraph is up to two lines, which is a square, and has half of one after it. So a section has an even number of them, or its last has two squares to itself, and a longer one is cut or split. A link there is ink on a line of the accent, and under the pointer it's filled as the player's word is on the board. The name of who made a puzzle, large on the home page and on a day's page, goes to their section here. It looks like the rest of its line, and like these links only under the pointer. The author's site has a section of its own, its avatar a square large.
- A new part of these pages takes whole squares, or halves within a section. `test/home.browser.mjs` checks them, in every state a puzzle can be in.

## Lines

- **A line goes over a section**, on the column's edges, as its titles, pictures and the wordmark are. The home page and Your puzzles are sections. An archive is one list, and has only its bar's line.
- Nothing is ruled off between a list's rows or under the last one: the puzzles' pictures tell one row from the next.
- On these pages every line is as long as the column. A list's rows hang 8px past it on both sides, so that the fill of one under the pointer isn't flush with its picture. So does a puzzle's on the home page.
- **On the home page a big title starts on the column's left edge**, with what's known of the puzzle under it, **and its picture ends on the right edge**. In a list, and on a day's page, it's the picture that starts on the left edge, as it would be too far from a short title on the right, and a list's titles share an edge three squares in. What ends a line ends on the right edge: an arrow, a file type, the × that takes a puzzle off a list.
- Two edges near each other either meet or are clearly apart. An edge a few pixels off another is a mistake.
- A row's focus ring is drawn inside its band, where its fill under the pointer is.

## Words on a page

Labels, buttons and what someone needs to know to use the thing in front of them. No taglines, credits or explaining what works without being explained. About (`/about`) is where the rest goes, in short plain sentences: solving together first, then where the puzzles come from, what the site keeps, and who makes it.

A puzzle in a list, or large on the home page, says at most three things: its title; its date and whose it is; and how it went, which is one phrase, "Solved in 25:40 with Ana" after its score or "12:34 so far with Ana". What its picture shows isn't said too: how far along it is, or how many letters an acrostic has. Nor is what's in the room for whoever goes there: what was revealed, and when. A new fact has to replace one. Large on the home page, whoever solved it is named with a small square of their color, as that's what the picture is in.

**A title is whole, or it isn't there.** In a list a long one takes a second line, or a third. In a game it's in the top bar where there's room beside the clock. Below 640px that's only until the puzzle starts, and then it has a line of its own whenever nobody is playing: over who paused it, and over the results. Under it are its date and whose it is, and its size only when that isn't the usual one. The daily puzzles say they're Crossbot's everywhere, though it's on every row: who made a puzzle is said where the puzzle is. In a list, and large on the home page, that takes the place of its kind and its size, which its picture shows, so the line is one line on any phone. Only a large one's name is a link: a row's would be too small to press apart from the row, and a press by mistake would leave a game.

**What takes the clue's place is set as a clue is**, in its size and with no fill of its own: who paused, and what a pressed badge was for. It starts at the board's edge. Where a phone's results have that place, the badge's words are in its player's row, under the badge, so that nothing is covered.

**The wordmark has a clue**, "1A Talked and talked", as the name is an odd word. It's what a clue is in the game's lists, and lit as the current one is there while someone's in the wordmark: beside it, a square high as its fill has no frame, or below 676px in the square under it. It's the one thing on the page that says what the name means, and it says no more than a clue does. At its end, where what this is comes to mind, is the way to About, set as an archive's is. It's only there while the clue is the wordmark's own: another may need the whole line. The words asked for in its place, once someone's in there, are under [The easter eggs](#the-easter-eggs).

**Nor is a name cut short.** Everyone is named if there's the width, or else the first and how many others, "with Alexandra and 2 others", or else only how many.

They're in sentence case. The one thing in capitals is the stamp of a badge, on the results, which is also the one thing that's crooked.

## Motion

It's all under `prefers-reduced-motion: no-preference`, but for a control's own answer: its color, a switch's knob, a chevron that turns.

| Token | It's for |
| --- | --- |
| `--press` (150ms) | A control answering: its fill or its color, under the pointer or pressed. |
| `--follow` (140ms) | A partner's badge and outline going after them. |
| `--ease` | Something coming in and settling: a letter, a clue, a section of the home page, the tile on its way. |
| `--spring` | The same with a bounce, for people and for scores. |

Any other time is its part's own, set against what goes on around it. Some are in a script as well, which waits for them.

## Widths

| | What changes |
| --- | --- |
| 360px | Below, a list's titles, and what's known of a big puzzle, are a little smaller. |
| 480px | Below, the pages' column is nine squares, not sixteen. |
| **560px** | Below is a phone: the top bar is two lines in the lobby, sheets come up from the bottom, the lobby is the whole screen. |
| **640px** | Below, a title has a line of its own: over its picture on the home page, over when it's from in a bar, over the board in a room. |
| 672px | Below, what About says is under each name, not beside it. |
| 676px | From here the wordmark's clue is beside it. |
| 720px | Below, a day's picture is eight squares, not ten. |
| 760px | From here the tools have their names, not only icons. |
| **900px** | From here the clue lists are beside the board. Below, the clue is under it. |
| 1000px | From here a notice is as wide as its words. |
| **1200px** | From here there are two clue lists side by side, not one over the other. |

And by height: over 600px a phone's clue sits on the keys; to 720px its keys are shorter; to 700px an acrostic's results are tighter; to 500px, on its side, the board is on the left and the rest on the right. From 501px, at 900px wide, the results are larger, beside the board.

A new rule takes one of these, not one near it. Media queries can't read a token, so some are written again in scripts, and go with them: 560px in `menus.mjs`, 900px in `game.js`, `chat.mjs` and `results.mjs`, 1200px in `results.mjs`.

## What's over what

Only what's over the whole page is here. A part's own layers, as the board's, are 1 to 5 (the wordmark's to 11), within it.

| `z-index` | |
| --- | --- |
| 5 | An archive's bar, as its list scrolls under; over it, at 6, what's under a phone's notch |
| 10 | Where a file can be dropped |
| 20 | Squares on their way from the lobby to the board |
| 30 | Menus |
| 35 | The shade behind a sheet |
| 39 | What keeps presses off the page while an easter egg plays |
| 40 | Sheets, and a call's bar outside its room |
| 44 | Writing a name |
| 45 | The shade behind a dialog; the top bar while a name is written |
| 50 | Dialogs |
| 55 | The end of a solve, drawn over everything |
| 60 | A notice; a page that isn't there. Easter eggs that darken the page are here and up |
| 61 | A call's bar on a page that isn't there |

## The easter eggs

They're let out a step at a time:

1. **At rest**, the wordmark is the site's name with its own clue, and nothing on the page says there's more to it.
2. **Gone into**, before any egg is found, its squares clear and the clue is CROSSWORD's. Left, it's PALAVERED again.
3. **From the first one found**, going in leaves the letters and the clue as they are, and the clue ends in a chevron while someone's there. It opens those found, each to play again, and after them **Get a clue** and how many there are. How many there are in all is only said when that's all of them.
4. **Get a clue** closes them and does what going in did at first, for the next word. One left unanswered is what it gives again; pressed while that's still up, it goes on to the one after, and those passed over come round at the end.

This browser keeps the words found and the last clue given (`xw.wordmark`). The order, in `client/eggs.mjs`, goes from quick clues to ones that take more, with the largest eggs spread through it and the hardest word last.

**A word found is an emblem**: its nine letters in three rows of three, as the site's own picture is the wordmark, each square in a color of its word's own. A letter is half a square, and an emblem starts on every other line, across and down, so eight are in a row on a wide screen and four on a phone. The way to the next is set as a row in a list, its picture an emblem yet to be filled: the pale squares of a word on the board, and the yellow tile in the first. The colors are the players' solids and the tile's yellow, and a few more (`.emblem`, `client/pages.css`), the same in both themes.

None of them points to another. WATERFALL has something behind it, for whoever parts the water to look. It's never needed: missed, the egg just ends, and it goes on a while longer for whoever is still looking about, or until Escape (`stage.linger`). In SPOTLIGHT the wordmark's tile gets away as the lights go down. Found and held in the light, it takes a bow; if not, it's caught out when they come up. Either way it goes home.

How they're made is in `docs/wordmark.md`.

Two of them are other looks for the home page, `newspaper.css` and `blueprint.css` in `client/eggs/`. Each sets the corner tokens to its own and keeps its own lines (ink over each section; a dashed box around it), so a change to the home page's sections or headings needs a look at both. Each is in one ink, so the players' colors in the pictures and by the names are strengths of it (`look.css`).

BLUEPRINT and GRIDLINES rule the page's squares, so anything off them shows.

WOODBLOCK prints the page as it's laid out: its text, its lines, its icons, the puzzles' pictures, whoever solved them and the filled buttons, each read off the page by `carvePage`. Something of another kind on the home page is left out of the print until it's added there.

AMBERGRIS makes its whale from the same letters and the pictures' squares (`plankton`). Lines, icons and buttons aren't in it: they go when the water comes up, and are back with the page.

CATAMARAN is Tamil: the word is *kattumaram*, “tied wood”. Its raft is after the three-log one in T. R. Menon’s survey (FAO, BOBP/WP/2, 1980), widened to carry the letters. Its wake draws a sikku kolam, a closed line round every dot (`KOLAMS`), in white with a border of brick-red kaavi; one drawn on the sea is made up here. The water comes and goes as a tide, never a surge: that coast lost thousands to the tsunami of 26 December 2004.
