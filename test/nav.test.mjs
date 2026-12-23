import test from 'node:test';
import assert from 'node:assert/strict';
import * as nav from '../client/nav.mjs';
import { acrostic } from './acrostics.mjs';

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
// The same, with the given squares marked wrong by Check.
function marked(g, ...squares) {
  for (const [x, y] of squares) g[y][x] = { ...g[y][x], chk: 'wrong' };
  return g;
}
const at = (x, y, dir = 'across') => ({ x, y, dir });
const full = () => cells('CAT', 'A#O', 'BED');

test('typing skips filled squares, wraps round the word, then goes to the next clue', () => {
  assert.deepEqual(nav.enter(b, cells('.A.', '.#.', '...'), at(0, 0), 'C'), { edits: [[0, 0, 'C']], cur: at(2, 0) });
  // Typing over a letter goes to the word's gap too, not over the next letter.
  assert.deepEqual(nav.enter(b, cells('.AC', '.#.', '...'), at(2, 0), 'T').cur, at(0, 0));
  // Filling the word's last gap moves on to the next clue with a gap.
  assert.deepEqual(nav.enter(b, cells('CA.', '.#.', '...'), at(2, 0), 'T').cur, at(0, 2));
  // Retyping a full word just steps along it.
  assert.deepEqual(nav.enter(b, cells('CAT', '.#.', '...'), at(1, 0), 'A'), { edits: [], cur: at(2, 0) });
});

test('with no gaps left, typing steps along the word and stops at its end', () => {
  assert.deepEqual(nav.enter(b, full(), at(0, 0), 'X'), { edits: [[0, 0, 'X']], cur: at(1, 0) });
  assert.equal(nav.enter(b, full(), at(2, 0), 'X').cur, null);
  // Filling the grid's last gap steps on, rather than back to the word's start.
  assert.deepEqual(nav.enter(b, cells('C.T', 'A#O', 'BED'), at(1, 0), 'A').cur, at(2, 0));
});

test('locked squares keep their letter but typing still moves on', () => {
  assert.deepEqual(nav.enter(b, cells('.a.', '.#.', '...'), at(1, 0), 'X'), { edits: [], cur: at(2, 0) });
  assert.deepEqual(nav.enter(b, cells('CaT', 'A#O', 'BED'), at(1, 0), 'A'), { edits: [], cur: at(2, 0) });
});

test('a rebus left by moving away is entered without moving; an empty one clears', () => {
  assert.deepEqual(nav.enter(b, cells('...', '.#.', '...'), at(0, 0), 'HEART', false), { edits: [[0, 0, 'HEART']], cur: null });
  assert.deepEqual(nav.enter(b, cells('C..', '.#.', '...'), at(0, 0), ''), { edits: [[0, 0, '']], cur: null });
});

test('squares marked wrong by Check are gaps, until a new letter goes in', () => {
  // Fixing one moves on to the word's next wrong square...
  assert.deepEqual(nav.enter(b, marked(full(), [0, 0], [2, 0]), at(0, 0), 'X'), { edits: [[0, 0, 'X']], cur: at(2, 0) });
  // ...and fixing the word's last one, to the next clue with one.
  assert.deepEqual(nav.enter(b, marked(full(), [1, 0], [2, 2]), at(1, 0), 'O').cur, at(2, 2));
  // The same wrong letter again changes nothing, and steps on.
  assert.deepEqual(nav.enter(b, marked(full(), [1, 0], [2, 2]), at(1, 0), 'A'), { edits: [], cur: at(2, 0) });
});

test('backspace empties the square, or steps back and empties the one before', () => {
  assert.deepEqual(nav.backspace(b, cells('CA.', '.#.', '...'), at(1, 0)), { edits: [[1, 0, '']], cur: null });
  assert.deepEqual(nav.backspace(b, cells('CA.', '.#.', '...'), at(2, 0)), { edits: [[1, 0, '']], cur: at(1, 0) });
  assert.deepEqual(nav.backspace(b, cells('Ca.', '.#.', '...'), at(2, 0)), { edits: [], cur: at(1, 0) });
  assert.deepEqual(nav.backspace(b, cells('...', '.#.', '...'), at(0, 0)), { edits: [], cur: null });
});

test('backspace from the start of a word goes back to where typing jumped from, or the clue before', () => {
  // Typing jumped from the middle of 2-Down to the start of 4-Across.
  assert.deepEqual(nav.backspace(b, cells('CAT', 'A#O', '...'), at(0, 2), at(2, 1, 'down')), { edits: [[2, 1, '']], cur: at(2, 1, 'down') });
  // Without that, the last square of the clue before it in the list: 4-Across, before 1-Down.
  assert.deepEqual(nav.backspace(b, cells('...', '.#.', 'BED'), at(0, 0, 'down')), { edits: [[2, 2, '']], cur: at(2, 2) });
  // A revealed letter there isn't emptied, but the cursor still goes.
  assert.deepEqual(nav.backspace(b, cells('...', '.#.', 'BEd'), at(0, 0, 'down')), { edits: [], cur: at(2, 2) });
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

test('next and previous clue skip full words while any clue has a gap', () => {
  const g = cells('CAT', '.#.', '...');
  assert.deepEqual(nav.nextWord(b, g, at(0, 0), 1), at(0, 2));
  assert.deepEqual(nav.nextWord(b, g, at(0, 0), -1), at(2, 1, 'down'));
  assert.deepEqual(nav.enterWord(b, g, 3), at(2, 1, 'down'));
  assert.deepEqual(nav.enterWord(b, g, 0), at(0, 0));
  // The only gap left is in the cursor's own word: back to it.
  assert.deepEqual(nav.nextWord(b, cells('C.T', 'A#O', 'BED'), at(0, 0), 1), at(1, 0));
  // Squares marked wrong count, and a clue opens at its first one.
  assert.deepEqual(nav.nextWord(b, marked(full(), [2, 2]), at(0, 0, 'down'), 1), at(2, 2, 'down'));
  assert.deepEqual(nav.enterWord(b, marked(full(), [1, 0]), 0), at(1, 0));
});

test('with no gaps anywhere, next and previous clue go through every clue', () => {
  assert.deepEqual(nav.nextWord(b, full(), at(1, 0), 1), at(0, 2));
  assert.deepEqual(nav.nextWord(b, full(), at(1, 2), 1), at(0, 0, 'down'));
  assert.deepEqual(nav.nextWord(b, full(), at(2, 1, 'down'), 1), at(0, 0));
  assert.deepEqual(nav.nextWord(b, full(), at(1, 0), -1), at(2, 0, 'down'));
  // Revealed letters are never gaps either.
  assert.deepEqual(nav.nextWord(b, cells('cat', 'a#o', 'bed'), at(0, 0), 1), at(0, 2));
});

// I # T H I N K      The answers' squares are here and there: A is FOR, B AI,
// # T H E R E F      C INTER, D THEM and E HIKE, and the acrostic spells FAITH.
// O R E # I # A      THEREFORE runs over the end of a row.
// M # # # # # #
const p = acrostic();
const ab = nav.makeBoard({ ...p, blocks: p.solution.map((row) => row.map((c) => c === null)) });
const [A, B, C, D, E] = p.words;

// Types a word, letter by letter, as the player would. Returns the squares after
// it, a string for each row, and where that leaves the cursor.
function type(b, g, cur, word) {
  let trail = null;
  const stepped = [];
  for (const letter of word) {
    const typed = nav.typeAlong(b, g, cur, letter, trail);
    for (const [x, y, v] of typed.edits) g[y][x] = { v };
    if (typed.stepped) stepped.push(letter);
    cur = typed.cur ?? cur;
    trail = typed.trail;
  }
  return { cells: g.map((row) => row.map((c) => (c ? c.v || '.' : '#')).join('')), cur, stepped: stepped.join('') };
}
const blank = () => cells('.#.....', '#......', '...#.#.', '.######');
const [FOR, AI, INTER, THEM] = [A, B, C, D].map((w) => w.cells);

test('an acrostic: typing goes along the answer, wherever its squares are, and stays where it fills it', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'F').cur, at(...FOR[1], 'down'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'FOR').cur, at(...FOR[2], 'down'));
  // The next letter is the next answer's.
  const on = type(ab, blank(), at(...FOR[0], 'down'), 'FORA');
  assert.deepEqual(on.cur, at(...AI[1], 'down'));
  assert.deepEqual(on.cells, ['.#.....', '#..A..F', 'OR.#.#.', '.######'].map((row, y) => [...row].map((_, x) => {
    const k = [[FOR, 'FOR'], [AI, 'A']].map(([w, s]) => s[w.findIndex(([u, v]) => u === x && v === y)]).find(Boolean);
    return k ?? blank()[y][x]?.v?.padStart(1, '.') ?? '#';
  }).join('')));
  assert.equal(on.stepped, '');
});

test('an acrostic: a letter that’s there already, typed on the way past it, is stepped over', () => {
  const g = () => { const c = blank(); for (const k of [2, 3]) c[INTER[k][1]][INTER[k][0]] = { v: 'INTER'[k] }; return c; };
  const read = ({ cells }) => INTER.map(([x, y]) => cells[y][x]).join('');
  // All of the word, or only what's missing: it comes to the same.
  for (const [word, stepped] of [['INTER', 'TE'], ['INR', ''], ['INTR', 'T']]) {
    const typed = type(ab, g(), at(...INTER[0], 'down'), word);
    assert.equal(read(typed), 'INTER');
    assert.equal(typed.stepped, stepped);
    assert.deepEqual(typed.cur, at(...INTER[4], 'down'));
  }
  // Nothing is stepped over that isn't there, or that the cursor was put past.
  assert.equal(read(type(ab, g(), at(...INTER[4], 'down'), 'T')), '..TET');
  // From a full answer into one that has its first letter.
  const next = blank();
  next[AI[0][1]][AI[0][0]] = { v: 'A' };
  const typed = type(ab, next, at(...FOR[0], 'down'), 'FORAI');
  assert.equal(AI.map(([x, y]) => typed.cells[y][x]).join(''), 'AI');
  assert.equal(typed.stepped, 'A');
});

test('an acrostic: a word of the quotation goes on over the end of a row, and then to the next word', () => {
  const g = cells('I#THINK', '#THERE.', '...#.#.', '.######');
  assert.deepEqual(type(ab, g, at(6, 1, 'across'), 'F').cur, at(0, 2, 'across'));
  const last = cells('I#THINK', '#THEREF', 'OR.#.#.', '.######');
  assert.deepEqual(type(ab, last, at(2, 2, 'across'), 'E').cur, at(4, 2, 'across'));
  // A whole word that's there is typed past with the rest.
  const read = type(ab, cells('.#THINK', '#THEREF', 'O.E#.#A', 'M######'), at(0, 0, 'across'), 'ITHINKTHEREFOREIAM');
  assert.deepEqual(read.cells, ['I#THINK', '#THEREF', 'ORE#I#A', 'M######']);
  assert.equal(read.stepped, 'THINKTHEREFOE');
});

test('an acrostic: from the acrostic, typing goes on to the clues', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'F').cur, at(...AI[0], 'acrostic'));
  const row = type(ab, blank(), at(...FOR[0], 'acrostic'), 'FAITH');
  assert.deepEqual(row.cur, at(...E.cells[0], 'acrostic'));
  // On into the first of them, which has its first letter now.
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'FAITHFO').cur, at(...FOR[2], 'down'));
});

test('an acrostic: with nothing left to fill, a letter typed goes in where the player is', () => {
  const g = cells('I#THINK', '#THEREF', 'ORE#I#A', 'M######');
  assert.deepEqual(nav.typeAlong(ab, g, at(...THEM[0], 'down'), 'X', null).edits, [[...THEM[0], 'X']]);
  g[THEM[3][1]][THEM[3][0]] = { v: '' };
  const { cur } = type(ab, g, at(...THEM[3], 'down'), 'N');
  assert.deepEqual(cur, at(...THEM[3], 'down'));
});

test('an acrostic: Space turns between the answer and the quotation, and from the acrostic to the answer', () => {
  const [x, y] = D.cells[0];
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'down')), at(x, y, 'across'));
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'across')), at(x, y, 'down'));
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'acrostic')), at(x, y, 'down'));
});

test('an acrostic: arrows go to the next square on the board, and along the acrostic follow its row', () => {
  assert.deepEqual(nav.arrow(ab, at(0, 0, 'down'), 1, 0), at(2, 0, 'down'));
  assert.deepEqual(nav.arrow(ab, at(2, 0, 'across'), 0, 1), at(2, 1, 'across'));
  assert.deepEqual(nav.arrow(ab, at(...B.cells[0], 'acrostic'), 1, 0), at(...C.cells[0], 'acrostic'));
  assert.deepEqual(nav.arrow(ab, at(...B.cells[0], 'acrostic'), -1, 0), at(...A.cells[0], 'acrostic'));
  assert.equal(nav.arrow(ab, at(...A.cells[0], 'acrostic'), -1, 0), null);
  assert.equal(nav.arrow(ab, at(...E.cells[0], 'acrostic'), 1, 0), null);
});

test('an acrostic: Tab goes through the clues, from wherever the player is', () => {
  const blank = cells('.#.....', '#......', '...#.#.', '.######');
  assert.deepEqual(nav.nextWord(ab, blank, at(...A.cells[1], 'down'), 1), at(...B.cells[0], 'down'));
  assert.deepEqual(nav.nextWord(ab, blank, at(...A.cells[0], 'down'), -1), at(...E.cells[0], 'down'));
  // From a word of the quotation, or the acrostic: on from that square's clue.
  assert.deepEqual(nav.nextWord(ab, blank, at(...C.cells[1], 'across'), 1), at(...D.cells[0], 'down'));
  assert.deepEqual(nav.nextWord(ab, blank, at(...C.cells[0], 'acrostic'), 1), at(...D.cells[0], 'down'));
});

test('an acrostic: backspace goes back along the answer, and from its start into the one before', () => {
  const g = cells('I#.....', '#.....F', 'OR.#.#A', '.######');
  assert.deepEqual(nav.backspace(ab, g, at(...C.cells[0], 'down')), { edits: [[...B.cells[1], '']], cur: at(...B.cells[1], 'down') });
  assert.deepEqual(nav.backspace(ab, g, at(...C.cells[1], 'down')), { edits: [], cur: at(...C.cells[0], 'down') });
  assert.deepEqual(nav.backspace(ab, cells('.#.....', '#......', '...#.#.', '.######'), at(...A.cells[0], 'acrostic')), { edits: [], cur: null });
});
