// Each page preloads the modules its scripts import. One left out is found
// only once the module that imports it has arrived, a round trip later.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const root = new URL('..', import.meta.url);
// The Worker serves client/ as /static/ and core/ as /core/.
const read = (url) => readFile(new URL(url.replace(/^\/static\//, 'client/').replace(/^\/core\//, 'core/'), root), 'utf8');
const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

// What a module imports as it loads: import and export … from, at the start of
// a line, so neither import() nor the types in a comment.
async function imports(url) {
  const found = all(await read(url), /^(?:import|export)\s(?:[^'";]*\sfrom\s)?\s*'([^']+)'/gm);
  return found.map((to) => new URL(to, `http://site${url}`).pathname);
}

const pages = (await readdir(new URL('client/', root))).filter((f) => f.endsWith('.html'));
for (const page of pages) {
  test(`${page} preloads exactly what its scripts import`, async () => {
    const html = await read(`/static/${page}`);
    const scripts = all(html, /<script type="module" src="([^"]+)"/g);
    assert.ok(scripts.length);
    const reached = new Set(scripts);
    for (const url of reached) for (const to of await imports(url)) reached.add(to);
    // All the rules of a solve, which only the server runs: what a page needs
    // of them is in core/players.mjs.
    assert.ok(!reached.has('/core/room.mjs'), 'no page loads the room');
    const preloads = all(html, /<link rel="modulepreload" href="([^"]+)"/g);
    assert.deepEqual(preloads.toSorted(), [...reached].filter((url) => !scripts.includes(url)).sort());
  });
}

// Which styles win goes by the order of their files, and in a voice call a page
// is shown with the styles of the page before it (client/visit.mjs).
test('every page has all of the stylesheets, in the same order', async () => {
  const styles = ['base', 'pages', 'player', 'board', 'results', 'layout', 'acrostic'].map((f) => `${f}.css`);
  const there = (await readdir(new URL('client/', root))).filter((f) => f.endsWith('.css'));
  assert.deepEqual(there.sort(), styles.toSorted());
  for (const page of pages.filter((f) => f !== 'move.html')) { // which shows nothing
    assert.deepEqual(all(await read(`/static/${page}`), /<link rel="stylesheet" href="\/static\/([^"]+)"/g), styles, page);
  }
});
