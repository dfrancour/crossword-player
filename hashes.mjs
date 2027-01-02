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
//   preloads   { "/static/game.js": ["/static/board.mjs", …], … }, every module
//              each of the pages' scripts goes on to load, for the Worker to
//              have the page ask for with it. Found one import at a time, each
//              would wait a round trip for the one before
//   offline    { version, files }, what the installed app keeps (client/sw.js):
//              all of files but what can't be used with no connection and the
//              pages, which it asks for by their addresses, and client/eggs/;
//              and the hash of them all
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('./', import.meta.url);
const sha256 = (data) => createHash('sha256').update(data);

const files = {}, texts = {};
for (const [dir, at] of [['client/', '/static/'], ['core/', '/core/']]) {
  // Names as the Worker serves them, so not what an editor leaves about.
  for (const name of readdirSync(new URL(dir, root)).filter((f) => /^[\w-]+\.[a-z0-9]+$/.test(f)).sort()) {
    const data = readFileSync(new URL(dir + name, root));
    // 13 digits, as in worker/index.mjs. They were 12 until browsers could have
    // kept the wrong file by one: another length, and nobody asks for those again.
    files[at + name] = sha256(data).digest('hex').slice(0, 13);
    if (/\.(?:m?js|html)$/.test(name)) texts[at + name] = data.toString();
  }
}
const modules = Object.entries(files).filter(([at]) => /\.m?js$/.test(at));
const importMap = JSON.stringify({ imports: Object.fromEntries(modules.map(([at, hash]) => [at, `${at}?v=${hash}`])) });
const csp = `'sha256-${sha256(importMap).digest('base64')}'`;

const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);
// What a module imports as it loads: import and export … from, at the start of
// a line, so neither import() nor the types in a comment.
const importsOf = (at) => all(texts[at], /^(?:import|export)\s(?:[^'";]*\sfrom\s)?\s*'([^']+)'/gm)
  .map((to) => new URL(to, `http://site${at}`).pathname).filter((to) => to in texts);
const preloads = {};
for (const page of Object.keys(texts).filter((at) => at.endsWith('.html'))) {
  for (const script of all(texts[page], /<script type="module" src="([^"]+)"/g)) {
    const reached = new Set([script]);
    for (const at of reached) for (const to of importsOf(at)) reached.add(to);
    reached.delete(script);
    preloads[script] = [...reached];
  }
}

// For a call, a link's preview, another address or a program, or it's only linked
// to. And HTML, which Cloudflare can add to on its way, so that it hasn't its hash.
const ONLINE = /^\/static\/(?:gtcrn.*|gate-worklet\.js|preview\.png|move\.mjs|llms\.txt|sw\.js|.*-license\.txt|day\.js|.*\.html)$/;
const offline = Object.fromEntries(Object.entries(files).filter(([at]) => !ONLINE.test(at)));
for (const name of readdirSync(new URL('client/eggs/', root)).filter((f) => /^[\w-]+\.[a-z0-9]+$/.test(f)).sort()) {
  offline[`/static/eggs/${name}`] = sha256(readFileSync(new URL(`client/eggs/${name}`, root))).digest('hex').slice(0, 13);
}
const version = sha256(JSON.stringify([files, offline])).digest('hex').slice(0, 13);

writeFileSync(new URL('worker/hashes.json', root), `${JSON.stringify({ files, importMap, csp, preloads, offline: { version, files: offline } }, null, 1)}\n`);
