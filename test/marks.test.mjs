// What a check and a reveal say to a screen reader (client/marks.mjs), from the
// real room's messages, in the order it sends them.
import test from 'node:test';
import assert from 'node:assert/strict';
import { wordIndex } from '../core/grid.mjs';
import { Room } from '../core/room.mjs';
import { readingOf } from '../client/kinds.mjs';
import { checkSays, markOf } from '../client/marks.mjs';
import { acrostic } from './acrostics.mjs';

// Every row and every column a word, and every letter an A.
function open(size) {
  const line = [...Array(size).keys()];
  return {
    w: size, h: size, solution: line.map(() => line.map(() => 'A')), styles: {}, preRevealed: [],
    words: [
      ...line.map((y) => ({ dir: 'across', num: String(y ? size + y : 1), clue: '', cells: line.map((x) => [x, y]), linked: [] })),
      ...line.map((x) => ({ dir: 'down', num: String(x + 1), clue: '', cells: line.map((y) => [x, y]), linked: [] })),
    ].map((w, i) => ({ i, ...w })),
  };
}

const settle = () => new Promise((r) => setImmediate(r));

// A player alone in a room: asks for something, and has what came of it.
async function solving(puzzle) {
  const room = new Room(puzzle), wordAt = wordIndex(puzzle.w, puzzle.h, puzzle.words);
  let inbox = [];
  const me = { identity: 'me', name: 'Me', lastSeq: 0, send: (m) => inbox.push(m), close() {} };
  room.join(me);
  room.handle(me, { t: 'start' });
  return async (msg) => {
    await settle();
    inbox = [];
    room.handle(me, msg);
    await settle();
    const at = inbox.findIndex((m) => m.t === 'event'), then = inbox.findIndex((m) => m.t === 'state');
    const { cells } = inbox[then];
    const now = { cells, wordOf: (x, y, dir) => puzzle.words[wordAt[dir][y][x]] };
    return { cells, event: inbox[at], first: at < then, says: at < 0 ? null : checkSays(inbox[at], now, readingOf(puzzle)) };
  };
}
const check = (scope, x = 0, y = 0, dir = 'across') => ({ t: 'check', scope, x, y, dir });

test('a check says what it marked: a square, a word, the puzzle', async () => {
  const ask = await solving(open(5)); // all A
  await ask({ t: 'set', cells: [[0, 0, 'A'], [1, 0, 'X'], [3, 0, 'Y'], [0, 1, 'A']] });
  const one = await ask(check('square'));
  assert.ok(one.first, 'the room says who asked before it has the marks');
  assert.equal(one.says, 'A, right');
  assert.equal((await ask(check('square', 1))).says, 'X, wrong');
  // As much of it as has been filled in, and not how much of that is new.
  assert.equal((await ask(check('word'))).says, '1 across: 1 right, 2 wrong, squares 2 and 4');
  assert.equal((await ask(check('word', 0, 0, 'down'))).says, '1 down: 2 right');
  await ask({ t: 'set', cells: [[3, 0, 'A']] });
  assert.equal((await ask(check('word'))).says, '1 across: 2 right, 1 wrong, square 2');
  assert.equal((await ask(check('puzzle'))).says, 'The puzzle: 3 right, 1 wrong');
  // Nothing to look at, so nothing's said.
  assert.equal((await ask(check('word', 0, 4))).event, undefined);
});

test('an acrostic’s words are said by its own names', async () => {
  const puzzle = acrostic(), ask = await solving(puzzle);
  const [clue] = puzzle.words.filter((w) => w.dir === 'down'), [[x, y], [u, v]] = clue.cells; // FOR
  await ask({ t: 'set', cells: [[x, y, 'F'], [u, v, 'X']] });
  assert.equal((await ask(check('word', x, y, 'down'))).says, 'Clue A: 1 right, 1 wrong, square 2');
  // THEREFORE, over the end of a row.
  assert.equal((await ask(check('word', u, v, 'across'))).says, 'A word of the quotation: 1 right, 1 wrong, square 7');
  assert.equal((await ask(check('word', x, y, 'acrostic'))).says, 'The acrostic: 1 right');
  assert.equal((await ask(check('puzzle'))).says, 'The puzzle: 1 right, 1 wrong');
});

test('letters typed over since say nothing', () => {
  const now = { cells: [[{ v: 'B' }, { v: 'A', o: 'revealed' }, null]], wordOf: () => undefined };
  assert.equal(checkSays({ scope: 'square', x: 0, y: 0 }, now, readingOf({})), '');
  assert.equal(checkSays({ scope: 'puzzle' }, now, readingOf({})), '');
});

test('a square says how it’s marked, and a given one isn’t', async () => {
  const puzzle = { ...open(3), preRevealed: [[2, 2]] }, ask = await solving(puzzle);
  await ask({ t: 'set', cells: [[0, 0, 'A'], [1, 0, 'X']] });
  assert.equal(markOf((await ask(check('square', 0, 1))).cells[0][0]), '');
  const { cells } = await ask(check('puzzle'));
  assert.deepEqual([cells[0][0], cells[0][1], cells[0][2], cells[2][2]].map(markOf), ['right', 'wrong', '', '']);
  const revealed = await ask({ t: 'reveal', scope: 'square', x: 1, y: 0, dir: 'across' });
  assert.equal(markOf(revealed.cells[0][1]), 'revealed');
});
