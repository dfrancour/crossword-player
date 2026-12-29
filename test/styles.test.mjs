// Which styles win goes by the order of their files, and in a voice call a page
// is shown with the styles of the page before it (client/visit.mjs).

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';

const client = new URL('../client/', import.meta.url);
const files = await readdir(client);
const pages = files.filter((f) => f.endsWith('.html'));
const all = (text, re) => [...text.matchAll(re)].map((m) => m[1]);

test('every page has all of the stylesheets, in the same order', async () => {
  const styles = ['base', 'pages', 'player', 'board', 'results', 'layout', 'acrostic'].map((f) => `${f}.css`);
  const there = files.filter((f) => f.endsWith('.css'));
  assert.deepEqual(there.sort(), styles.toSorted());
  for (const page of pages.filter((f) => f !== 'move.html')) { // which shows nothing
    assert.deepEqual(all(await readFile(new URL(page, client), 'utf8'), /<link rel="stylesheet" href="\/static\/([^"]+)"/g), styles, page);
  }
});
