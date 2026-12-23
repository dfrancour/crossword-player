# Acrostics

Status: the site opens an acrostic file and plays it, since 2026-12. No daily puzzle is one, and what's left is under [Work](#work).

An acrostic is a quotation in a grid, and a list of lettered clues. Each letter of the quotation belongs to one clue's answer, so a letter written in either place is in both. The answers' first letters, in order, spell who wrote it and where.

It's a format of its own here, not a crossword with odd clues: each part of the page is made for how one is solved, which is going round and round the clues, and reading the quotation as it comes. It keeps a crossword's parts only where they serve that.

It suits solving together: there's always another clue to try, any answer helps everywhere in the quotation, and people good at clues and people good at guessing sentences help each other.

Two repositories, joined only by the file:

| | Job |
|---|---|
| `crossword-player` (this one) | opens an acrostic `.ipuz`, from anyone, and plays it |
| `crossbot` | makes them (its `docs/acrostics.md`) |

## Playing one

- **The grid** is the quotation, read row by row. A word runs over the end of a row onto the next, and only a block ends it. Each square has its clue's letter in the corner, and no number.
- **The clues** are gone round again and again, so as many as can be are in view: beside the board, in two columns where there's the width, each filled without regard to the other, with no name over them and in the largest type that shows them all. They're one list, A onwards, each with its answer's squares under it, which show the letters as they stand. A press on one goes there, and only the board's own squares turn the player when pressed again. A letter someone else types comes into them in its player's color, and settles. They never show where an answer's words break: how many words there are is in the clue's own text, as "(3)", when its maker says so.
- **The quotation as text**, as it stands, each word whole whatever row it's on. Where there's room beside the board for all of it with every clue in view (a window of about 1440 × 860 and up), it's under the clues the whole time, and each letter typed into an answer washes in there in its player's color. Then the bar over the board always has a clue: that of the player's square, whichever way they're going. Where there isn't the room, or the chat has it, the quotation takes the clue's place in the bar while the player goes along it: three lines, or as many more as fit under the acrostic without moving anything. It scrolls by whole lines, and the player's square is always in view. Which of the two it is depends on the window alone, so it never changes while someone types.
- A press on a letter of it goes there, along the quotation. On a touch screen the key at the bottom left turns between that and the clue: Quote, Clue. (A crossword has its Rebus key there. A square of an acrostic has one letter.)
- **The acrostic** is a row of squares under the board (two lines of them where one's squares would be small and the board stays about as large), the first letter of each answer, labeled A onwards. It can be typed in like anything else. It doesn't show where the author ends and the title begins. The bar has the clue of the square the player is on in it.
- **Moving.** The player is on an answer, a word of the quotation, or the acrostic. Typing goes along it, and on from one that's full at once: from an answer to the next clue with anything missing, from the acrostic to the first of those, and from a word of the quotation to the next, as a sentence is read. The answer just finished stays lit for a second and a half, on the board and in the quotation under the clues, each letter in the color of whoever typed it, to show where it went. What's typed through letters that are there already is under [Typing](#typing). On the acrostic the board lights only the player's own square. Space, or a press on the same square, turns between the answer and the quotation; from the acrostic it goes to that square's answer. Arrows go to the next square that way on the board; along the acrostic, left and right follow the row. Tab goes through the clues, from the one the player's square is in. While someone types a word of the quotation the list of clues stays where it is: each letter is another clue's.
- **Checking and revealing** take a square, the word the player is on (answer, word of the quotation, or the acrostic) or the puzzle.
- **Other players** are where they are, as in a crossword: a badge on their square and by their clue, and an outline around each run of their answer's squares. Two people on one answer share it run by run: each run is one color, that of whoever is there, and the rest take turns. (Half of each line, as round a word in one piece, can't be made out round a single square.) With more than three others in the room that would be boxes all over the grid, so each is outlined only where they are. Someone on the acrostic is outlined there, in its row.
- **In the chat**, "clue D" is a link to it, as "14A" is in a crossword. A letter by itself isn't.
- **Once it's solved**, the results begin with what it was all for: the quotation as it was written, set to be read, and who wrote it. As the solve is replayed its letters come as they did on the board and in the row, between the punctuation nobody had seen. On a phone it's under the board, the score stays in view below it, and the list comes up to the players for their badges. While the results are up the quotation is nowhere else, and the bar has the clue of the player's square; closed, it's all as it was during play. A badge lit on the board lights its whole words in the quotation too, and its source. Others' outlines are only on their own square then, as the board is a picture. While it's replayed the bar is out of the way, as its letters would be ahead of the board's.
- Answers stay on the server while people solve. That goes for the quotation and its source too.

### Typing

Letters come from two sides, so a word is often half there when it's guessed. Some then type all of it, some stop as soon as it's full, and some type only what's missing. `typeAlong` (`client/nav.mjs`) has one rule for them all, and what follows from it:

- The yellow square is where the next letter goes. It's always the next gap.
- But a letter that's the next of those already there, on the way to that square, is stepped over: it lights up, and nothing changes. On the way are the letters since the last one that went in, to the end of its word, and those before the gap in the word it's in; along the quotation, the full words between too. A clue that's chosen can be typed from its start, and a square that's pressed only from there. Typing can take up the way at the start of any word on it.
- Letters stepped over changed nothing, so they can be read again. Once one doesn't fit, they were for the gaps, and go in, before it.
- A player who goes from one gap to the next in a word without typing the letters between is filling gaps. Nothing is stepped over from there on, till the next word.
- A letter that's there is never typed over, unless Check marked it wrong or the player went to its square. Then typing goes on over those after it, square by square, till a gap or the end of the word. With no gap left on the board a letter that isn't stepped over goes in the yellow square, as in a crossword, so a wrong last letter can be put right.
- If someone else fills the yellow square, its letter can be typed or left out.
- A player starts as if they'd chosen the first clue with a gap, also one who comes late.
- A Check that marks a letter in the player's own word goes to the word's first gap, as if they'd chosen it. Someone else's doesn't move them; typing the word from its start still puts the marked letter right, unless it's the first.
- Backspace takes back the last key, whatever it did: a step, or what went in. After that it's as in a crossword, but it only goes to someone else's letter, and the next press empties it.

`test/typists.mjs` types on made-up boards to say how often a letter ends up in a wrong square, over four words. For whoever types all of every word, never. The rest is what can't be told apart when it's typed:

- The last letter of a full word can also be the first of the next. Whoever stops at full words goes wrong there on about 4 boards in 100, or 5 with someone else typing too, and whoever passes full words of the quotation by, on 1 to 3: the next answer is without its first letter, and has its second in that square.
- A missing letter can be like the one that's there. That's about 17 boards in 100 for whoever types only what's missing. The letter lights up where it was, and the yellow square hasn't moved; typed again, it goes in.
- Whoever goes from gap to gap in one answer may type all of the next, so what's known of them ends with the word. Kept till they moved the cursor, it would make that 17 only 6, but those who do both by turns would go wrong on 70 boards in 100, not 30, and with whole words out of place: 7 letters in the four words, not 2. Nobody loses more than about 2 on average.
- A letter in a word that's wrong, and not marked so, isn't changed by typing the whole word again, but for the one pressed and those up to the next gap. What's typed for it goes in the next gap.

There are no settings for any of this, and no words on the page explaining it.

## In the game

`core/acrostic.mjs` has the rules. A puzzle with `kind: 'acrostic'` has three kinds of word in place of a crossword's two, so rooms, cursors, checks, replays and outlines work on it unchanged:

| `dir` | |
|---|---|
| `down` | an answer: its letter (`num`), clue, and squares anywhere in the grid |
| `across` | a word of the quotation: no letter or clue |
| `acrostic` | the first square of each answer, one word |

Every open square is in one answer and one word of the quotation; the server refuses an acrostic where one isn't.

Where the game means "a word with a clue", it means `down` in an acrostic (`clueWords`). A link's picture has clue A's answer lit, and its title says Acrostic.

The quotation and its source (`core/quotation.mjs`) are kept at the head of the puzzle's `explanation`, on a line of their own, `“…” — source`, or whichever of them the file has. The room already sends that only once it's solved, and they're stored nowhere else.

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
- A row's end doesn't end a word, so a word that ends there needs a block at the start of the next row.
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
| 3 | The player: squares, clues, acrostic row, the quotation, moving, partners, results | `client/` | done |
| 4 | Both together: two people solving the sample in real browsers, a slowed phone against the last deploy, reviews with fresh eyes | | under way |
| 5 | Deploy, and a first solve with friends of a puzzle nobody here has seen | | the owner's call |

Later, once people have enjoyed a few: where they appear on the home page and how often, which also needs `crossbot-puzzles` to take them.
