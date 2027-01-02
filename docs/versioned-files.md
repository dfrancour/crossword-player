# Versioned static files

Browsers keep our scripts and styles for good, and fetch only the ones a deploy changed. Each file's address carries its hash, `/static/game.js?v=<hash>`, so one that changes is asked for by a new address.

Before this, every page waited a round trip to check files it already had. On 2026-12-16 a network stall of about 3 seconds held up all 11 of those checks on the way to `/puzzles`, and the page drew 4.2 seconds after the press. Now a page whose files the browser has needs only its HTML to draw.

## How it works

- `hashes.mjs` writes `worker/hashes.json` (not in git): each file's hash, an import map from each module's plain address to the one with its hash, that map's own hash for the Content-Security-Policy, and every module each page's script goes on to import. Wrangler runs it before it bundles (`build` in `wrangler.jsonc`), for `wrangler dev` and `wrangler deploy` alike, and again when a file changes under `wrangler dev`. `npm run check` runs it too.
- The Worker's `page()` puts the import map at the top of each page, ahead of anything that loads a module, adds `?v=` to stylesheets, scripts and images, and ends the head with a preload for each module the page's scripts import, so none waits for the one that imports it. The files themselves go out as they're written: the map takes `./common.mjs` to its hashed address.
- `asset()` answers `public, max-age=31536000, immutable` only when `v` is the hash of the file it has, by `worker/hashes.json` and by the file itself, which it hashes again on the way out. Anything else is `no-cache`, checked before each use.
- The fonts have no hash: the CSS, the pages' preloads and `fx-worker.mjs` have to name the same address, or the font downloads twice. Browsers keep them by name, so **a font that changes needs a new name**; `test/hashes.test.mjs` fails until it has one.
- Pages, icons, the manifest and link-preview pictures keep plain addresses.

Still checked before each use: `fx-worker.mjs` and what it imports (import maps don't reach workers, so `fx-paint.mjs` is downloaded once for the page and once for the worker), the voice worklets, `gtcrn.wasm`, `words.txt` and the wordmark's words (`client/eggs/`), left out of the import map as it would list them in the source of every page.

A browser without import maps (Safari before 16.4) loads imports by their plain addresses and checks them as before. A module that's both a script on the page and imported then runs twice, which does no harm: the site plays the same.

## Across a deploy

| Case | What happens |
|---|---|
| The hash matches | Kept, no check |
| A page of the deploy before loads a file late, or a new page reaches a location still on the deploy before | That Worker's own file, `no-cache`: a possible mix for that load, as without hashes |
| The Worker is the new one, but Cloudflare still gives it a file of the deploy before, as it can for a few minutes | The old file, `no-cache`. Until 2026-12-29 it was kept by the new file's hash, for a year or till that file changed again |
| During a voice call, which stays in one document from page to page | Joining the call loads every page and its modules, so they're all of the version that's open (`client/visit.mjs`) |
| A revert to before there were hashes | The same: that Worker ignores `?v=` |
| No such file | 404, `no-cache` |

## Why not the others

| Alternative | Why not |
|---|---|
| Cloudflare's version ID as a prefix, `/v/<id>/…` | Nothing to generate, but every deploy empties the whole cache (110 to 190 KB), and there are often several a day. Its first deploy and its revert break pages unless the route ships ahead of the pages that use it |
| One hash of both trees | Nearly every deploy changes them (60 of 62), so the same cost |
| Short max-age with stale-while-revalidate | New HTML runs with old modules after every deploy |
| Service worker | The most code, and its own update problems. The installed app has one, to open with no connection and not to save time (`docs/offline.md`) |
