# Palavered

Solve a crossword together in real time. Play the daily puzzle, or open a `.puz` or `.ipuz` file, then share the room's link, and up to eight people fill in the same grid.

Live at [palavered.com](https://palavered.com).

## Layout

- `client/`: the pages, served at `/static/`
- `core/`: the rules and the puzzle format, shared by the browser and the Worker
- `worker/`: the Cloudflare Worker and its Durable Objects
- `test/`: the tests

Nothing is built: the browser runs these files as they are. Each module says what it's for at its top, so they aren't listed here. `docs/` has the designs that span several.

A room's answers stay on the server while its players solve. Their browsers get the grid and clues without them, and an acrostic's punctuation, and checks and reveals run in the room. The one exception is the `.ipuz` download, which a player asks for. A game with no room has its whole puzzle on the device: in the installed app with no connection, or where WebSockets are blocked (`docs/offline.md`).

## Develop

```sh
npm install
npm run dev     # http://localhost:8787, with local Durable Objects
npm run check   # types: the JSDoc in core/, worker/ and client/, with tsc
npm test        # every test, all at once: about a minute and a half; first: npx playwright-core install chromium
npm run test:unit    # only those that need no browser: about 20 seconds
npm run test:board   # only the board, names, the home page, the move from the old address and the app offline, in headless Chromium: about a minute, as the next three are
npm run test:acrostic   # only acrostics, the same way
npm run test:voice   # only voice chat, in several headless Chromiums
npm run test:calls   # only what could go wrong in a call, the same way
npm run test:webkit  # the board, acrostics, names and the app offline in WebKit, Safari's engine; first: npx playwright-core install webkit
npm run eggs    # whether any of the wordmark’s words looks different from the last commit (docs/wordmark.md)
npm run speed   # how hard the player works a slowed phone, next to the last commit; first: the same
```

Run `npm test` before a commit, rather than the parts of it one after another, which takes far longer. CI runs each part in a job of its own, all at once. While working on something, run the part it's in: `test:board` for the board's layout, how it scrolls, or what it does at Start, at a pause, at the end and between pages, how a name is written, what's on the home page, or the installed app with no connection; `test:acrostic` for acrostics; `test:voice` and `test:calls` for voice chat, or how a page starts and is left. Neither `npm test` nor CI runs `test:webkit`: it's for a change that Safari may take differently, and no stand-in for a look on a real iPhone.

One file is `node --test test/nav.test.mjs`. One test of a browser file goes by a few words of its name:

```sh
ONLY='too big for a phone' node --test test/board.browser.mjs
```

`ENGINE=webkit` in front of either runs it in WebKit, for the files `test:board` and `test:acrostic` run except `home.browser.mjs` and `offline.browser.mjs`.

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

The home page leads with [Crossbot](https://github.com/dfrancour/crossbot-puzzles)'s newest crossword, then the newest acrostic, each in a section of its own with its archive beside its heading. `/crosswords` lists the crosswords, a month at a time (`/crosswords/<YYYY-MM>`), and `/acrostics` the acrostics. Under them are your own unfinished puzzles, if you have any, and uploading a file. See `docs/daily-puzzles.md`. What corners, lines and fills mean across the site is in `docs/visual-system.md`.

- The puzzles are a public repository, `crossbot-puzzles`: an `index.json` and an `.ipuz` for each day's crossword and acrostic. `DAILY_SOURCE` is the address of its raw files. With none there, the home page offers only uploading.
- One Durable Object, `Daily`, is all that talks to the repository. It keeps the last good copy of the index and of each puzzle it has fetched (the newest as soon as they're listed, others when they're first opened), and checks a copy that's more than `DAILY_FRESH_SECONDS` (300) old before using it, waiting up to 3 seconds; an index that already lists today's puzzle is served at once and checked after. The home page comes with the newest puzzles in it, and an archive with its month's, so they draw them without fetching them first. If the repository fails, it serves the saved copy and asks again after a minute, then less and less often; told to slow down (`Retry-After`), it asks for nothing until then. A new or corrected puzzle can take about 10 minutes to show: GitHub's cache, then this one.
- `GET /api/daily` lists the newest 7 crosswords and 3 acrostics, and `GET /api/daily/all` every one, without answers. `GET /api/daily/puzzles` has those asked for with them, for games on the device. `POST /api/daily/<kind>/<YYYY-MM-DD>` opens a room for a listed day's `crossword` or `acrostic`: the Worker reads the puzzle, so the answers don't reach the browser, and the room records its date (`daily`) and `kind`. It counts against the same limits as an upload.
- "Today" is the date in San Francisco (`America/Los_Angeles`): puzzles come out at midnight there.
- Each puzzle shows what this browser has done with it: *Play together*, *Resume* or *Solved in*, from its rooms with that date, including rooms joined from someone else's link. A puzzle with a room only ever goes back to it; a new room is offered only once that one has expired. Rooms for the puzzles shown aren't listed again under *Your puzzles*.
- The puzzle's `explanation`, the constructor's note, may give the theme away, so the room sends it only once the puzzle is solved, and the solved screen shows it. Uploaded `.ipuz` files that have one get the same.

## AI agents

An agent that has made or found a puzzle can open a room for it and give its user the link, or send them to a daily puzzle. `client/llms.txt` tells it how, at `/llms.txt` and at `/` for a request that prefers Markdown (`Accept: text/markdown`). A test posts the crossword in it, so it stays one the site takes.

- `POST /api/rooms` takes an `.ipuz` or `.puz` file as it is, as well as the [puzzle format](#puzzle-format), going by what's in it (`worker/read-puzzle.mjs`). It answers with the room's `roomId` and `url`, and `warnings` when words have no clues.
- `/crosswords/<YYYY-MM-DD>` and `/acrostics/<YYYY-MM-DD>` are each day's page: a link that opens no room until Play is pressed, and leads to the puzzles before and after it.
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
