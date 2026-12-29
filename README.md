# Palavered

Solve a crossword together in real time. Play the daily puzzle, or open a `.puz` or `.ipuz` file, then share the room's link, and up to eight people fill in the same grid.

Live at [palavered.com](https://palavered.com).

## Layout

| Path | What's there |
|---|---|
| `client/` | The home page, the archives of daily crosswords (`crosswords.html`) and acrostics (`acrostics.html`), one day's puzzle (`day.html`), the player, and a page for paths that aren't anything (`404.html`); the link-preview image (`preview.png`) and home-screen icons (`manifest.webmanifest`). `llms.txt` tells AI agents how to use the site: see [AI agents](#ai-agents). The browser reads a `.puz` or `.ipuz` file that's opened (`core/read-puz.mjs`, `core/read-ipuz.mjs`) and sends the puzzle to the server. `common.mjs` holds what the browser remembers, including its list of rooms; `daily.mjs` lists the daily puzzles and opens them; `call.mjs` keeps this browser's voice call (`voice.mjs` has its audio) and `visit.mjs` goes from page to page without ending it; `wordmark.mjs` is the wordmark on the home page, to type in, and `eggs/` the words that do something there (`docs/wordmark.md`); `report.mjs` sends errors the page doesn't catch to the server; `moved.mjs`, with `move.html` and `move.mjs`, brings what a browser kept at the site's old address; `rows.mjs` draws the lists' rows and `thumb.mjs` their small pictures of a grid; `trip.mjs` and, in a room, `arrive.mjs` grow that picture into the board and back. `game.js` is the player: see [The player](#the-player). The typeface, Schibsted Grotesk, is served from here too (`schibsted-grotesk*.woff2`, under the SIL Open Font License). |
| `core/` | The puzzle format and its validator (`format.mjs`), the grid rules both sides use (`grid.mjs`), what an acrostic's words are (`acrostic.mjs`), its quotation and where its punctuation goes (`quotation.mjs`), the game rules (`room.mjs`), what the pages need of them too (`players.mjs`: the players' colors and names, and the limits), who's in a voice call (`call.mjs`), the `.puz` and `.ipuz` readers (`read-puz.mjs`, `read-ipuz.mjs`) and the writer for downloads (`ipuz.mjs`), the daily puzzles' dates and index (`daily.mjs`), the messages a room's and a call's WebSockets carry, as types only (`protocol.mjs`), and what an error report may say (`redact.mjs`). No dependencies. The browser loads these too, from `/core/`. |
| `worker/` | A Cloudflare Worker that serves the client and creates rooms, plus one Durable Object per room that holds the puzzle and the solve and relays edits, cursors and chat over WebSockets, and one per voice call (`call-object.mjs`). `Daily` (`daily.mjs`) keeps a copy of the daily puzzles; `Quota` counts new rooms. `grid-image.mjs` draws the picture in a room's link preview. |
| `test/` | Unit tests for `core/`, the file readers and moving around the grid (`client/nav.mjs`) and typing in it (`client/cursor.mjs`), the lobby's crossword of names (`client/names.mjs`), the squares a name is written in (`client/nameplate.mjs`) and the paused board's message (`client/pause.mjs`), the clues named in a chat message (`client/refs.mjs`), the player's edits waiting for the room (`client/edits.mjs`, against the real room), what a check says to a screen reader (`client/marks.mjs`, the same way), an end-to-end test of the Worker under `wrangler dev`, browser tests of the board (`board.browser.mjs`), acrostics (`acrostic.browser.mjs`, `acrostic-places.browser.mjs` for pressing and going along their three places, `acrostic-layout.browser.mjs` for where their parts go in each window, and `acrostic-punctuation.browser.mjs`), names (`names.browser.mjs`), the home page's sections and a day's page (`home.browser.mjs`), what a browser kept at the old address (`moved.browser.mjs`) and voice chat (`voice.browser.mjs`, and `call.browser.mjs` and `call-edges.browser.mjs` for a call going from page to page), the players' colors (`docs/player-colors.md`), the redaction of error reports (`core/redact.mjs`), that each page preloads every module its scripts import, and what browsers keep of the client files (`docs/versioned-files.md`). |
| `hashes.mjs` | Wrangler runs it before bundling: it hashes `client/` and `core/` so that browsers can keep the files and fetch only the ones a deploy changed. Nothing else is built. See `docs/versioned-files.md`. |

Answers stay on the server while players solve. Players' browsers get the grid and clues without them, and an acrostic's punctuation, and checks and reveals run in the room. The one exception is the `.ipuz` download, which a player asks for.

## The player

`client/game.js` holds the room's state on the page: the last snapshot and the player's own edits still on their way. It takes the socket's messages and what the player does, and draws the page in one order (`render`). Each part of the page is a module that keeps only its own business. It reads the room from `now` (`page.mjs`) and never changes it, and says what the player did through the functions it's given.

The styles are seven files, in the order every page loads them: `base.css`, `pages.css`, `player.css`, `board.css`, `results.css`, `layout.css` and `acrostic.css`, all in `client/`. The top of `base.css` says what goes in each. A new rule goes with the part it styles, its hover, its motion and its phone version beside it; where the parts of a room go on each size of screen is `layout.css`.

It plays crosswords and acrostics (`docs/acrostics.md`). What differs between them in how words are gone through and named is in one place, `kinds.mjs`: which have clues, which way is the other way through a square, where typing goes next, and what a word is called. The modules ask that, not which kind a puzzle is. The acrostic's row is null in a crossword.

| | |
|---|---|
| The grid | `board.mjs` (the squares and what lights up on them), `acrostic-row.mjs` (the row under an acrostic's), `view.mjs` (following the player on a grid that scrolls), `fit.mjs` (its size), `glow.mjs` (a flash over a square), `lights.mjs` (the ring round a word someone pings), `fx.mjs` (the canvas its big moments are drawn on, by `fx-paint.mjs`, in a worker: `fx-worker.mjs`), `pause.mjs` |
| Playing | `keys.mjs` (what's typed with), `cursor.mjs` (the player's square, and what they type there), `nav.mjs` (where a key goes), `edits.mjs` (edits waiting for the room), `connection.mjs` (the WebSocket), `clues.mjs`, `copies.mjs` (an acrostic's squares, shown again by their clues), `marks.mjs` (what a check or a reveal left on the squares, for a screen reader), `punctuation.mjs` (what's in its black squares) |
| Other people | `roster.mjs` (who's here), `partners.mjs` (where they are), `chat.mjs`, `refs.mjs` (clues named in a message), `voice-controls.mjs`, `lobby.mjs` and `names.mjs` (their names as a crossword), `nameplate.mjs` (writing one) |
| Around it | `menus.mjs`, `sheets.mjs` (sheets and dialogs), `notices.mjs` (the top bar's), `news.mjs` (what they say has happened in the room), `invite.mjs` (its link), `results.mjs`, `quotation.mjs` (an acrostic's quotation at the head of them), `replay.mjs` and `finale.mjs` (when each part of the end of a solve comes), `keeper.mjs` (what the browser keeps of the room), `lost.mjs` (no such room) |

## Develop

```sh
npm install
npm run dev     # http://localhost:8787, with local Durable Objects
npm run check   # types: the JSDoc in core/, worker/ and client/, with tsc
npm test        # every test, all at once: about a minute and a half; first: npx playwright-core install chromium
npm run test:unit    # only those that need no browser: about 20 seconds
npm run test:board   # only the board, names, the home page and the move from the old address, in headless Chromium: about a minute, as the next three are
npm run test:acrostic   # only acrostics, the same way
npm run test:voice   # only voice chat, in several headless Chromiums
npm run test:calls   # only what could go wrong in a call, the same way
npm run test:webkit  # the board, acrostics and names in WebKit, Safari's engine; first: npx playwright-core install webkit
npm run eggs    # whether any of the wordmark’s words looks different from the last commit (docs/wordmark.md)
npm run speed   # how hard the player works a slowed phone, next to the last commit; first: the same
```

Run `npm test` before a commit, rather than the parts of it one after another, which takes far longer. CI runs each part in a job of its own, all at once. While working on something, run the part it's in: `test:board` for the board's layout, how it scrolls, or what it does at Start, at a pause, at the end and between pages, how a name is written, or what's on the home page; `test:acrostic` for acrostics; `test:voice` and `test:calls` for voice chat, or how a page starts and is left. Neither `npm test` nor CI runs `test:webkit`: it's for a change that Safari may take differently, and no stand-in for a look on a real iPhone.

One file is `node --test test/nav.test.mjs`. One test of a browser file goes by a few words of its name:

```sh
ONLY='too big for a phone' node --test test/board.browser.mjs
```

`ENGINE=webkit` in front of either runs it in WebKit, for the files `test:board` and `test:acrostic` run except `home.browser.mjs`.

Node's `--test-name-pattern` can't pick one of those, as they're tests within a test: it would run none, and the file fails to say so. The tests in `voice.browser.mjs` and `call.browser.mjs` carry on from each other, so run the whole file.

The browser tests mostly wait, so those in a file run a few at once, each with rooms of its own; a new one can't count on the one before it, except in the two files above. The wordmark's words are only for fun: a new one needs no test unless it could get in the way of the page. `npm run eggs` shows whether any looks different from the last commit (`docs/wordmark.md`).

`npm run speed <commit>` compares with any commit, and `npm run speed <commit> acrostic` does it at an acrostic. It isn't in CI, where a busy machine would skew it: run it after changing what's drawn as people type, or at Start, a pause or the end.

Node 22 or later.

## Deploy

Pushing to `main` runs the tests, the browser ones too, and deploys to Cloudflare if they pass (`.github/workflows/ci.yml`). Pull requests run the tests only.

The deploy job uses the `CLOUDFLARE_API_TOKEN` secret of the repository's `production` environment. The token needs **Workers Scripts: Edit** on the account and **Workers Routes: Edit** on the `palavered.com` and `dfrancour.dev` zones (the "Edit Cloudflare Workers" template).

To deploy by hand: `CLOUDFLARE_API_TOKEN=… npm run deploy`.

Voice chat needs a Cloudflare Realtime TURN key, as two Worker secrets: `wrangler secret put TURN_KEY_ID` and `wrangler secret put TURN_KEY_API_TOKEN`. Without them, the player shows no voice controls. Deleting the token secret hides them for players who connect afterwards; anyone already on the page is told voice is unavailable when they try to join. To try voice locally without a key, put `VOICE_DEV_DIRECT=1` in `.dev.vars`; never set it in production.

## Daily puzzles

The home page leads with [Crossbot](https://github.com/dfrancour/crossbot-puzzles)'s newest crossword, then the newest acrostic, each in a section of its own with its archive beside its heading. `/crosswords` lists every crossword, by month, and `/acrostics` every acrostic. Under them are your own unfinished puzzles, if you have any, and uploading a file. See `docs/daily-puzzles.md`. What corners, lines and fills mean across the site is in `docs/visual-system.md`.

- The puzzles are a public repository, `crossbot-puzzles`: an `index.json` and an `.ipuz` for each day's crossword and acrostic. `DAILY_SOURCE` is the address of its raw files; empty turns daily puzzles off, and so does an empty repository: the home page then offers only uploading.
- One Durable Object, `Daily`, is all that talks to the repository. It keeps the last good copy of the index and of each puzzle it has fetched (the newest as soon as they're listed, others when they're first opened), and checks a copy that's more than `DAILY_FRESH_SECONDS` (300) old before using it, waiting up to 3 seconds; an index that already lists today's puzzle is served at once and checked after. The home page comes with the newest puzzles in it, and the archives with them all, so they draw them without fetching them first. If the repository fails, it serves the saved copy and asks again after a minute, then less and less often; told to slow down (`Retry-After`), it asks for nothing until then. A new or corrected puzzle can take about 10 minutes to show: GitHub's cache, then this one.
- `GET /api/daily` lists the newest 7 crosswords and 3 acrostics, and `GET /api/daily/all` every one, without answers. `POST /api/daily/<kind>/<YYYY-MM-DD>` opens a room for a listed day's `crossword` or `acrostic`: the Worker reads the puzzle, so the answers never reach the browser, and the room records its date (`daily`) and `kind`. It counts against the same limits as an upload.
- "Today" is the date in San Francisco (`America/Los_Angeles`): puzzles come out at midnight there.
- Each puzzle shows what this browser has done with it: *Play*, *Resume* or *Solved in*, from its rooms with that date, including rooms joined from someone else's link. A puzzle with a room only ever goes back to it; a new room is offered only once that one has expired. Rooms for the puzzles shown aren't listed again under *Your puzzles*.
- The puzzle's `explanation`, the constructor's note, may give the theme away, so the room sends it only once the puzzle is solved, and the solved screen shows it. Uploaded `.ipuz` files that have one get the same.

## AI agents

An agent that has made or found a puzzle can open a room for it and give its user the link, or send them to a daily puzzle. `client/llms.txt` tells it how, at `/llms.txt` and at `/` for a request that prefers Markdown (`Accept: text/markdown`). A test posts the crossword in it, so it stays one the site takes.

- `POST /api/rooms` takes an `.ipuz` or `.puz` file as it is, as well as the [puzzle format](#puzzle-format), going by what's in it (`worker/read-puzzle.mjs`). It answers with the room's `roomId` and `url`, and `warnings` when words have no clues.
- `/crosswords/<YYYY-MM-DD>` and `/acrostics/<YYYY-MM-DD>` are each day's page: a link that opens no room until Play is pressed.
- The home page, the archives and those pages have their puzzles as plain HTML too, for readers that don't run scripts (`worker/plain.mjs`). The scripts take it away and draw their own.
- `robots.txt` allows everything. What search engines shouldn't list says so with `X-Robots-Tag: noindex`: rooms, the API and the pages as files.

## Rooms

A room is a link that can't be guessed. Whoever has it can join with just a name: there are no accounts. Players gather in a lobby, start together, fill in the same grid and see each other's cursors, with chat and optional voice; when it's solved the room replays the solve and scores it. Nobody's browser gets the answers before then. A room deletes everything it stored a few days after the last player leaves.

`docs/rooms.md` has the rest: the limits, the lobby and pausing, what's kept, how the score and the badges work, and what's logged.

## Puzzle format

What a room stores, whatever file it came from, and what the server checks; `core/format.mjs` has the full rules.

```
{ format: 1, title, author, copyright, w, h,
  kind,                                    # optional; 'acrostic' (docs/acrostics.md), else a crossword
  notes,                                   # optional; shown to solvers as plain text
  explanation,                             # optional; shown once the puzzle is solved
  difficulty,                              # optional; 'Monday' to 'Sunday': sets a crossword's par
  solution: [[answer or null]],            # row-major; null = block; A-Z/0-9, 1-8 chars
  styles: { "x,y": { circle, bg, wallRight, wallBottom, void } },
  preRevealed: [[x, y]],
  words: [{ i, dir, num, clue, cells, linked }] }
```

The `.puz` reader handles the notepad, rebus squares, circled squares, version 2 (UTF-8) text and scrambled solutions. Bad file checksums are ignored.

The `.ipuz` reader opens crosswords and acrostics. It handles crosswords from ipuz versions 1 and 2: rebus answers, given letters, omitted squares, circles, shading, bars (which split words), linked ("continued") and cross-referenced clues, and enumerations, the intro and notes (joined into one note), and the explanation, and the difficulty: the file's own when it names a weekday, else the weekday of its date. Words come from the grid; clues attach to them by number or by first square. Accented answers lose their accents.

An acrostic's clues need to say which squares they fill, counted from 0 or 1. Its words come from those and the grid, and its quotation and source go at the head of the explanation, so they stay on the server until it's solved. `docs/acrostics.md` has the file's fields.

Neither reader supports diagramless puzzles.

## Keys

Letters type; Backspace/Delete erase; arrows move (an arrow across the current direction switches direction first); Space switches direction; Tab/Shift+Tab or Enter go to the next/previous clue; Esc or Insert starts a rebus (several letters in one square, shown in a box over it); Enter, Esc or moving away finishes it; a period pings the player's word, as Ping in the More menu does. Typing goes into a hidden input over the grid, so phone keyboards, input methods and paste work; Tab only moves between clues or words while the grid has focus, and moves between controls as usual otherwise.

In an acrostic, Space turns between a clue's answer and the word of the quotation, and from the acrostic under the grid to the answer. An arrow always moves: on the grid to the next square that way, left and right going on over the ends of rows; by a clue, left and right along its answer and on into the next, and up and down to the clue before and after; and along the acrostic, left and right. On the grid Tab goes through the words of the quotation, and elsewhere through the clues, from the acrostic starting at its square's own.
