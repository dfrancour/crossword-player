// Writes worker/hashes.json, which lets browsers keep our files: the Worker
// puts each file's hash in its address, so one that changes gets a new address
// (docs/versioned-files.md). Wrangler runs this before it bundles, for
// `wrangler dev` and `wrangler deploy` alike (wrangler.jsonc, build).
//
//   files      { "/static/game.js": "<hash>", … }, for client/ and core/, but not
//              client/eggs/ (docs/wordmark.md)
//   importMap  JSON for the page's import map, which takes each module's plain
//              address, as the imports have it, to the one with its hash
//   csp        what lets the pages' Content-Security-Policy run that one map
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const sha256 = (data) => createHash('sha256').update(data);

const files = {};
for (const [dir, at] of [['client/', '/static/'], ['core/', '/core/']]) {
  // Names as the Worker serves them, so not what an editor leaves about.
  for (const name of readdirSync(new URL(dir, root)).filter((f) => /^[\w-]+\.[a-z0-9]+$/.test(f)).sort()) {
    files[at + name] = sha256(readFileSync(new URL(dir + name, root))).digest('hex').slice(0, 12);
  }
}
const modules = Object.entries(files).filter(([at]) => /\.m?js$/.test(at));
const importMap = JSON.stringify({ imports: Object.fromEntries(modules.map(([at, hash]) => [at, `${at}?v=${hash}`])) });
const csp = `'sha256-${sha256(importMap).digest('base64')}'`;

writeFileSync(new URL('worker/hashes.json', root), `${JSON.stringify({ files, importMap, csp }, null, 1)}\n`);
