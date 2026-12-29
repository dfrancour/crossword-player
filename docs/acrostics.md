# Acrostics

Status: the site opens an acrostic file and plays it, since 2026-12. A day can have one beside its crossword ([daily-puzzles.md](daily-puzzles.md#a-days-acrostic)); none is published yet. What's left is under [Work](#work).

An acrostic is a quotation in a grid, and a list of lettered clues. Each letter of the quotation belongs to one clue's answer, so a letter written in either place is in both. The answers' first letters, in order, spell who wrote it and where.

It's a format of its own here, not a crossword with odd clues: each part of the page is made for how one is solved, which is going round and round the clues, and reading the quotation as it comes. It keeps a crossword's parts only where they serve that.

It suits solving together: there's always another clue to try, any answer helps everywhere in the quotation, and people good at clues and people good at guessing sentences help each other.

Two repositories, joined only by the file:

| | Job |
|---|---|
| `crossword-player` (this one) | opens an acrostic `.ipuz`, from anyone, and plays it |
| `crossbot` | makes them (its `docs/acrostics.md`) |

## Playing one

- **The grid** is the quotation, read row by row. A word runs over the end of a row onto the next, and a block ends it, but for the one an apostrophe is in: DON’T is one word, lit, outlined, typed and checked as one, though its apostrophe has a square between the N and the T. So are MOTHER-IN-LAW, A.M., [T]he, cat(s) and 1,000. A dash or a slash is between two words, and so is a hyphen with a space by it. Each square has its clue's letter in the corner, and no number.
- **Its punctuation** is on the board from the start, so that it reads as a sentence: each mark in the black square beside its word, on the same row, after the word or, for an opening one, before it. An apostrophe inside a word, a hyphen or a dash is in the middle of its square. A mark without such a square isn't shown: one at the end of a row, before the first word, or in a word with no square for its apostrophe. Marks between the same two words share their square, and are smaller the more there are, with a long dash drawn short. Past six or so, more than sentences have, the opening ones farthest from their word are left out. They're hidden in the lobby and at a pause, come with the black squares as the board is dealt, and stay where they are while the solve's letters lift off and come again. A partner's badge can cover one for as long as it's there. A screen reader says those on either side of the player's word: "A word of the quotation, comma after." One in the word is said by its place: "apostrophe after square 3."
- **The clues** are gone round again and again, so as many as can be are in view: beside the board, in two columns, each filled without regard to the other, or in one where the window hasn't the width or most answers would break onto a second line in two, with no name over them and in the largest type that shows them all with each answer's squares on one line. They're one list, A onwards, each with its answer's squares under it, which show the letters as they stand. Those are never under 24 px, as they're pressed one by one: a clue less in view costs less than a press that misses. A letter someone else types comes into them in its player's color, and settles. They never show where an answer's words break: how many words there are is in the clue's own text, as "(3)", when its maker says so.
- **The board** is where the quotation is read, so it's as large as the height allows, and gives up only a few pixels a square where that makes room for a second column of clues. Its size never jumps as a window is resized.
- **The bar** over the board has the clue of the player's square, whichever way they're going, over its answer in large squares. They're always in the same place, however long the clue.
- **Three places to type**: the board, a clue (in the list or the bar) and the acrostic's row. Where the player presses says which, wherever they were before: a tile of the board is for its word of the quotation, a clue or one of its squares for that answer, a square of the row for the row. Pressing again changes nothing. A clue is entered at its first gap, but the clue of the player's own square keeps them in that square, as Space does, so they can turn to it and back. Only the place typed in is lit in full, with the yellow tile in it, the same one a crossword has. In the other two the same square has the tile's outline, and on the board the answer's squares are pale. In the list, the clue typed in is the bar's over again: its squares are lit and its letter is on the player's solid color. The clue of a square typed in elsewhere has its letter on the pale one, and its squares plain. The row, when it's typed along, is lit from end to end and framed in the same color.
- On a touch screen the key at the bottom left turns between the quotation and the clue: Quote, Clue. (A crossword has its Rebus key there. A square of an acrostic has one letter.)
- **The acrostic** is a row of squares under the board (two lines of them where one's squares would be small and the board stays about as large), the first letter of each answer, labeled A onwards. It doesn't show where the author ends and the title begins. The bar has the clue of the square the player is on in it.
- **Moving.** The player is on an answer, a word of the quotation, or the acrostic. They start at the first clue with a gap, when they come late or come back too. Typing is a crossword's, by the same code: a letter goes in the yellow square, which goes on to the next gap past what's there, so only what's missing is typed. From one that's full it goes on at once: from an answer to the next clue with anything missing, from the acrostic to the first of those, and from a word of the quotation to the next, as a sentence is read. The answer just finished stays lit for a second and a half, on the board, each letter in the color of whoever typed it, to show where it went. Space turns between the answer and the quotation; from the acrostic it goes to that square's answer. Arrows go by the place. On the board they go to the next square that way, and left and right go on over the end of a row, as the quotation is read. By a clue, left and right go along the answer and over its ends into the clue beside it, and up and down to the clue before and after, at its first gap. Along the acrostic, left and right follow the row, and up and down go onto the board. Tab and Enter go by the place too, and so do the bar's arrows: from a word of the quotation to the next one with a gap, from an answer to the next clue with one, and from the acrostic to the next after its square's own. While someone types along the quotation or goes through its words, the list of clues stays where it is: each letter is another clue's.
- **Checking and revealing** take a square, the word the player is on (answer, word of the quotation, or the acrostic) or the puzzle.
- **Other players** are where they are, as in a crossword: a badge on their square and before their clue's letter, one under another, and an outline around each run of their answer's squares. Two people on one answer share it run by run: each run is one color, that of whoever is there, and the rest take turns. (Half of each line, as round a word in one piece, can't be made out round a single square.) With more than three others in the room that would be boxes all over the grid, so each is outlined only where they are. Someone on the acrostic is outlined there, in its row.
- **A ping** of a clue lights the clue, in the list and in the bar of whoever is on it, and none of its squares, which are all over the board. Where the clue isn't in view, as on a phone, the notice that says so is lit instead. A word of the quotation and the acrostic are lit where they are.
- **In the chat**, "#D" is a chip that goes to the clue, as "#14A" is in a crossword. A letter by itself isn't. On a word of the quotation, or along the acrostic, the clue it offers to write is the square's own.
- **Once it's solved**, the results begin with what it was all for: the quotation as it was written, set to be read, and who wrote it. As the solve is replayed its letters come as they did on the board and in the row, between the punctuation. On a phone it's under the board, the score stays in view below it, and the list comes up to the players for their badges. The bar has the clue of the player's square, as it does during play. Each answer in the list and the bar is a strip in its solvers' colors, as the words on the board are. A badge lit on the board lights its whole words in the quotation too, and its source. The player's own answer is outlined run by run then, and others only where they are. While it's replayed the bar is out of the way, as its letters would be ahead of the board's.
- Answers stay on the server while people solve. That goes for the quotation and its source too, but for its punctuation.

There are no settings for any of this, and no words on the page explaining it.

## In the game

`core/acrostic.mjs` has the rules. A puzzle with `kind: 'acrostic'` has three kinds of word in place of a crossword's two, so rooms, cursors, checks, replays and outlines work on it unchanged:

| `dir` | |
|---|---|
| `down` | an answer: its letter (`num`), clue, and squares anywhere in the grid |
| `across` | a word of the quotation, between two blocks: no letter or clue |
| `acrostic` | the first square of each answer, one word |

Every open square is in one answer and one word of the quotation; the server refuses an acrostic where one isn't.

Where the game means "a word with a clue", it means `down` in an acrostic (`clueWords`). A link's picture has clue A's answer lit, and its title says Acrostic.

The quotation and its source (`core/quotation.mjs`) are kept at the head of the puzzle's `explanation`, on a line of their own, `“…” — source`, or whichever of them the file has. The room already sends that only once it's solved, and they're stored nowhere else. A quotation that's in quotation marks from end to end is kept in the one pair, and the puzzle has `quoted: true`, so that the grid's squares for them have them. Players aren't sent that. Rooms opened before there was a `quoted` don't show those two.

The punctuation is worked out from there whenever the puzzle is sent (`punctuationOf`), so rooms have nothing more to store, and those already open have it too. It's in `punctuation`, a list of black squares and the marks in each: `after` the word before it, `before` the word after it, or in the `middle`. What a player can learn from it is only that:

- It's there only if the quotation spells the grid, letter for letter, with æ and œ as the two letters they are in the grid. If not, or if the file has none, there's no such field, and nothing says which.
- Only signs on a fixed list are sent. Anything else between the letters is left out: `&` and `$` stand for words, and a word in another alphabet has no squares.
- A mark that isn't shown isn't sent either. All that tells of one is that the two sides of a word with one inside it are sent as one word.

An apostrophe with a square of its own makes two words of the grid, DON and T, and they're stored so. The room and the page both play them as one (`wordsOf`, from the quotation too, so in rooms already open as well): what's lit, typing, Tab, a check, and the badges. Any mark written inside a word or a number counts (`INSIDE`, `IN_NUMBER`). A quotation that doesn't spell the grid has only the grid's words. The picture in a room's link has no punctuation: its squares are too small there to read it.

The score needs a par. Nobody has solved one yet, so it's a guess: 10 seconds a square, about half an hour for 190 letters. Set it from the first real solves. An acrostic's difficulty, if the file gives one, doesn't change it yet. Its records are kept apart from crosswords': a finished solve says `kind: 'acrostic'` for that, and a room's summary says its kind.

Badges are its own (`core/acrostic-badges.mjs`). A crossword's don't fit: the answers are all about as long and one person fills most of them (Marquee), a corner's letters belong to clues from all over (corner), and an answer's last square is often filled from the quotation by someone who never saw the clue (Assist). These are for the ways there are into an acrostic, and for what one person's letters do for another. A player gets at most one, the first here that they earned; a game gives each to one player at most, whoever did it best of those with nothing better. None in a solo game.

| | For | Says |
|---|---|---|
| **Byline** | 5 letters or more of the acrostic, typed right along its row in one go, with a third of it still empty. The name is enough: it needn't be the title too | Got 7 letters of the acrostic with 5 of its 19 filled in |
| **Read ahead** | the longest run read along the quotation in one go: 3 words and 15 letters or more, with two thirds of it empty when they began | Read 5 words ahead of the clues with 3 of 24 letters filled in |
| **Cold open** | an answer of 7 letters or more typed from its clue with none of its squares filled, once a third of the grid was. As a solve begins every clue is like that; by then everyone has looked at it and left it | Got clue K with 79 squares filled in, none of them its own |
| **Breakthrough** | the first 4 letters or more after the solve's longest quiet, if that was two minutes and a tenth of the solve, and if the board then moved: 15 letters by anyone in two minutes, or all that were left | Broke a 4-minute lull with clue K, and 17 more squares followed |
| **Domino** | an answer whose letters were the first in 2 or more of the quotation's words, of 3 letters or more, that others then began on and finished by reading, all in a minute and a half | Opened up 2 empty words with clue K |

They come from the room's `history`, which says who typed each letter, when, and whether they were going along an answer, the quotation or the acrostic. "In one go" is with no more than 30 seconds between letters. A room without the whole of its history has no badges. A letter counts for whoever first typed it right, and a revealed one for nobody.

The numbers are guesses, set on made-up solves (`test/acrostic-games.mjs`): four in five of those have a badge, most of them one, and none is in half of them. Set them from the first real ones. How a word was got can't be seen, only that it was empty, had an answer's letters, and was then read.

Daily puzzles are crosswords: the Worker refuses to open an acrostic as one.

## The file

An ipuz v2 acrostic, as [libipuz](https://libipuz.org/ipuz-spec.html) and GNOME Crosswords write them. This is what Crossbot makes and what a room's download gives; `test/acrostic-sample.ipuz` is one.

| Field | |
|---|---|
| `kind` | `["http://ipuz.org/acrostic#1"]` |
| `dimensions`, `puzzle`, `solution` | the quotation's grid. `#` is a block. A `puzzle` cell is the square's number in the quotation and its clue's letter: `"12B"` |
| `clues` | `{ "Clues": [{ "label": "A", "clue": "…", "cells": [[column, row], …] }] }`, `cells` in the answer's order, counted from 0. Beside them, as libipuz writes it for other apps, `"Zones:Quote": [{ "clue": "[QUOTE]", "cells": […] }]`, every square in reading order |
| `org.libipuz:quote` | the quotation as written |
| `org.libipuz:source` | what the first letters spell, as written: `Mark Twain, Roughing It` |
| `title`, `author`, `copyright`, `notes`, `explanation`, `difficulty`, `date` | as in a crossword. A download has the difficulty but not the date, which rooms don't keep |

- Every open square is in one answer. The last row is filled out with blocks.
- A row's end doesn't end a word, so a word that ends there needs a block at the start of the next row. Punctuation after such a word isn't shown. For an apostrophe to be, its word needs a block there: `DON#T`. An opening mark needs one before its word, on the same row, as at the head of the grid for a quotation that starts with one.
- Files from elsewhere differ: a list named `Clues:Clues`, no `[QUOTE]` or one among the clues, cells with only a number or only a letter, squares counted from 1, no quote or source. The reader takes them all. Clues can also come without letters: they get the one in their squares, or the next in the alphabet.
- Where squares are counted from is whichever of 0 and 1 puts more of the clues' squares on open ones, and on ones with their clue's letter.
- A file whose clues don't say their squares can't be played, nor one whose answers leave a square out or share one. A file tagged as both an acrostic and a crossword is read as an acrostic. One with more than one letter in a square is refused.
- A download has the quote and source when the explanation starts with them for certain: the quotation spells the grid or, without one, the source spells the acrostic. Otherwise that line stays in the `explanation`. It opens as the same puzzle either way.

## Work

Each piece lands on `main` whole, with its tests. The reader lands last, or with the page, so the site never opens an acrostic it can't show.

| | What | Where | Status |
|---|---|---|---|
| 1 | The kind, its words and their rules, `dir` in rooms | `core/acrostic.mjs`, `format.mjs`, `grid.mjs`, `room.mjs` | done |
| 2 | Reading and writing the file; badges, par and records; the link's picture; errors | `core/`, `worker/` | done |
| 3 | The player: squares, clues, acrostic row, moving, partners, results | `client/` | done |
| 4 | Both together: two people solving the sample in real browsers, a slowed phone against the last deploy, reviews with fresh eyes | | done |
| 5 | Deploy, and a first solve with friends of a puzzle nobody here has seen | | the owner's call |

Later, once people have enjoyed a few: where they appear on the home page and how often, which also needs `crossbot-puzzles` to take them.
