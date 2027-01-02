# Daily puzzles: design

Status: live. Written 2026-12-02.

The site used to be useful only to someone who brought a `.puz` or `.ipuz` file. Now anyone who opens it can play: the home page leads with Crossbot's daily crossword, and opening your own file becomes the second thing it offers.

Three repositories, each with one job:

| | Job | Knows about |
|---|---|---|
| `crossbot` | makes a puzzle and publishes it | crossbot-puzzles |
| [`crossbot-puzzles`](https://github.com/dfrancour/crossbot-puzzles) | the public store: one `.ipuz` per day, and an index | nothing |
| `crossword-player` (this one) | lists the puzzles and opens rooms for them | crossbot-puzzles' index |

The player never talks to crossbot, and crossbot never opens rooms for visitors. Publishing is a git push; the site notices by itself.

## What changes for a visitor

```
 [C R O S S W O R D]
 ────────────────────────────────────────────────────────────
 Daily crossword                                    Archive ›
 Working Titles                                        ▦▦▦▦▦▦
 Wed, Dec 2                                            ▦▦▦▦▦▦
 4:12 so far                                           ▦▦▦▦▦▦
 with Ann                                              ▦▦▦▦▦▦
 [ Resume ]                                            ▦▦▦▦▦▦
 ────────────────────────────────────────────────────────────
 Your puzzles                                           All ›
 An upload, or a daily room not shown above                 ▦
 ────────────────────────────────────────────────────────────
 Upload a puzzle ↑                              .puz or .ipuz
```

One column, every section on the same edges, and each puzzle on the page once. (Redesigned 2026-12-24; [visual-system.md](visual-system.md) has the lines and edges.)

- **The lead puzzle** is the newest one, and the only one of its kind on the page: its title large, its date (never "Today", which is San Francisco's and not everyone's) and who made it, its grid, and *Play together*. All of it presses, and who made it goes to About. Once this browser has a room for it, it says *Resume*, under its clock and who with, or who's there now, and the grid is filled in as far as it got; solved, its score, solve time and who solved it with you are there instead.
- **Earlier puzzles are in the archive**, `/crosswords`, by **Archive** beside the heading: every crossword, a month at a time, newest first. Each is at its own address, `/crosswords/2026-12`, a step back or on from the next, and `/crosswords` is whichever is the newest. A month with no puzzles has no page. The heading is **Daily crossword**, as only the newest is there: the wordmark is the site's name, not the puzzle's.
- **Every puzzle in a list is the same row** (`client/rows.mjs`), in the archive and Your puzzles: title, date and who made it, then the room on one line: the clock and who with while it's unfinished, or who's there now, and the score, time and who with once it's solved. Before them is its grid (this browser's room for it, filled in as far as it got, or else the grid's shape from the index, `blocks`).
- **Each puzzle's row** follows this browser's rooms for that date: none, the latest unfinished one (its clock), or the solved one (its time), and pressing it opens that room. There is no second room for a puzzle that has one; Play opens a new room only once the old one has expired.
- **Play together opens a fresh private room** and goes to it, exactly as an upload does, and as pressing a puzzle with no room does in an archive. It's *together* because what comes next is the lobby, with the link to share and an empty name crossing yours; someone alone presses Start there. Where there can't be a room it isn't said: the button is *Play offline* with no connection, and where sockets are blocked the page asks whether to play alone ([offline.md](offline.md)). Everyone gets their own, and shares its link. If it can't, why is said where it was pressed: in its section on the home page, under the button on its own page, or on its own row in an archive, in place of how it went, until another is pressed.
- **Difficulty** isn't shown: a puzzle's difficulty is its weekday, so the date says it.
- **Your puzzles** lists this browser's other unfinished rooms: uploads, and daily rooms that no section above stands for, so a day's puzzle left unfinished turns up here the day after. **All** (`/my-puzzles`, `client/mine.html` and `mine.js`) is every room this browser has played, unfinished and then solved, by the month it was solved in. With nothing unfinished the heading's whole line goes there; with nothing played that isn't shown above, there's no such section.
- **Uploading** has a line of its own, last, and the whole page takes a dropped file. Forgetting a room is on `/my-puzzles` only.
- **No puzzles** (empty index, or nothing fetched yet): the page is the wordmark, any puzzles of your own and the way to upload one.

## How it works

```
                                        ┌────────────── Daily (one Durable Object) ─────────────┐
browser ── GET /, /api/daily ► Worker ──► list()         saved index,   ──(if over 5 min old)──► GitHub
                                        │ puzzle(date)   saved .ipuz                             raw files
browser ── POST /api/daily/<kind>/<date> ► Worker          └───────────────────────────────────────┘
                                          puzzle(date) → parseIpuz → validatePuzzle
                                          quota → new room, stamped with the date
        ◄── { roomId } ──────────────────
        go to /r/<roomId>
```

After that the room has its own copy. A later correction, withdrawal or GitHub outage doesn't touch a solve in progress.

### A day's acrostic

Added 2026-12-24. A day has a crossword, and can have an [acrostic](acrostics.md) too. Until crossbot-puzzles has one, the home page looks as it did without them.

- **Home.** Acrostics have a section of their own, **Daily acrostic**, the same as **Daily crossword** and under it. The newest leads it whatever day it's from, with its date when that isn't today, as they needn't come out daily. **Archive** is there once there's a second.
- **Each puzzle has a page**, `/crosswords/<date>` or `/acrostics/<date>`, for links from elsewhere and for search engines. A puzzle without a room links to it, on the home page and in the archives, to copy, open in another tab or be found by, and the plain lists for readers without scripts (`worker/plain.mjs`) do too. Just pressing one opens the puzzle itself. Its grid is large, and under it are the puzzles of its kind before and after it. The arrow back goes to its own month in the archive. It doesn't show the clues, as the room hides them until the clock starts.
- **Each kind has its archive**: `/crosswords` and `/acrostics`, both `client/archive.html`, which the Worker words for its kind, reached from *Archive* beside each heading on the home page. In a list of both, *Your puzzles*, and on its own page, an acrostic says it's one: "Tue, Dec 22 · Acrostic".
- **Rooms** already record their `kind`. A daily puzzle is matched to this browser's rooms by date and kind. A room without a kind, from before there were acrostics, is a crossword.
- **The index** lists both kinds together, each entry with its `kind`. An entry of a kind this site doesn't know is skipped.
- **Each stands alone.** An acrostic that's late, withdrawn or unreadable does nothing to the day's crossword. A crossword in an acrostic's file, or the other way round, is refused as unreadable. An index is up to date once it has today's crossword; the acrostic is published after it, and shows up at the next check.

### Reading crossbot-puzzles

Its README is the reference. The player relies on:

- `index.json`: `{ schema_version: 2, puzzles: [{ kind, date, path, title, author, difficulty, width, height, blocks }] }`, newest first, no answers. `title` never carries the date. `blocks` is the grid's shape, row by row, `#` for a block and `.` for a square: the same letters as a room's grid, so it draws with the same code. The player doesn't use `difficulty`.
- the `.ipuz` at each entry's `path`, which is relative to the index. It stays on the server: the lists a page gets don't have it.

`DAILY_SOURCE`, a Worker variable, holds the base address (`https://raw.githubusercontent.com/dfrancour/crossbot-puzzles/main`). Moving to GitHub Pages or R2 is a change to it alone.

### The Daily object

`worker/daily.mjs`, one instance for the whole site, like `Quota`. It's the only thing that talks to GitHub.

- **`list()`** returns every entry; the Worker cuts it to the newest 7 crosswords and 3 acrostics for the home page, which shows the first of each and lists the rest only for readers without scripts. **`puzzle(date, kind)`** returns that day's crossword's or acrostic's `.ipuz` text, or says it's missing if the saved index doesn't list it, so it can't be used to fetch anything else and a withdrawn puzzle stops opening.
- **Freshness.** A copy checked in the last 5 minutes is served as is. An older one is checked first, with `If-None-Match` and a 3-second limit, and the request waits: on a quiet site, serving the old copy while refreshing would show the morning's first visitor yesterday's puzzle. Puzzles come out once a day, though, so an index that already lists today's is served at once and checked after the request. The Worker draws the home page with the list in it, and this keeps that page from waiting on GitHub.
- **Fetched ahead.** When a check of the index finds a newest crossword or acrostic with no saved copy, an alarm fetches it at once, so it's here before anyone opens it. If that fails it tries again after 1 minute, then 2, 4 and so on up to an hour apart, 12 times in all. Older puzzles are fetched when they're first opened. (Added 2026-12-25: GitHub had begun answering about one request in seven with a 503, and each puzzle's first fetch was when someone pressed Play.)
- **Failure.** Timeout, error status, not JSON, unknown `schema_version`: keep and serve the saved copy, log it, and leave that file alone for 1 minute, then 2, 4 and at most 5 (`DAILY_FRESH_SECONDS`) while it goes on failing. With no saved copy and someone waiting, a 5xx or a network error is tried twice more within the 3 seconds; after that the puzzle is "unavailable right now, try again in a minute", and is left alone for 10 seconds, then 20, 40 and at most 60.
- **Told to slow down.** After a 429, or any refusal with a `Retry-After`, nothing at all is asked for until the time it gives (at most a day), or 5 minutes if it gives none. Saved copies are served meanwhile.
- **Storage.** The index and each puzzle that has been fetched, with its ETag and when it was last checked: the object is unloaded whenever the site is quiet, and would otherwise check everything again each time it came back. A puzzle the index stops listing is deleted.
- **One request at a time** per file, shared by everyone waiting.
- **Limits.** 1 MB for the index, 256 KB for a puzzle, no redirects. Index entries that aren't well formed are skipped and unknown fields ignored.

A new puzzle shows up at most about 10 minutes after it's pushed: GitHub's 5 and ours.

### Routes

| | |
|---|---|
| `GET /api/daily` | `{ today, puzzles: [{ kind, date, title, author, width, height, blocks }], more }`: the newest 7 crosswords and 3 acrostics, a day's crossword before its acrostic. `more`, `{ crossword, acrostic }`, is whether there are others of each. `today` is the date in San Francisco. Never an error: no puzzles is an empty list. |
| `GET /api/daily/all` | `{ today, puzzles }`: every one. An archive's page comes with its own month, and asks for this when that's out of date, or to have them all on the device ([offline.md](offline.md)) |
| `POST /api/daily/<kind>/<YYYY-MM-DD>` | opens a room for that day's `crossword` or `acrostic`: `201 { roomId, url }`, `404` not listed, `429` as for uploads, `503` listed but can't be fetched, or can't be read |

| `GET /crosswords`, `/acrostics`, and `/<YYYY-MM>` under them | an archive's newest month, or that one, the newest too: `404` if it has no puzzles |
| `GET /crosswords/<YYYY-MM-DD>`, `/acrostics/<YYYY-MM-DD>` | that day's puzzle on a page of its own, to link to from elsewhere (`client/day.html`): the home page's section for it, which opens a room, or goes to the one this browser has. `404` if it isn't listed. `/grid.png` under it is its link preview's picture, drawn from the index |

`POST /api/rooms` is unchanged, so uploads are unaffected.

Order inside the POST: per-minute rate limit, fetch, parse and validate, daily quota, create. The last two steps are shared with `createRoom`. A puzzle that fails to parse doesn't use up a room.

### The date on a room

The Worker sets `puzzle.daily = date` after validating. `cleanPuzzle` keeps only the fields it names, so an upload can't set it. `publicPuzzle` and `summary()` return it (null for uploads and older rooms), and `client/game.js` and the home page save it with `saveRoom`.

The home page matches puzzles to rooms by it. It has to come from the room: kept only where the room was opened, friends who joined by link would see *Play together* on a puzzle they had solved.

### The constructor's note

Crossbot's puzzles carry an `explanation` that gives away the theme. `parseIpuz` keeps it as `explanation` (plain text, like `notes`), `cleanPuzzle` and `validatePuzzle` take it as optional, and `publicPuzzle` leaves it out. Snapshots include it only once the room is solved, and the solved screen shows it. It doesn't go in `summary()`. This also works for an uploaded `.ipuz` that has one. `toIpuz` writes it back out, since the download has the answers anyway.

## Why this way

**The Worker opens the room, not the browser.** For an upload the browser has the file, so it parses. Here it would download the answers only to send them back. Opening it on the server:
- keeps the README's promise that a room's answers stay on the server while people solve;
- is one request.

A game with no room is the exception, in the installed app with no connection or where WebSockets are blocked: its puzzle comes to the browser, answers included, from a route of its own (`docs/offline.md`). A game played there gets its room by Invite, or once it's finished, and its date is that page's word.

The reader already runs outside a browser (the tests and crossbot use it), parses a full-size Crossbot puzzle in under 2 ms, and a Worker importing it builds. It's `core/read-ipuz.mjs`, and crossbot imports it from there, so moving it means changing crossbot too (`slackbot/game.mjs`).

**A Durable Object, not the edge cache.** The cache is separate in each Cloudflare location and may drop a file at any time, so an outage or a refusal from GitHub would show. GitHub limits unauthenticated requests, and Workers share outgoing addresses with other sites, so refusals are likely enough to plan for. One object makes at most one check per file per 5 minutes worldwide and always has the last good copy. It costs one extra hop per home page view.

**Not the browser straight from GitHub.** The Content-Security-Policy stays `connect-src 'self'`, GitHub doesn't see visitors, and it works where GitHub is blocked.

**Not copying puzzles into this repository or R2 when publishing.** It adds a deploy or a credential to each publish. R2 is the next step if GitHub proves unreliable.

**Not one shared room per day.** Rooms hold 8 people and anyone in one can reveal the answers.

## Tests

- `core/daily.mjs` (`test/daily.test.mjs`): good, partly bad, empty and unknown-version indexes; real dates; the date in San Francisco around midnight, in winter and summer.
- The Worker, against a fake repository (`test/worker-daily.test.mjs`): nothing published; list and open; the newest seven and the rest; a listed day without its file; a date not listed and one that doesn't exist; `If-None-Match`; an unreadable puzzle; the repository down (saved copies served, asked again only every so often); a restart; a new puzzle and a withdrawn one; a day's acrostic beside its crossword, opened, mistaken for it and withdrawn; an index of an unknown version; no source at all.
- Rooms: `daily` is set by the server, ignored in an upload and null on old rooms; `explanation` is absent from `publicPuzzle`, `summary()` and unsolved snapshots, and present once solved.
- By hand (done 2026-12-02 in Chromium, against a fake repository of Crossbot's example puzzle): no puzzles, Play, Resume, Solved, the solved screen's note, the archive, phone and desktop, light and dark. Not yet: a late day, Safari, a real phone.

## To expect

- **Limits.** Daily rooms count against the same limits as uploads: `ROOMS_PER_ADDRESS_PER_DAY` and `ROOMS_PER_DAY` in `wrangler.jsonc`. A school or a mobile network sharing one address could reach the first. Raise it if people hit it.
- **Two friends who both press Play together** get two rooms. Sharing the link is still how people meet.
- **A browser remembers 400 rooms** (`MAX_ROOMS`), over half a year of both puzzles a day, so a very old one can fall back to *Play together*.

## Decided

- **A full archive**, a month to a page; the home page shows the newest.
- **No difficulty label**: a Friday puzzle comes out on a Friday.
- **Midnight in San Francisco** starts each day.
