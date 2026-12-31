// The wordmark's words (docs/wordmark.md): the list of them is the files there are.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir } from 'node:fs/promises';
import { EGGS, WORDS } from '../client/eggs.mjs';

test('every word on the list has its file, and every file its place on the list', async () => {
  const files = (await readdir(new URL('../client/eggs/', import.meta.url))).filter((f) => /^\w{9}\.mjs$/.test(f));
  assert.deepEqual(files.sort(), WORDS.map((w) => `${w.toLowerCase()}.mjs`).sort());
  for (const word of WORDS) {
    assert.match(word, /^[A-Z]{9}$/);
    assert.match(EGGS[word][1], /^\w{3} \w{3} \w{3}$/, `${word}’s emblem has nine colors`);
    const { play } = await import(`../client/eggs/${word.toLowerCase()}.mjs`);
    assert.equal(typeof play, 'function', word);
  }
});
