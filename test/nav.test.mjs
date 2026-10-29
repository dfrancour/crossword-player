import test from 'node:test';
import assert from 'node:assert/strict';
import * as nav from '../client/nav.mjs';

// C A T      words: 0  across, top row       2  down, left column
// A # O             1  across, bottom row    3  down, right column
// B E D
const b = nav.makeBoard({
  w: 3, h: 3,
  blocks: [[false, false, false], [false, true, false], [false, false, false]],
  words: [
    { i: 0, dir: 'across', num: '1', cells: [[0, 0], [1, 0], [2, 0]] },
    { i: 1, dir: 'across', num: '4', cells: [[0, 2], [1, 2], [2, 2]] },
    { i: 2, dir: 'down', num: '1', cells: [[0, 0], [0, 1], [0, 2]] },
    { i: 3, dir: 'down', num: '2', cells: [[2, 0], [2, 1], [2, 2]] },
  ],
});

// One string per row: '.' empty, '#' block, a letter typed, a lowercase
// letter revealed (locked).
function cells(...rows) {
  return rows.map((row) => [...row].map((ch) => {
    if (ch === '#') return null;
    if (ch === '.') return { v: '' };
    return ch === ch.toLowerCase() ? { v: ch.toUpperCase(), o: 'revealed' } : { v: ch };
  }));
}
const at = (x, y, dir = 'across') => ({ x, y, dir });

test('typing skips filled squares, wraps round the word, then goes to the next clue', () => {
  assert.deepEqual(nav.enter(b, cells('.A.', '.#.', '...'), at(0, 0), 'C', true), { edits: [[0, 0, 'C']], cur: at(2, 0) });
  assert.deepEqual(nav.enter(b, cells('.AC', '.#.', '...'), at(2, 0), 'T', true).cur, at(0, 0));
  // Filling the word's last gap moves on to the next clue with a gap.
  assert.deepEqual(nav.enter(b, cells('CA.', '.#.', '...'), at(2, 0), 'T', true).cur, at(0, 2));
  // Retyping a full word just steps along it.
  assert.deepEqual(nav.enter(b, cells('CAT', '.#.', '...'), at(1, 0), 'A', true), { edits: [], cur: at(2, 0) });
});

test('without skipping, typing steps to the next square and stops at the end', () => {
  assert.deepEqual(nav.enter(b, cells('CAT', '.#.', '...'), at(0, 0), 'X', false), { edits: [[0, 0, 'X']], cur: at(1, 0) });
  assert.equal(nav.enter(b, cells('CAT', '.#.', '...'), at(2, 0), 'X', false).cur, null);
});

test('locked squares keep their letter but typing still moves on', () => {
  assert.deepEqual(nav.enter(b, cells('.a.', '.#.', '...'), at(1, 0), 'X', true), { edits: [], cur: at(2, 0) });
});

test('a rebus left by moving away is entered without moving; an empty one clears', () => {
  assert.deepEqual(nav.enter(b, cells('...', '.#.', '...'), at(0, 0), 'HEART', true, false), { edits: [[0, 0, 'HEART']], cur: null });
  assert.deepEqual(nav.enter(b, cells('C..', '.#.', '...'), at(0, 0), '', true), { edits: [[0, 0, '']], cur: null });
});

test('backspace empties the square, or steps back and empties the one before', () => {
  assert.deepEqual(nav.backspace(b, cells('CA.', '.#.', '...'), at(1, 0)), { edits: [[1, 0, '']], cur: null });
  assert.deepEqual(nav.backspace(b, cells('CA.', '.#.', '...'), at(2, 0)), { edits: [[1, 0, '']], cur: at(1, 0) });
  assert.deepEqual(nav.backspace(b, cells('Ca.', '.#.', '...'), at(2, 0)), { edits: [], cur: at(1, 0) });
  assert.deepEqual(nav.backspace(b, cells('...', '.#.', '...'), at(0, 0)), { edits: [], cur: null });
  assert.deepEqual(nav.clearSquare(cells('Ca.', '.#.', '...'), at(1, 0)), { edits: [], cur: null });
  assert.deepEqual(nav.clearSquare(cells('Ca.', '.#.', '...'), at(0, 0)), { edits: [[0, 0, '']], cur: null });
});

test('arrows turn the cursor first, then move, jumping blocks', () => {
  assert.deepEqual(nav.arrow(b, at(0, 0), 0, 1), at(0, 0, 'down'));
  assert.deepEqual(nav.arrow(b, at(0, 0, 'down'), 0, 1), at(0, 1, 'down'));
  // No down word through the top middle square: it moves instead, over the block.
  assert.deepEqual(nav.arrow(b, at(1, 0), 0, 1), at(1, 2));
  assert.equal(nav.arrow(b, at(2, 0), 1, 0), null);
});

test('direction only toggles where a word runs the other way', () => {
  assert.deepEqual(nav.toggleDir(b, at(0, 0)), at(0, 0, 'down'));
  assert.equal(nav.toggleDir(b, at(1, 0)), null);
  assert.deepEqual(nav.place(b, 1, 0, 'down'), at(1, 0));
  assert.equal(nav.place(b, 1, 1, 'across'), null);
});

test('next and previous clue follow the list, skipping full words when asked', () => {
  const g = cells('CAT', '.#.', '...');
  assert.deepEqual(nav.nextWord(b, g, at(0, 0), 1, true), at(0, 2));
  assert.deepEqual(nav.nextWord(b, g, at(0, 0), -1, true), at(2, 1, 'down'));
  assert.deepEqual(nav.nextWord(b, g, at(0, 2), 1, false), at(0, 0, 'down'));
  // Everything full: around to the same clue.
  assert.deepEqual(nav.nextWord(b, cells('CAT', 'A#O', 'BED'), at(1, 0), 1, true), at(0, 0));
  assert.deepEqual(nav.enterWord(b, g, 3, true), at(2, 1, 'down'));
  assert.deepEqual(nav.enterWord(b, g, 3, false), at(2, 0, 'down'));
});
