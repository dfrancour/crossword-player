// What the player's keys and presses do to the grid (client/cursor.mjs), with
// the page's own part of it standing in: the squares, and what's drawn.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createCursor } from '../client/cursor.mjs';
import { readingOf } from '../client/kinds.mjs';
import * as nav from '../client/nav.mjs';
import { acrostic } from './acrostics.mjs';

// As a page has it: its black squares, and no answers.
const quote = () => {
  const { solution, ...puzzle } = acrostic();
  return { ...puzzle, blocks: solution.map((row) => row.map((v) => v === null)) };
};
const at = (x, y, dir = 'across') => ({ x, y, dir });
// Two words across, one over the other, and the two down through them.
const square = {
  w: 2, h: 2, kind: 'crossword', blocks: [[false, false], [false, false]],
  words: [
    { i: 0, dir: 'across', num: '1', cells: [[0, 0], [1, 0]] },
    { i: 1, dir: 'across', num: '3', cells: [[0, 1], [1, 1]] },
    { i: 2, dir: 'down', num: '1', cells: [[0, 0], [0, 1]] },
    { i: 3, dir: 'down', num: '2', cells: [[1, 0], [1, 1]] },
  ],
};

function playing(puzzle) {
  const grid = nav.makeBoard(puzzle);
  const page = {
    cells: puzzle.blocks.map((row) => row.map((b) => (b ? null : { v: '' }))),
    snap: { started: true, paused: false }, edits: true, arriving: false, drawn: 0, filled: [],
    letters: () => page.cells.map((row) => row.map((c) => (c ? c.v || '.' : '#')).join('')),
  };
  const cursor = createCursor({
    puzzle, grid, reading: readingOf(puzzle), now: page,
    canEdit: () => page.edits, arriving: () => page.arriving,
    enter(list) {
      const empty = list.filter(([x, y, v]) => v && !page.cells[y][x].v);
      for (const [x, y, v] of list) page.cells[y][x] = { v };
      return empty.map(([x, y]) => [x, y]);
    },
    onFilled: (squares) => page.filled.push(...squares),
    onMoved() {},
    render: () => { page.drawn++; },
  });
  return { cursor, page };
}

test('a letter that goes on to the next word is taken back from there', () => {
  const { cursor, page } = playing(square), { keys } = cursor;
  keys.letter('A');
  assert.deepEqual([cursor.at, page.drawn], [at(1, 0), 1]); // the letter and the move, drawn once
  keys.letter('B');
  assert.deepEqual([page.letters(), cursor.at], [['AB', '..'], at(0, 1)]);
  assert.deepEqual(page.filled, [[0, 0], [1, 0]]);
  keys.back();
  assert.deepEqual([page.letters(), cursor.at], [['A.', '..'], at(1, 0)]);
});

test('several letters go in one square when it’s done, or left', () => {
  const { cursor, page } = playing(square), { keys } = cursor;
  keys.rebus();
  for (const ch of 'INK') keys.letter(ch);
  keys.back();
  assert.deepEqual([cursor.rebus, page.letters()], ['IN', ['..', '..']]);
  keys.rebus();
  assert.deepEqual([cursor.rebus, page.letters(), cursor.at], [null, ['IN.', '..'], at(1, 0)]);
  keys.rebus();
  for (const ch of 'TO') keys.letter(ch);
  cursor.press(0, 1); // elsewhere: it's entered, and that's where they go
  assert.deepEqual([cursor.rebus, page.letters(), cursor.at], [null, ['INTO', '..'], at(0, 1)]);
  // Paused halfway, it's gone.
  keys.rebus();
  keys.letter('X');
  cursor.drop();
  assert.deepEqual([cursor.rebus, page.letters()], [null, ['INTO', '..']]);
});

test('nothing is typed while it can’t be, and nothing moves till the board is in', () => {
  const { cursor, page } = playing(square), { keys } = cursor;
  page.edits = false;
  for (const key of ['back', 'clear', 'rebus']) keys[key]();
  keys.letter('A');
  assert.deepEqual([page.letters(), cursor.rebus, page.drawn], [['..', '..'], null, 0]);
  keys.arrow(1, 0); // looking around is fine
  assert.deepEqual(cursor.at, at(1, 0));
  page.arriving = true;
  cursor.press(0, 0);
  keys.next(1);
  assert.deepEqual(cursor.at, at(1, 0));
});

test('pressing the player’s own square turns, but never on an acrostic’s board', () => {
  const { cursor } = playing(square);
  cursor.press(0, 0);
  assert.deepEqual(cursor.at, at(0, 0, 'down'));
  const quoted = playing(quote()).cursor;
  const [x, y] = [quoted.at.x, quoted.at.y];
  for (let i = 0; i < 2; i++) {
    quoted.press(x, y);
    assert.deepEqual(quoted.at, at(x, y));
  }
});

test('an acrostic’s clue keeps the player in their square, and another’s is entered at its first gap', () => {
  const puzzle = quote(), { cursor } = playing(puzzle), [, , inter, them] = puzzle.words;
  const [x, y] = inter.cells[3];
  cursor.press(x, y);
  for (const go of [() => cursor.toWord(inter.i), cursor.keys.turn]) {
    go();
    assert.deepEqual(cursor.at, at(x, y, 'down'));
    cursor.keys.turn();
    assert.deepEqual(cursor.at, at(x, y));
  }
  cursor.toWord(them.i);
  assert.deepEqual(cursor.at, at(...them.cells[0], 'down'));
  // A crossword's is always entered there.
  const crossed = playing(square).cursor;
  crossed.press(1, 1);
  crossed.toWord(3);
  assert.deepEqual(crossed.at, at(1, 0, 'down'));
});

test('an acrostic is begun once, at its first gap', () => {
  const puzzle = quote(), { cursor, page } = playing(puzzle);
  page.snap.started = false;
  assert.equal(cursor.setOut(), false);
  page.snap.started = true;
  const [x, y] = puzzle.words.find((w) => w.dir === cursor.at.dir).cells[0];
  page.cells[y][x] = { v: 'A' };
  assert.equal(cursor.setOut(), true);
  assert.notDeepEqual([cursor.at.x, cursor.at.y], [x, y]);
  assert.equal(cursor.setOut(), false);
  assert.equal(playing(square).cursor.setOut(), false);
});
