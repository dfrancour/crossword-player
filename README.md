# Crossword Player

Solve a crossword together in real time. Play the daily puzzle, or open a `.puz` or `.ipuz` file, then share the room's link, and up to eight people fill in the same grid.

Live at [crossword.dfrancour.dev](https://crossword.dfrancour.dev).

## Layout

| Path | What's there |
|---|---|
| `client/` | The home page, the archive of daily puzzles (`puzzles.html`), the player, and a page for paths that aren't anything (`404.html`); the link-preview image (`preview.png`) and home-screen icons (`manifest.webmanifest`). The browser reads the `.puz` or `.ipuz` file (`puz.mjs`, `ipuz.mjs`) and sends the puzzle to the server. `common.mjs` holds what the browser remembers, including its list of rooms; `daily.mjs` lists the daily puzzles and opens them; `call.mjs` keeps this browser's voice call (`voice.mjs` has its audio) and `visit.mjs` goes from page to page without ending it; `report.mjs` sends errors the page doesn't catch to the server; `rows.mjs` draws the lists' rows and `thumb.mjs` their small pictures of a grid; `trip.mjs` and, in a room, `arrive.mjs` grow that picture into the board and back. The player's parts with a module of their own: the squares a name is written in (`nameplate.mjs`), the lobby (`lobby.mjs`, and `names.mjs`, which crosses the players' names), the paused board (`pause.mjs`), the flash of color over a square (`glow.mjs`), the board's size (`fit.mjs`), the canvas its big moments are drawn on (`fx.mjs`, with `fx-paint.mjs` drawing in a worker, `fx-worker.mjs`), the clues named in a chat message (`refs.mjs`), when each letter comes and goes in a solve's replay (`replay.mjs`) and the page for what isn't there (`lost.mjs`). The typeface, Schibsted Grotesk, is served from here too (`schibsted-grotesk*.woff2`, under the SIL Open Font License). |
| `core/` | The puzzle format and its validator (`format.mjs`), the grid rules both sides use (`grid.mjs`), the game rules (`room.mjs`), who's in a voice call (`call.mjs`), the `.ipuz` writer for downloads (`ipuz.mjs`), the daily puzzles' dates and index (`daily.mjs`), the messages a room's and a call's WebSockets carry, as types only (`protocol.mjs`), and what an error report may say (`redact.mjs`). No dependencies. The browser loads these too, from `/core/`. |
| `worker/` | A Cloudflare Worker that serves the client and creates rooms, plus one Durable Object per room that holds the puzzle and the solve and relays edits, cursors and chat over WebSockets, and one per voice call (`call-object.mjs`). `Daily` (`daily.mjs`) keeps a copy of the daily puzzles; `Quota` counts new rooms. `grid-image.mjs` draws the picture in a room's link preview. |
| `test/` | Unit tests for `core/`, the file readers and moving around the grid (`client/nav.mjs`), the lobby's crossword of names (`client/names.mjs`), the squares a name is written in (`client/nameplate.mjs`) and the paused board's message (`client/pause.mjs`), the clues named in a chat message (`client/refs.mjs`), the player's edits waiting for the room (`client/edits.mjs`, against the real room), an end-to-end test of the Worker under `wrangler dev`, browser tests of the board (`board.browser.mjs`) and voice chat (`voice.browser.mjs`, and `call.browser.mjs` and `call-edges.browser.mjs` for a call going from page to page), the players' colors (`docs/player-colors.md`), the redaction of error reports (`core/redact.mjs`), that each page preloads every module its scripts import, and what browsers keep of the client files (`docs/versioned-files.md`). |
| `hashes.mjs` | Wrangler runs it before bundling: it hashes `client/` and `core/` so that browsers can keep the files and fetch only the ones a deploy changed. Nothing else is built. See `docs/versioned-files.md`. |

Answers stay on the server while players solve. Players' browsers get the grid and clues without them, and checks and reveals run in the room. The one exception is the `.ipuz` download, which a player asks for.

## Develop

```sh
npm install
npm run dev     # http://localhost:8787, with local Durable Objects
npm test        # about 30 seconds
npm run check   # types: the JSDoc in core/, worker/ and the player's small modules, with tsc
npm run test:board   # the board in headless Chromium; first: npx playwright-core install chromium
npm run test:voice   # voice chat in several headless Chromiums; first: the same
```

`test:board` and `test:voice` aren't part of `npm test` or CI, since they need a browser. Run the first after changing the board's layout, how it scrolls, or what it does at Start, at a pause, at the end and between pages, or how a name is written; the second after changing voice chat, or how a page starts and is left.

Node 22 or later.

## Deploy

Pushing to `main` runs the tests, and deploys to Cloudflare if they pass (`.github/workflows/ci.yml`). Pull requests run the tests only.

The deploy job uses the `CLOUDFLARE_API_TOKEN` secret of the repository's `production` environment. The token needs **Workers Scripts: Edit** on the account and **Workers Routes: Edit** on the `dfrancour.dev` zone (the "Edit Cloudflare Workers" template).

To deploy by hand: `CLOUDFLARE_API_TOKEN=… npm run deploy`.

Voice chat needs a Cloudflare Realtime TURN key, as two Worker secrets: `wrangler secret put TURN_KEY_ID` and `wrangler secret put TURN_KEY_API_TOKEN`. Without them, the player shows no voice controls. Deleting the token secret hides them for players who connect afterwards; anyone already on the page is told voice is unavailable when they try to join. To try voice locally without a key, put `VOICE_DEV_DIRECT=1` in `.dev.vars`; never set it in production.

## Daily puzzles

The home page leads with [Crossbot](https://github.com/dfrancour/crossbot-puzzles)'s puzzle of the day, then the six before it; `/puzzles` lists them all, by month. Opening a file is still there, below the day's puzzle. See `docs/daily-puzzles.md`. What corners, lines and fills mean across the site is in `docs/visual-system.md`.

- The puzzles are a public repository, `crossbot-puzzles`: an `index.json` and one `.ipuz` per day. `DAILY_SOURCE` is the address of its raw files; empty turns daily puzzles off, and so does an empty repository: the home page then offers only uploading.
- One Durable Object, `Daily`, is all that talks to the repository. It keeps the last good copy of the index and of each puzzle it has opened, and checks a copy that's more than `DAILY_FRESH_SECONDS` (300) old before using it, waiting up to 3 seconds; an index that already lists today's puzzle is served at once and checked after. The home page comes with the newest puzzles in it, and `/puzzles` with them all, so they draw them without fetching them first. If the repository fails, it serves the saved copy and asks again after a minute. A new or corrected puzzle can take about 10 minutes to show: GitHub's cache, then this one.
- `GET /api/daily` lists the newest 7 and `GET /api/daily/all` every one, without answers. `POST /api/daily/<YYYY-MM-DD>` opens a room for a listed day: the Worker reads the puzzle, so the answers never reach the browser, and the room records its date (`daily`). It counts against the same limits as an upload.
- "Today" is the date in San Francisco (`America/Los_Angeles`): puzzles come out at midnight there.
- Each puzzle shows what this browser has done with it: *Play*, *Resume* or *Solved in*, from its rooms with that date, including rooms joined from someone else's link. A puzzle with a room only ever goes back to it; a new room is offered only once that one has expired. Rooms for the puzzles shown aren't listed again under *Your puzzles*.
- The puzzle's `explanation`, the constructor's note, may give the theme away, so the room sends it only once the puzzle is solved, and the solved screen shows it. Uploaded `.ipuz` files that have one get the same.

## Rooms

- `POST /api/rooms` takes a puzzle and returns a room id of 128 random bits, so links can't be guessed. Each IP address (for IPv6, each /64) can create 10 rooms a minute and `ROOMS_PER_ADDRESS_PER_DAY` (30) a day, and the whole site `ROOMS_PER_DAY` (1000) a day, counted by UTC day.
- Players are a random id kept in their browser plus a name they type. They can change the name at any time from their own badge: their name in the lobby, their initials in the top bar, or their name in the chat. Chat already sent keeps the old name.
- A name is written in crossword squares, the same way to join and to change it: the yellow square is the cursor, and fills with each letter as the next one opens. A space is a black square. Its letters then go to the player's place in the lobby's crossword, or to their badge once the puzzle has started. A real field lies over the squares and takes the keys. Names are letters, digits, spaces and `. _ ' -`, up to 24 characters, and two players can share one.
- A new room opens in a lobby: players see the invite link and who has joined, their names crossing as a crossword, but not the grid, the clues or a running clock. A name is blank squares until its player says they're ready, then fills with their color. Once everyone there is ready, the same button is Start puzzle. Nothing starts by itself, as they may be waiting for someone still to come: any of them presses Start, and the puzzle starts after a 3-second countdown. Anyone can stop it, and someone new coming in does too; a player who drops out and is back within a minute is as ready as they were. Someone alone starts at once. The start sends the names' letters flying and grows the grid from where they land. The clues, the player's square and the keys come together once the grid is in; till then nothing can be typed or moved. Pausing turns every square face down, in rings from whoever paused, with PAUSED spelled on the backs and a yellow square that resumes; the letters and clues are hidden outright, not only covered.
- While everyone waits, a press on someone's name in the lobby makes the names' letters hop, and one on a paused board rocks the squares in a ripple, in the presser's color, on every screen. The room only passes a press on (`poke` in `core/protocol.mjs`): it's checked like any other message, limited to one every 200 ms a player, never stored, and can't resume, start or change anything.
- A word that fills up washes across the board, each square in the color of whoever typed it. It means the word is full, not right. What each player's color looks like, and where it goes, is in `docs/player-colors.md`. A partner's badge stands on their square and by the clue they're on, and an outline in their color goes around their word. Players on the same word share its outline in equal lengths, and more than four badges on a square are three and a count.
- A grid that's full but wrong gets a wave from the last square filled that dies within three squares, and the board shakes, with no wash for the words it filled. It starts where the last letter went, whatever is wrong, so it doesn't point at the mistake.
- On a screen with room for the board and the clues and a mouse or trackpad, the chat opens under the clues and the solve goes on beside it; elsewhere, and in the lobby, it's a sheet over the page. A clue named in a message ("14A", "8 down") becomes a button that goes there, and as the message arrives its word glows once on everyone's board, in the sender's color. While the clues are hidden those are plain text, and messages from before a page opened never glow.
- When someone in voice opens another puzzle, the room their friends in voice are in says so in its chat, with a link, so the others can follow. A press on the message while it's in the top bar goes there too.
- What just happened shows in the top bar for a few seconds, as does "Reconnecting…" while the connection is down, so neither covers a square.
- Each square is credited to whoever first typed its answer, and stays theirs: clearing it and typing it again moves nothing. Given squares belong to nobody; squares a reveal filled before anyone typed them right count as revealed. Players who have left still count, under the last name the room saw. The room also counts wrong letters typed and checks, and stamps each square with the second of the solve it was solved in.
- The room keeps every change to the board: each letter typed or erased, check and reveal, with who made it, when on the solve's clock and whether they were going across or down (`history` in `core/room.mjs`). It's stored with the grid and deleted with it. Players' browsers get its letters, without whose they were, only once the puzzle is solved, for the replay.
- A solve gets one score, for the group: 100 at par, 40 more each time the time halves and 40 less each time it doubles. Par is a regular solver's time: the squares to fill times a pace for the puzzle's difficulty, a weekday (the puzzle's own `difficulty`, else the weekday of its date): from 2.6 seconds a square on a Monday to 8 on a Saturday, Wednesday's 3.5 when the puzzle has no difficulty. Wrong letters cost nothing; a revealed square adds 8 squares' worth of par time, and a square a check showed wrong 2. See `core/score.mjs`.
- When the last square goes in, a wave spreads from it across the grid in the solvers' colors, lifting the letters off. The results then replay the solve, each square filling in its solver's color at its moment, the wrong letters coming and going in red (each for long enough to see, however soon it was put right: `client/replay.mjs`), while the clock runs up to the time and each player's bar fills with their squares; then the score counts up beside the run of recent scores, and the last square throws some of the puzzle's letters in their solvers' colors, to land about the board. It all happens on the board itself, at full size: with room beside it (900 pixels across) the results stand where the clues were, and the clues come back under them at the end if there's height for both (if not, a button switches between them); on a phone they're under the board, or beside it when it's on its side, where the clue and the keys were. A grid that scrolls during the solve is shown whole for them. Once the letters have landed any badges are stamped onto their players' rows, each lighting its squares on the board: Found it (typed the fix when the grid was full but wrong), Unstuck (the first square after the solve's longest quiet), Marquee (all of the longest answer), a corner (nearly all of a quarter of the grid) and Assist (the last square of a word a partner nearly had, after it sat a good while). Pressing one lights its squares again and says what it was for where the clue is ("Broke a 4-minute lull at 23-Across"), until something else is pressed. One a player, none in a solo game; see `core/badges.mjs`. Each browser keeps two records from the solves its player was in: the highest score on a full-size grid, and the fastest solve without reveals of each kind of puzzle (difficulty and size). A solve that beats one says so. Once solved, the clock opens the results again, as does coming back to the room, and Replay replays it, wave and all. The home page shows each solved room's score, and its grid in its solvers' colors.
- Anyone in a room can download its puzzle from the More menu (`GET /api/room/<id>/ipuz`): an `.ipuz` file built from what the room stored, answers included, whether the room was opened from a `.puz` or an `.ipuz`. The original upload isn't kept.
- Each browser keeps a list of the rooms it has played (`localStorage`, newest 30). The home page shows them as in progress and completed, and asks `GET /api/room/<id>/summary` for each one's current progress and who is in it now. That request doesn't count as activity, so it doesn't keep a room alive. Expired rooms drop off the list; solved ones stay as history. Opening one grows its picture into the board, and going back shrinks the board into its row, by the browser's own transitions between pages (a browser without them just opens the page). A puzzle that hasn't been started, or is paused, only fades in: its grid isn't to be seen.
- Changes are saved at most every 2 seconds, and right away when the last player leaves. After `ROOM_IDLE_SECONDS` (3 days) with nobody connected, a room deletes everything it stored, or after `SOLVED_ROOM_SECONDS` (3 days) once its puzzle is solved; a room nobody ever joined goes `UNJOINED_ROOM_SECONDS` (1 day) after it was made. The count of new rooms per address is deleted at the end of each UTC day.
- Each connection can send 60 messages a second (more closes it) and 2 chat messages a second (more are handed back to the sender, unsent).
- Voice chat is opt-in per player and peer to peer: browsers in voice connect to each other through Cloudflare's TURN relay, so no player sees another's IP address, and the call's Durable Object only passes their connection setup along. Everyone in voice in a room is in one call, which goes on with them to the next puzzle and out to the home page, where a bar leads back to the room. See `docs/voice-chat.md`.
- Clients send a keep-alive every 20 seconds. Connections that are silent for a minute are closed, so a phone that went to sleep doesn't keep the clock running.
- Anyone in a room can delete it for everyone, from the More menu, after a confirmation. Everyone in it is told who did, and the room deletes what it stored as expiring would. After that its link finds no such room, and the home page treats it as expired.
- Each page sends errors it doesn't catch, and rejected promises nothing handles, to `POST /api/log` (`client/report.mjs`), at most 5 a page load and each message once. The Worker writes them to the Workers logs with `console.error('client error', …)`: the page (game, home or puzzles), the message (300 characters), where it was thrown, the stack (2 KB) and the browser's user agent. Nothing says whose room it was: the site's address, room links and query strings are taken out, by the page and again by the Worker, and neither the IP address nor the request's URL is logged. Only JSON from a page on this site, up to 4 KB, 20 a minute from each address.
- The room object has three methods for crossword-player-admin alone, called through a Durable Object binding: `inspect()`, which reads who has been in the room and when it expires; `played()`, which reads how the solve went, finished or not: the puzzle, its history and its result, with players only as numbers; and `destroy()`, which deletes it as a player can. The Worker never calls them, so nothing on the site reaches them.

## Puzzle format

The server accepts this JSON and nothing else; `core/format.mjs` has the full rules.

```
{ format: 1, title, author, copyright, w, h,
  notes,                                   # optional; shown to solvers as plain text
  explanation,                             # optional; shown once the puzzle is solved
  difficulty,                              # optional; 'Monday' to 'Sunday': sets the solve's par
  solution: [[answer or null]],            # row-major; null = block; A-Z/0-9, 1-8 chars
  styles: { "x,y": { circle, bg, wallRight, wallBottom, void } },
  preRevealed: [[x, y]],
  words: [{ i, dir, num, clue, cells, linked }] }
```

The `.puz` reader handles the notepad, rebus squares, circled squares, version 2 (UTF-8) text and scrambled solutions. Bad file checksums are ignored.

The `.ipuz` reader handles crosswords from ipuz versions 1 and 2: rebus answers, given letters, omitted squares, circles, shading, bars (which split words), linked ("continued") and cross-referenced clues, and enumerations, the intro and notes (joined into one note), and the explanation, and the difficulty: the file's own when it names a weekday, else the weekday of its date. Words come from the grid; clues attach to them by number or by first square. Accented answers lose their accents.

Neither reader supports diagramless puzzles.

## Keys

Letters type; Backspace/Delete erase; arrows move (an arrow across the current direction switches direction first); Space switches direction; Tab/Shift+Tab or Enter go to the next/previous clue; Esc starts a rebus (several letters in one square, shown in a box over it); Enter, Esc or moving away finishes it. Typing goes into a hidden input over the grid, so phone keyboards, input methods and paste work; Tab only moves between clues while the grid has focus, and moves between controls as usual otherwise.
