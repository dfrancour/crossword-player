import test from 'node:test';
import assert from 'node:assert/strict';
import * as nav from '../client/nav.mjs';
import { TYPISTS, solve } from './typists.mjs';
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
// it, a string for each row, where that leaves the cursor, and which letters
// were stepped over.
function type(b, g, cur, word, trail = null) {
  const stepped = [];
  for (const letter of word) {
    const typed = nav.typeAlong(b, g, cur, letter, trail);
    for (const [x, y, v] of typed.edits) g[y][x] = { v };
    if (typed.stepped) stepped.push(letter);
    cur = typed.cur ?? cur;
    trail = typed.trail;
  }
  return { cells: shown(g), cur, trail, stepped: stepped.join('') };
}
const shown = (g) => g.map((row) => row.map((c) => (c ? c.v || '.' : '#')).join(''));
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
// By its clue, as the player would choose it.
const choose = (g, word) => { const cur = nav.enterWord(ab, g, word.i); return [cur, nav.setOut(ab, g, cur, true)]; };

test('an acrostic: typing goes along the answer, wherever its squares are, and on to the next once it’s full', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'F').cur, at(...FOR[1], 'down'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'down'), 'FOR').cur, at(...AI[0], 'down'));
  const on = type(ab, blank(), at(...FOR[0], 'down'), 'FORA');
  assert.deepEqual(on.cur, at(...AI[1], 'down'));
  assert.equal(reads(on.cells, FOR, AI), 'FOR A.');
  assert.equal(on.stepped, '');
});

test('an acrostic: a letter that’s there already, typed on the way past it, is stepped over', () => {
  // All of the word, or only what's missing and on to the next (whose T could be
  // this one's, till the H): it comes to the same.
  for (const [word, stepped] of [['INTERTH', 'TER'], ['INTH', 'T']]) {
    const typed = type(ab, having(INTER, '..TER'), at(...INTER[0], 'down'), word);
    assert.equal(reads(typed.cells, INTER, THEM), 'INTER TH..', word);
    assert.equal(typed.stepped, stepped);
  }
  // From a full answer into one that has its first letter.
  const typed = type(ab, having(AI, 'A.'), at(...FOR[0], 'down'), 'FORAI');
  assert.equal(reads(typed.cells, FOR, AI), 'FOR AI');
  assert.equal(typed.stepped, 'A');
  // INTE, and it's full; then the next, which has its T.
  assert.equal(reads(type(ab, having(INTER, '....R', THEM, 'T...'), at(...INTER[0], 'down'), 'INTETHEM').cells, INTER, THEM), 'INTER THEM');
});

test('an acrostic: a word of the quotation goes on over the end of a row, and then to the next word', () => {
  const g = cells('I#THINK', '#THERE.', '...#.#.', '.######');
  assert.deepEqual(type(ab, g, at(6, 1, 'across'), 'F').cur, at(0, 2, 'across'));
  const last = cells('I#THINK', '#THEREF', 'OR.#.#.', '.######');
  assert.deepEqual(type(ab, last, at(2, 2, 'across'), 'E').cur, at(4, 2, 'across'));
  // Whole words that are there are typed past with the rest, or passed by.
  const there = () => cells('.#THINK', '#THEREF', 'O.E#.#A', 'M######');
  for (const [said, stepped] of [['ITHINKTHEREFOREIAM', 'THINKTHEREFOE'], ['ITHEREFOREIAM', 'THEREFOE'], ['ITHINKTHEREFORE', 'THINKTHEREFOE'], ['IRI', '']]) {
    const read = type(ab, there(), at(0, 0, 'across'), said);
    assert.equal(read.stepped.slice(0, stepped.length), stepped, said);
    assert.deepEqual(read.cells.slice(0, 2).concat(read.cells[2].slice(0, 3)), ['I#THINK', '#THEREF', 'ORE'], said);
  }
});

test('an acrostic: from the acrostic, typing goes on to the first clue with anything missing', () => {
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'F').cur, at(...AI[0], 'acrostic'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'FAITH').cur, at(...FOR[1], 'down'));
  assert.deepEqual(type(ab, blank(), at(...FOR[0], 'acrostic'), 'FAITHFO').cur, at(...FOR[2], 'down'));
  // Whichever square of the row was the last to be filled.
  const g = having(AI, 'A', THEM, 'T', HIKE, 'H');
  const row = type(ab, g, at(...FOR[0], 'acrostic'), 'FAITHFOR');
  assert.equal(reads(row.cells, FOR, INTER), 'FOR I....');
  // Each letter is told apart by which way it was typed.
  const one = type(ab, having(AI, 'A', INTER, 'I', THEM, 'T'), at(...FOR[0], 'acrostic'), 'FAIT');
  assert.deepEqual(nav.typeAlong(ab, having(FOR, 'F', AI, 'A', INTER, 'I', THEM, 'T'), one.cur, 'H', one.trail).ways, ['acrostic']);
});

test('an acrostic: with nothing left to fill, a letter goes where the cursor is', () => {
  const g = cells('I#THINK', '#THEREF', 'ORE#I#A', 'M######');
  assert.deepEqual(nav.typeAlong(ab, g, at(...THEM[0], 'down'), 'X', null).edits, [[...THEM[0], 'X']]);
  g[THEM[2][1]][THEM[2][0]] = { v: '' };
  const last = type(ab, g, at(...THEM[2], 'down'), 'E');
  assert.deepEqual(last.cur, at(...THEM[2], 'down'));
  assert.equal(type(ab, g, last.cur, 'M', last.trail).stepped, 'M');
  // The right one over a wrong one: at the end of its answer, and before that.
  const wrong = type(ab, g, last.cur, 'X', last.trail);
  assert.equal(reads(wrong.cells, THEM), 'THXM');
  assert.equal(reads(type(ab, g, at(...THEM[2], 'down'), 'E').cells, THEM), 'THEM');
  const end = having(FOR, 'FOR', AI, 'AI', INTER, 'INTER', THEM, 'THEM', HIKE, 'HIK'), said = type(ab, end, at(...HIKE[3], 'down'), 'XE');
  assert.equal(reads(said.cells, HIKE), 'HIKE');
  assert.deepEqual(said.cur, at(...HIKE[3], 'down'));
  // Someone else fills the last of them as the player types the word: it's typed past.
  const m = having(FOR, 'FOR', AI, 'AI', INTER, 'INTER', THEM, 'THEM'), two = type(ab, m, at(...HIKE[0], 'down'), 'HI');
  for (const k of [2, 3]) m[HIKE[k][1]][HIKE[k][0]] = { v: 'HIKE'[k] };
  assert.equal(reads(type(ab, m, two.cur, 'KE', two.trail).cells, HIKE), 'HIKE');
  // One put right at the end of its answer can be put right again.
  const fixed = type(ab, g, at(...THEM[3], 'down'), 'N');
  assert.equal(reads(type(ab, g, fixed.cur, 'M', fixed.trail).cells, THEM), 'THEM');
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

test('an acrostic: a letter marked wrong is a gap, and one that’s right is never typed over', () => {
  const g = having(FOR, 'FXR');
  g[FOR[1][1]][FOR[1][0]].chk = 'wrong';
  const [cur, trail] = choose(g, A);
  assert.deepEqual(cur, at(...FOR[1], 'down'));
  assert.equal(reads(type(ab, g, cur, 'FOR', trail).cells, FOR), 'FOR');
});

test('an acrostic: a letter that’s marked wrong once the player is past it is typed for as well', () => {
  const g = having(INTER, 'IX...'), [cur, trail] = choose(g, C);
  g[INTER[1][1]][INTER[1][0]].chk = 'wrong';
  const typed = type(ab, g, cur, 'INTER', trail);
  assert.equal(reads(typed.cells, INTER, THEM), 'INTER ....');
  assert.deepEqual(typed.cur, at(...THEM[0], 'down'));
});

test('an acrostic: it begins at the first clue with a gap, which may be typed from its start', () => {
  for (const [there, k] of [['', 0], ['F', 1], ['.O', 0], ['FO', 2]]) assert.deepEqual(nav.begin(ab, having(FOR, there)), at(...FOR[k], 'down'), there);
  assert.deepEqual(nav.begin(ab, having(FOR, 'FOR', AI, 'A')), at(...AI[1], 'down'));
  assert.deepEqual(nav.begin(ab, having(FOR, 'FOR', AI, 'AI', INTER, 'INTER', THEM, 'THEM', HIKE, 'HIKE')), at(...FOR[0], 'down'));
  // Someone else has begun on it before the player's first key.
  for (const said of ['FOR', 'R']) {
    const g = blank(), cur = nav.begin(ab, g), trail = nav.setOut(ab, g, cur, true);
    for (const k of [0, 1]) g[FOR[k][1]][FOR[k][0]] = { v: 'FO'[k] };
    assert.equal(reads(type(ab, g, cur, said, trail).cells, FOR), 'FOR', said);
  }
});

test('an acrostic: a square someone else fills first is stepped over, or passed by', () => {
  for (const said of ['RAI', 'AI']) {
    const g = blank(), { cur, trail } = type(ab, g, at(...FOR[0], 'down'), 'FO');
    g[FOR[2][1]][FOR[2][0]] = { v: 'R' };
    assert.equal(reads(type(ab, g, cur, said, trail).cells, FOR, AI), 'FOR AI', said);
  }
  // In the middle of an answer too.
  const m = blank(), one = type(ab, m, at(...FOR[0], 'down'), 'F');
  m[FOR[1][1]][FOR[1][0]] = { v: 'O' };
  assert.equal(reads(type(ab, m, one.cur, 'R', one.trail).cells, FOR), 'FOR');
  // They fill all that's left, and the player goes on to the next, which has its T.
  const g = having(THEM, 'T...'), { cur, trail } = type(ab, g, at(...INTER[0], 'down'), 'INT');
  for (const k of [3, 4]) g[INTER[k][1]][INTER[k][0]] = { v: 'INTER'[k] };
  assert.equal(reads(type(ab, g, cur, 'THEM', trail).cells, INTER, THEM), 'INTER THEM');
});

test('an acrostic: a clue that’s chosen may be typed from its first letter, a square from where it is', () => {
  const g = () => having(INTER, 'IN...');
  const [cur, trail] = choose(g(), C);
  assert.deepEqual(cur, at(...INTER[2], 'down'));
  for (const word of ['INTER', 'TER']) assert.equal(reads(type(ab, g(), cur, word, trail).cells, INTER), 'INTER');
  assert.equal(reads(type(ab, g(), cur, 'IN', nav.setOut(ab, g(), cur)).cells, INTER), 'ININ.');
});

test('an acrostic: letters taken for ones that were there go in once it’s clear they were missing', () => {
  // Of .ED.. they type S, E and A: the E is there, until the A says otherwise.
  const g = () => having(INTER, '.ED..'), cur = at(...INTER[0], 'down');
  assert.equal(reads(type(ab, g(), cur, 'SEA').cells, INTER), 'SEDEA');
  assert.equal(reads(type(ab, g(), cur, 'SEDEA').cells, INTER), 'SEDEA');
  // One by itself can't be told, till it's typed again.
  assert.equal(reads(type(ab, having(INTER, '.E...'), cur, 'SE').cells, INTER), 'SE...');
  assert.equal(reads(type(ab, having(INTER, '.E...'), cur, 'SEE').cells, INTER), 'SEE..');
  // Whoever goes from gap to gap in a word is filling gaps: here the N is another.
  assert.equal(reads(type(ab, having(INTER, '.N.N.'), cur, 'ITN').cells, INTER), 'INTNN');
  // But they may type all of the next word, as may whoever only begins at a gap.
  assert.equal(reads(type(ab, having(INTER, '.N.E.', THEM, 'T...'), cur, 'ITRTHEM').cells, INTER, THEM), 'INTER THEM');
  const end = having(INTER, 'INTE.', THEM, 'T...');
  const [last, trail] = choose(end, C);
  assert.equal(reads(type(ab, end, last, 'RTHEM', trail).cells, INTER, THEM), 'INTER THEM');
});

test('an acrostic: over a letter that’s changed, typing goes square by square till a gap', () => {
  const press = at(...INTER[1], 'down');
  const g = having(INTER, 'IXXER'), one = type(ab, g, press, 'N');
  assert.deepEqual(one.cur, at(...INTER[2], 'down'));
  assert.equal(reads(type(ab, g, one.cur, 'TER', one.trail).cells, INTER), 'INTER');
  // From a gap on nothing more is typed over.
  const h = having(INTER, 'IX.E.'), gap = type(ab, h, press, 'NT');
  assert.deepEqual(gap.cur, at(...INTER[4], 'down'));
  assert.equal(reads(type(ab, h, gap.cur, 'R', gap.trail).cells, INTER), 'INTER');
  // Nor in the next word.
  assert.deepEqual(type(ab, having(INTER, 'INTEX', THEM, 'T...'), at(...INTER[4], 'down'), 'R').cur, at(...THEM[1], 'down'));
});

test('an acrostic: backspace takes back the last key, and never a letter that was there', () => {
  const g = having(INTER, '.NT..');
  let { cur, trail } = type(ab, g, at(...INTER[0], 'down'), 'INTE');
  const back = (by) => {
    const did = nav.takeBack(ab, g, cur, trail, by);
    for (const [x, y, v] of did.edits) g[y][x] = { v };
    [cur, trail] = [did.cur ?? cur, did.trail];
    return reads(shown(g), INTER);
  };
  assert.equal(back(), 'INT..');
  assert.deepEqual(cur, at(...INTER[3], 'down'));
  assert.equal(back(), 'INT..');
  // The step taken back can be taken again.
  assert.deepEqual(nav.typeAlong(ab, g, cur, 'T', trail).stepped, INTER[2]);
  assert.equal(back(), 'INT..');
  assert.equal(back(), '.NT..');
  assert.deepEqual(cur, at(...INTER[0], 'down'));
  // Typing gone on to the next answer comes back.
  const on = type(ab, blank(), at(...FOR[0], 'down'), 'FOR');
  assert.deepEqual(nav.takeBack(ab, having(FOR, 'FOR'), on.cur, on.trail), { edits: [[...FOR[2], '']], cur: at(...FOR[2], 'down'), trail: type(ab, blank(), at(...FOR[0], 'down'), 'FO').trail });
  // With no key to take back, someone else's letter is gone to first, then emptied.
  const h = having(INTER, 'IN...');
  h[INTER[1][1]][INTER[1][0]].by = 'red';
  const end = at(...INTER[2], 'down'), first = nav.takeBack(ab, h, end, null, 'blue');
  assert.deepEqual([first.edits, first.cur], [[], at(...INTER[1], 'down')]);
  assert.deepEqual(nav.takeBack(ab, h, first.cur, first.trail, 'blue').edits, [[...INTER[1], '']]);
  assert.deepEqual(nav.takeBack(ab, h, end, null, 'red').edits, [[...INTER[1], '']]);
  // And one that came in under the player is only gone to as well.
  const under = nav.setOut(ab, blank(), at(...INTER[1], 'down')), came = nav.takeBack(ab, h, at(...INTER[1], 'down'), under, 'blue');
  assert.deepEqual(came.edits, []);
  assert.deepEqual(nav.takeBack(ab, h, at(...INTER[1], 'down'), came.trail, 'blue').edits, [[...INTER[1], '']]);
});

// Made-up boards, with people typing on them (typists.mjs): how many in a
// hundred end up with a letter in the wrong square, at most. A finished word's
// one letter that's still to be typed can also be the next word's first: whoever
// stops at a full word, or passes full ones by, goes wrong there. And one letter
// in fifteen of those missing is like the next that's there; more often for those
// who type all of the next word (mixed). A second wrong letter past a gap (fixes)
// isn't typed over.
/** @type {Record<string, number>} */
const SPOILED = { every: 0, whole: 0, 'whole across': 2.5, stops: 7, fix: 0, fixes: 36, missing: 22, mixed: 40, 'mixed across': 28 };
const LOST = 2.6; // letters, in wrong squares or missing, over the four words on average
test('an acrostic: whole words seldom go wrong, whoever else is typing, nor what’s missing, and no right letter is typed over', () => {
  const FILLED = [0.2, 0.4, 0.6, 0.8], BOARDS = 250;
  const hands = (p, g) => {
    const b = nav.makeBoard(p);
    let cur, trail;
    return {
      choose(i) { cur = nav.enterWord(b, g, i); trail = nav.setOut(b, g, cur, true); },
      press(...sq) { cur = nav.place(b, ...sq); trail = nav.setOut(b, g, cur); },
      key(letter) { ({ cur, trail } = type(b, g, cur, letter, trail)); },
    };
  };
  for (const [dir, typists] of Object.entries(TYPISTS)) for (const typist of typists) for (const partner of [false, true]) {
    const who = `${typist}, ${dir}${partner ? ', with a partner' : ''}`;
    let wrong = 0, lost = 0;
    for (const fill of FILLED) for (let seed = 1; seed <= BOARDS; seed++) {
      const left = solve(hands, { seed: seed * 7919, typist, dir, fill, partner });
      if (left.wrong) wrong++;
      lost += left.wrong + left.blank;
      assert.equal(left.over, 0, `${who}, ${fill} filled: board ${seed}`);
    }
    const boards = FILLED.length * BOARDS, share = (100 * wrong) / boards;
    assert.ok(share <= (SPOILED[`${typist} ${dir}`] ?? SPOILED[typist]), `${who}: ${share} in a hundred`);
    assert.ok(lost / boards <= LOST, `${who}: ${lost / boards} letters`);
  }
});
