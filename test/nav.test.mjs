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

// Types letters as the player would. Returns the squares after them, a string
// for each row, and where that leaves the cursor.
function type(b, g, cur, letters) {
  for (const letter of letters) {
    const typed = nav.enter(b, g, cur, letter);
    for (const [x, y, v] of typed.edits) g[y][x] = { v };
    cur = typed.cur ?? cur;
  }
  return { cells: g.map((row) => row.map((c) => (c ? c.v || '.' : '#')).join('')), cur };
}
const blank = () => cells('.#.....', '#......', '...#.#.', '.######');
const [FOR, AI, INTER, THEM, HIKE] = [A, B, C, D, E].map((w) => w.cells);
// The letters of an answer, for the squares as type returns them.
const reads = (rows, ...words) => words.map((word) => word.map(([x, y]) => rows[y][x]).join('')).join(' ');
// A blank board, but for some answers, a string for each: INTER, 'IN..R'.
function having(...put) {
  const g = blank();
  for (let k = 0; k < put.length; k += 2) [...put[k + 1]].forEach((v, i) => { const [x, y] = put[k][i]; if (v !== '.') g[y][x] = { v }; });
  return g;
}

test('an acrostic: typing goes along the answer, wherever its squares are, and on to the next once it’s full', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'F').cur, at(...FOR[1], 'down'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'FOR').cur, at(...AI[0], 'down'));
  const on = type(ab, blank(), at(...FOR[0], 'down'), 'FORA');
  assert.deepEqual(on.cur, at(...AI[1], 'down'));
  assert.equal(reads(on.cells, FOR, AI), 'FOR A.');
  // Past the next, if that's full already.
  assert.deepEqual(type(ab, having(AI, 'AI'), at(...FOR[0], 'down'), 'FOR').cur, at(...INTER[0], 'down'));
});

test('an acrostic: only what’s missing is typed, as in a crossword, each letter in the cursor’s square', () => {
  const typed = type(ab, having(INTER, '.N.E.'), at(...INTER[0], 'down'), 'ITR');
  assert.equal(reads(typed.cells, INTER), 'INTER');
  assert.deepEqual(typed.cur, at(...THEM[0], 'down'));
  // A letter like the one that's there goes in the gap all the same.
  assert.equal(reads(type(ab, having(INTER, '.N...'), at(...INTER[0], 'down'), 'IN').cells, INTER), 'INN..');
  // Back to the start of the word for what was left there.
  assert.deepEqual(type(ab, having(INTER, '..TE.'), at(...INTER[4], 'down'), 'R').cur, at(...INTER[0], 'down'));
  // A letter the player goes to is typed over, and then it's on to the next gap.
  const over = type(ab, having(INTER, 'IXTE.'), at(...INTER[1], 'down'), 'N');
  assert.equal(reads(over.cells, INTER), 'INTE.');
  assert.deepEqual(over.cur, at(...INTER[4], 'down'));
});

test('an acrostic: a word of the quotation goes on over the end of a row, and then to the next word', () => {
  const g = cells('I#THINK', '#THERE.', '...#.#.', '.######');
  assert.deepEqual(type(ab, g, at(6, 1, 'across'), 'F').cur, at(0, 2, 'across'));
  const last = cells('I#THINK', '#THEREF', 'OR.#.#.', '.######');
  assert.deepEqual(type(ab, last, at(2, 2, 'across'), 'E').cur, at(4, 2, 'across'));
  // Whole words that are there are passed by, and what was left out isn't.
  assert.deepEqual(type(ab, cells('.#THINK', '#.HEREF', 'ORE#.#A', 'M######'), at(0, 0, 'across'), 'I').cur, at(1, 1, 'across'));
  assert.deepEqual(type(ab, cells('I#THINK', '#.HERE.', 'ORE#.#A', 'M######'), at(6, 1, 'across'), 'F').cur, at(1, 1, 'across'));
});

test('an acrostic: from the acrostic, typing goes on to the first clue with anything missing', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'F').cur, at(...AI[0], 'acrostic'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'FAITH').cur, at(...FOR[1], 'down'));
  // Whichever square of the row was the last to be filled.
  const g = having(AI, 'A', THEM, 'T', HIKE, 'H');
  assert.equal(reads(type(ab, g, at(...FOR[0], 'acrostic'), 'FIOR').cells, FOR, INTER), 'FOR I....');
});

test('an acrostic: with nothing left to fill, a wrong letter is typed over where the cursor is', () => {
  const g = having(FOR, 'FOR', AI, 'AI', INTER, 'INTER', THEM, 'THEM', HIKE, 'HIK.');
  const end = type(ab, g, at(...HIKE[3], 'down'), 'X');
  assert.deepEqual(end.cur, at(...HIKE[3], 'down'));
  assert.equal(reads(type(ab, g, end.cur, 'E').cells, HIKE), 'HIKE');
  assert.deepEqual(type(ab, g, at(...HIKE[0], 'down'), 'H').cur, at(...HIKE[1], 'down'));
});

test('an acrostic: Space turns between the answer and the quotation, and from the acrostic to the answer', () => {
  const [x, y] = D.cells[0];
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'down')), at(x, y, 'across'));
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'across')), at(x, y, 'down'));
  assert.deepEqual(nav.toggleDir(ab, at(x, y, 'acrostic')), at(x, y, 'down'));
});

test('an acrostic: arrows go by where the player is', () => {
  // On the board, to the next square, still along the quotation.
  assert.deepEqual(nav.arrow(ab, at(0, 0, 'across'), 1, 0, blank()), at(2, 0, 'across'));
  assert.deepEqual(nav.arrow(ab, at(2, 0, 'across'), 0, 1, blank()), at(2, 1, 'across'));
  // Left and right as it's read, over the ends of rows and the blocks there.
  for (const [from, to] of [[[6, 0], [1, 1]], [[6, 1], [0, 2]], [[6, 2], [0, 3]]]) {
    assert.deepEqual(nav.arrow(ab, at(...from, 'across'), 1, 0, blank()), at(...to, 'across'));
    assert.deepEqual(nav.arrow(ab, at(...to, 'across'), -1, 0, blank()), at(...from, 'across'));
  }
  // Not round from the quotation's end to its start, nor up and down off the board.
  assert.equal(nav.arrow(ab, at(0, 3, 'across'), 1, 0, blank()), null);
  assert.equal(nav.arrow(ab, at(0, 0, 'across'), -1, 0, blank()), null);
  assert.equal(nav.arrow(ab, at(2, 0, 'across'), 0, -1, blank()), null);
  assert.equal(nav.arrow(ab, at(0, 3, 'across'), 0, 1, blank()), null);
  // Along an answer, over its ends into the next one's first square or the last
  // of the one before; and to the clue before or after, full or not, at its first gap.
  assert.deepEqual(nav.arrow(ab, at(...INTER[1], 'down'), 1, 0, blank()), at(...INTER[2], 'down'));
  assert.deepEqual(nav.arrow(ab, at(...INTER[1], 'down'), -1, 0, blank()), at(...INTER[0], 'down'));
  assert.deepEqual(nav.arrow(ab, at(...INTER[0], 'down'), -1, 0, having(AI, 'AI')), at(...AI.at(-1), 'down'));
  assert.deepEqual(nav.arrow(ab, at(...INTER[4], 'down'), 1, 0, having(THEM, 'TH')), at(...THEM[0], 'down'));
  assert.equal(nav.arrow(ab, at(...FOR[0], 'down'), -1, 0, blank()), null);
  assert.equal(nav.arrow(ab, at(...HIKE.at(-1), 'down'), 1, 0, blank()), null);
  assert.deepEqual(nav.arrow(ab, at(...INTER[1], 'down'), 0, 1, having(THEM, 'TH')), at(...THEM[2], 'down'));
  assert.deepEqual(nav.arrow(ab, at(...INTER[1], 'down'), 0, -1, having(AI, 'AI')), at(...AI[0], 'down'));
  assert.equal(nav.arrow(ab, at(...FOR[1], 'down'), 0, -1, blank()), null);
  assert.equal(nav.arrow(ab, at(...HIKE[1], 'down'), 0, 1, blank()), null);
  // Along the acrostic, and off it onto the board.
  assert.deepEqual(nav.arrow(ab, at(...B.cells[0], 'acrostic'), 1, 0), at(...C.cells[0], 'acrostic'));
  assert.deepEqual(nav.arrow(ab, at(...B.cells[0], 'acrostic'), -1, 0), at(...A.cells[0], 'acrostic'));
  assert.equal(nav.arrow(ab, at(...A.cells[0], 'acrostic'), -1, 0), null);
  assert.equal(nav.arrow(ab, at(...E.cells[0], 'acrostic'), 1, 0), null);
  assert.deepEqual(nav.arrow(ab, at(...A.cells[0], 'acrostic'), 0, -1), at(6, 0, 'across'));
});

test('an acrostic: Tab goes through the clues, from an answer and from the acrostic', () => {
  assert.deepEqual(nav.nextWord(ab, blank(), at(...FOR[1], 'down'), 1), at(...AI[0], 'down'));
  assert.deepEqual(nav.nextWord(ab, blank(), at(...FOR[0], 'down'), -1), at(...HIKE[0], 'down'));
  // From the acrostic, on from that square's clue, or back.
  assert.deepEqual(nav.nextWord(ab, blank(), at(...INTER[0], 'acrostic'), 1), at(...THEM[0], 'down'));
  assert.deepEqual(nav.nextWord(ab, blank(), at(...INTER[0], 'acrostic'), -1), at(...AI[0], 'down'));
});

test('an acrostic: Tab on the board goes through the quotation’s words, as through a crossword’s', () => {
  /** From a square of the quotation, to one. */
  const goes = (g, from, delta, to) => assert.deepEqual(nav.nextWord(ab, g, at(...from), delta), at(...to));
  // I, THINK, THEREFORE, I and AM, two of them over the end of a row.
  goes(blank(), [4, 0], 1, [1, 1]);
  goes(blank(), [1, 2], 1, [4, 2]);
  goes(blank(), [1, 2], -1, [2, 0]);
  // Round the ends.
  goes(blank(), [0, 3], 1, [0, 0]);
  goes(blank(), [0, 0], -1, [6, 2]);
  // Past full words, to the first gap of one that isn't.
  const some = () => cells('I#THINK', '#THER..', '...#I#A', '.######');
  goes(some(), [0, 0], 1, [5, 1]);
  goes(some(), [1, 2], 1, [0, 3]);
  goes(some(), [0, 3], -1, [5, 1]);
  goes(some(), [0, 3], 1, [5, 1]);
  // A letter marked wrong is a gap.
  goes(marked(some(), [4, 0]), [0, 0], 1, [4, 0]);
  // With none anywhere, each word in turn, from its start.
  const all = cells('I#THINK', '#THEREF', 'ORE#I#A', 'M######');
  goes(all, [0, 0], 1, [2, 0]);
  goes(all, [1, 2], -1, [2, 0]);
  goes(all, [0, 3], 1, [0, 0]);
});

test('an acrostic: backspace goes back along the answer, and from its start into the one before', () => {
  const g = cells('I#.....', '#.....F', 'OR.#.#A', '.######');
  assert.deepEqual(nav.backspace(ab, g, at(...C.cells[0], 'down')), { edits: [[...B.cells[1], '']], cur: at(...B.cells[1], 'down') });
  assert.deepEqual(nav.backspace(ab, g, at(...C.cells[1], 'down')), { edits: [], cur: at(...C.cells[0], 'down') });
  assert.deepEqual(nav.backspace(ab, cells('.#.....', '#......', '...#.#.', '.######'), at(...A.cells[0], 'acrostic')), { edits: [], cur: null });
});

test('an acrostic: backspace goes back to where typing came from', () => {
  // From one answer to the next, from the acrostic to a clue, and from word to word.
  for (const [from, to] of [[at(...FOR[2], 'down'), at(...AI[0], 'down')], [at(...HIKE[0], 'acrostic'), at(...FOR[0], 'down')], [at(6, 0, 'across'), at(1, 1, 'across')]]) {
    const g = blank();
    g[from.y][from.x] = { v: 'X' };
    assert.deepEqual(nav.backspace(ab, g, to, from), { edits: [[from.x, from.y, '']], cur: from });
  }
});

test('an acrostic: a player starts at the first clue with a gap', () => {
  for (const [there, k] of [['', 0], ['F', 1], ['.O', 0], ['FO', 2]]) assert.deepEqual(nav.begin(ab, having(FOR, there)), at(...FOR[k], 'down'), there);
  assert.deepEqual(nav.begin(ab, having(FOR, 'FOR', AI, 'A')), at(...AI[1], 'down'));
  assert.deepEqual(nav.begin(ab, having(FOR, 'FOR', AI, 'AI', INTER, 'INTER', THEM, 'THEM', HIKE, 'HIKE')), at(...FOR[0], 'down'));
});

test('an acrostic: a letter marked wrong is a gap', () => {
  const g = having(FOR, 'FXR');
  g[FOR[1][1]][FOR[1][0]].chk = 'wrong';
  assert.deepEqual(nav.enterWord(ab, g, A.i), at(...FOR[1], 'down'));
  const typed = type(ab, g, at(...FOR[1], 'down'), 'O');
  assert.equal(reads(typed.cells, FOR), 'FOR');
  assert.deepEqual(typed.cur, at(...AI[0], 'down'));
});
