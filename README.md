# Crossword Player

Solve a crossword together in real time. Open a `.puz` file, share the room's link, and up to four people fill in the same grid.

Live at [crossword.dfrancour.dev](https://crossword.dfrancour.dev).

## Layout

| Path | What's there |
|---|---|
| `client/` | The home page and the player. The browser reads the `.puz` file (`puz.mjs`) and sends the puzzle to the server. |
| `core/` | The puzzle format and its validator (`format.mjs`) and the game rules (`room.mjs`). No dependencies. |
| `worker/` | A Cloudflare Worker that serves the client and creates rooms, plus one Durable Object per room that holds the puzzle and the solve and relays edits, cursors and chat over WebSockets. |
| `test/` | Unit tests for `core/` and the `.puz` reader, and an end-to-end test of the Worker under `wrangler dev`. |

Answers stay on the server. Players' browsers get the grid and clues without them, and checks and reveals run in the room.

## Develop

```sh
npm install
npm run dev     # http://localhost:8787, with local Durable Objects
npm test        # about 30 seconds
```

Node 22 or later.

## Deploy

Pushing to `main` runs the tests, and deploys to Cloudflare if they pass (`.github/workflows/ci.yml`). Pull requests run the tests only.

The deploy job uses the `CLOUDFLARE_API_TOKEN` secret of the repository's `production` environment. The token needs **Workers Scripts: Edit** on the account and **Workers Routes: Edit** on the `dfrancour.dev` zone (the "Edit Cloudflare Workers" template).

To deploy by hand: `CLOUDFLARE_API_TOKEN=… npm run deploy`.

## Rooms

- `POST /api/rooms` takes a puzzle and returns a room id of 128 random bits, so links can't be guessed. Each IP address can create 10 rooms a minute.
- Players are a random id kept in their browser plus a name they type.
- Every change is saved. After `ROOM_IDLE_SECONDS` (7 days) with nobody connected, a room deletes everything it stored.
- Clients send a keep-alive every 20 seconds. Connections that are silent for a minute are closed, so a phone that went to sleep doesn't keep the clock running.

## Puzzle format

The server accepts this JSON and nothing else; `core/format.mjs` has the full rules.

```
{ format: 1, title, author, copyright, w, h,
  solution: [[answer or null]],            # row-major; null = block; A-Z/0-9, 1-8 chars
  styles: { "x,y": { circle, bg, fg, wallRight, wallBottom, void } },
  preRevealed: [[x, y]],
  words: [{ i, dir, num, clue, cells, linked }] }
```

The `.puz` reader handles rebus squares, circled squares, version 2 (UTF-8) text and scrambled solutions. Bad file checksums are ignored. Diagramless puzzles aren't supported.

## Keys

Letters type; Backspace/Delete erase; arrows move (an arrow across the current direction switches direction first); Space switches direction; Tab/Shift+Tab or Enter go to the next/previous clue; Esc starts or finishes a rebus.
