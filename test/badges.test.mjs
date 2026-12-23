import test from 'node:test';
import assert from 'node:assert/strict';
import { badges, badgeSays } from '../core/badges.mjs';
import { PRE_REVEALED, REVEALED, TYPED } from '../core/grid.mjs';

// An open w×h grid, every square solved at second 0 by player 0, every row
// and column a word. blocks: [x, y] squares that aren't there.
function solve(w, h, blocks = []) {
  const shut = new Set(blocks.map(([x, y]) => `${x},${y}`));
  const cells = Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => (
    shut.has(`${x},${y}`) ? null : { v: 'A', o: TYPED, by: 0, s: 0, t: 0 })));
  const words = [];
  const run = (dir, at, n) => {
    let cur = [];
    const end = () => { if (cur.length > 1) words.push({ i: words.length, dir, cells: cur }); cur = []; };
    for (let k = 0; k < n; k++) {
      const [x, y] = at(k);
      if (cells[y][x]) cur.push([x, y]); else end();
    }
    end();
  };
  for (let y = 0; y < h; y++) run('across', (k) => [k, y], w);
  for (let x = 0; x < w; x++) run('down', (k) => [x, k], h);
  const g = { w, h, words, cells, seconds: 600, last: [w - 1, h - 1], stuck: [] };
  // Give squares to a player, at a second.
  g.give = (squares, s, t = 0) => {
    for (const [x, y] of squares) Object.assign(cells[y][x], { s, by: s, t });
    return g;
  };
  g.badges = () => Object.fromEntries(badges(g));
  return g;
}
const row = (y, x0, x1) => Array.from({ length: x1 - x0 + 1 }, (_, k) => [x0 + k, y]);

test('no badges in a solo game', () => {
  const g = solve(15, 15);
  g.stuck = [g.last];
  assert.deepEqual(g.badges(), {});
});

test('found it: the grid was full but wrong, and they typed the fix that finished it', () => {
  const g = solve(5, 3).give([[4, 2]], 1, 500).give([[0, 0]], 1, 20);
  g.last = [4, 2];
  g.stuck = [[1, 1], [4, 2]];
  assert.deepEqual(g.badges()[1], { kind: 'found', key: [[4, 2]], on: [] });
  // Their letter in a square someone else had right first: still theirs.
  g.cells[2][4].s = 0;
  assert.equal(g.badges()[1]?.kind, 'found');
  g.stuck = [];
  assert.equal(g.badges()[1], undefined, 'never full and wrong');
  g.stuck = [[1, 1]];
  assert.equal(g.badges()[1], undefined, 'the last square was not one of the wrong ones');
  g.stuck = [[4, 2]];
  g.cells[2][4].o = REVEALED;
  assert.equal(g.badges()[1], undefined, 'a reveal finished it');
});

test('unstuck: the first square after the longest quiet, if it was long', () => {
  // Three rows: no column is long enough for an assist.
  const g = solve(5, 3).give([[0, 0], [1, 0]], 0, 10).give([[2, 0]], 1, 200).give([[3, 0]], 0, 205).give([[4, 0]], 1, 230);
  // Everything else at 0: the longest quiet is 10 -> 200, and the run after
  // it goes to 220.
  assert.deepEqual(g.badges()[1], { kind: 'unstuck', key: [[2, 0]], on: [[3, 0]], quiet: 190 });
  g.seconds = 3000;
  assert.equal(g.badges()[1], undefined, 'not long for a 50-minute solve');
  g.seconds = 600;
  g.give([[2, 0]], 1, 90);
  assert.equal(g.badges()[1], undefined, 'nothing quiet for 90 seconds');
  g.give([[2, 0]], 1, 200);
  Object.assign(g.cells[0][2], { s: null, o: REVEALED });
  assert.equal(g.badges()[1], undefined, 'a reveal broke the quiet');
});

test('unstuck: quiet is nothing done at all, and it ends with a square solved', () => {
  const g = solve(5, 3).give([[0, 0], [1, 0]], 0, 10).give([[2, 0]], 1, 170);
  g.changes = [0, 10, 60, 120, 170];
  assert.equal(g.badges()[1], undefined, 'wrong letters all the while');
  g.changes = [0, 10, 30, 165, 170];
  assert.deepEqual(g.badges()[1], { kind: 'unstuck', key: [[2, 0]], on: [], quiet: 135 }, 'a wrong try first, then this');
  g.changes = [0, 10, 140, 170];
  assert.equal(g.badges()[1], undefined, 'typing again, but nothing right for half a minute');
});

test('assist: the last square of a word a partner nearly had, after it sat a good while', () => {
  // Three rows, so the columns are too short to count. The bottom row goes
  // in every 30 seconds meanwhile, so nobody breaks a long quiet.
  const busy = (g) => row(2, 0, g.w - 1).reduce((g, xy, i) => g.give([xy], 0, 110 + i * 30), g);
  const g = busy(solve(6, 3).give(row(1, 0, 4), 1, 100)).give([[5, 1]], 2, 280);
  assert.deepEqual(g.badges()[2], { kind: 'assist', key: [[5, 1]], on: row(1, 0, 4) });
  g.give([[5, 1]], 2, 279);
  assert.equal(g.badges()[2], undefined, 'not three minutes on');
  g.give([[5, 1]], 2, 280).give([[0, 1]], 0, 100);
  assert.equal(g.badges()[2], undefined, 'three solvers in the word');
  const short = busy(solve(4, 3).give(row(1, 0, 2), 1, 100)).give([[3, 1]], 2, 280);
  assert.equal(short.badges()[2], undefined, 'the partner had only three squares');
});

test('marquee: every square of the longest answer, if it is long', () => {
  // 9 wide, a block in every other row, so the open rows are the longest.
  const blocks = [1, 3, 5, 7].map((y) => [4, y]);
  const g = solve(9, 9, blocks).give(row(0, 0, 8), 1);
  assert.deepEqual(g.badges()[1], { kind: 'marquee', key: [], on: row(0, 0, 8) });
  g.give([[3, 0]], 0);
  assert.equal(g.badges()[1], undefined, 'someone else had a square of it');
  g.give([[3, 0]], 1);
  g.cells[0][3].o = PRE_REVEALED;
  assert.equal(g.badges()[1], undefined, 'a given square');
  const small = solve(7, 7).give(row(0, 0, 6), 1);
  assert.equal(small.badges()[1], undefined, 'seven letters is not long');
});

test('corner: nearly all of a quarter of the grid, the middle row and column in both', () => {
  const g = solve(15, 15).give([[14, 14]], 1);
  const ne = [];
  for (let y = 0; y < 8; y++) for (let x = 7; x < 15; x++) ne.push([x, y]);
  g.give(ne.slice(0, 55), 2); // 55 of 64
  const b = g.badges()[2];
  assert.equal(b.where, 'Northeast');
  assert.deepEqual(b.zone, [7, 0, 8, 8]);
  assert.equal(b.on.length, 55);
  g.give(ne.slice(50, 55), 0); // 50 of 64
  assert.equal(g.badges()[2], undefined);
  const small = solve(7, 7).give([[0, 0]], 1);
  assert.equal(small.badges()[0], undefined, 'a corner of 16 squares, too small');
});

test('one badge a player, the first they earned; others can still earn that one', () => {
  const blocks = [1, 3, 5, 7].map((y) => [4, y]);
  const g = solve(9, 9, blocks).give(row(0, 0, 8), 1).give(row(2, 0, 8), 2).give([[8, 8]], 1, 500);
  g.stuck = [[8, 8]];
  const b = g.badges();
  assert.equal(b[1].kind, 'found');
  assert.equal(b[2].kind, 'marquee');
});

test('the marquee comes before an assist', () => {
  // 11 wide, a block in the middle of every other row: the open rows are the
  // longest answers, the others two words of five.
  const blocks = [1, 3, 5, 7, 9].map((y) => [5, y]);
  // Player 1 has all of the top row, and the last square of a word in the
  // row below long after player 2 had the rest of it. The bottom row goes in
  // meanwhile, so there's no long quiet.
  const g = solve(11, 11, blocks).give(row(0, 0, 10), 1, 0).give(row(1, 6, 9), 2, 10).give([[10, 1]], 1, 400);
  row(10, 0, 10).forEach((xy, i) => g.give([xy], 0, 20 + i * 35));
  assert.equal(g.badges()[1].kind, 'marquee');
  g.give([[3, 0]], 0);
  assert.equal(g.badges()[1].kind, 'assist', 'without the marquee, the assist');
});

// An open grid as an acrostic's words, turned on its side to tell them apart:
// every row an answer, every column a word of the quotation, and the first
// column the acrostic.
function lettered(w, h) {
  const g = solve(w, h);
  const answers = g.words.filter((word) => word.dir === 'across').map((word, y) => ({ ...word, dir: 'down', num: String.fromCharCode(65 + y) }));
  const quote = g.words.filter((word) => word.dir === 'down').map((word) => ({ ...word, dir: 'across', num: '' }));
  g.words = [...answers, ...quote, { dir: 'acrostic', num: '', cells: answers.map(({ cells }) => cells[0]) }].map((word, i) => ({ ...word, i }));
  return g;
}

test('in an acrostic only an answer is a word, and a corner is still a corner', () => {
  // The quotation's words are the longest here, at ten.
  const g = lettered(8, 10).give(Array.from({ length: 10 }, (_, y) => [3, y]), 1);
  assert.equal(g.badges()[1], undefined, 'all of a word of the quotation is no marquee');
  g.give(row(4, 0, 7), 1);
  assert.deepEqual(g.badges()[1], { kind: 'marquee', key: [], on: row(4, 0, 7) });

  // The rest of a column long after a partner had most of it, then of an answer.
  // The bottom row goes in meanwhile, so there's no long quiet.
  const late = (quick, last) => row(9, 0, 7).reduce((g, xy, i) => g.give([xy], 0, 110 + i * 35), lettered(8, 10).give(quick, 1, 100)).give([last], 2, 400);
  // [0, 8] too, so that it isn't an answer's last square they put in.
  assert.equal(late([...Array.from({ length: 8 }, (_, y) => [3, y]), [0, 8]], [3, 8]).badges()[2], undefined);
  assert.equal(late(row(2, 0, 6), [7, 2]).badges()[2].kind, 'assist');

  const corner = [];
  for (let y = 0; y < 7; y++) for (let x = 0; x < 6; x++) corner.push([x, y]);
  const b = lettered(12, 14).give(corner, 1).badges()[1];
  assert.deepEqual([b.kind, b.where, b.zone, b.on.length], ['corner', 'Northwest', [0, 0, 6, 7], 42]);
});

test('an acrostic’s badge names its clue by letter', () => {
  const g = lettered(8, 10).give([[3, 3]], 1, 480);
  const says = (b) => badgeSays({ key: [], on: [], ...b }, g);
  assert.equal(says({ kind: 'found', key: [[3, 3]] }), 'Fixed the last mistake, in clue D');
  // However many squares around it are the quotation's.
  assert.equal(says({ kind: 'unstuck', key: [[3, 3]], on: [[3, 4], [3, 5]], quiet: 240 }), 'Broke a 4-minute lull at clue D');
  assert.equal(says({ kind: 'marquee', on: g.words[3].cells }), 'Solved all 8 squares of clue D');
  assert.equal(says({ kind: 'assist', key: [[3, 3]], on: row(3, 0, 2) }), 'Finished clue D after it sat for 8 minutes');
  assert.equal(says({ kind: 'corner', zone: [0, 0, 4, 5], on: row(0, 0, 3) }), 'Solved 4 of the 20 squares in this corner');
});

test('a badge says what it was for', () => {
  const g = solve(15, 15);
  g.words.forEach((w, i) => { w.num = String(i + 1); });
  g.give([[4, 0]], 1, 400).give([[5, 0], [6, 0]], 1, 405);
  const says = (b) => badgeSays({ key: [], on: [], ...b }, g);
  assert.equal(says({ kind: 'found', key: [[4, 2]] }), 'Fixed the last mistake, in 3-Across');
  assert.equal(says({ kind: 'unstuck', key: [[4, 0]], on: [[5, 0], [6, 0]], quiet: 400 }), 'Broke a 7-minute lull at 1-Across');
  g.give([[4, 0]], 1, 480);
  assert.equal(says({ kind: 'unstuck', key: [[4, 0]], on: [[4, 1]], quiet: 75 }), 'Broke a 70-second lull at 20-Down');
  assert.equal(says({ kind: 'unstuck', key: [[4, 0]], quiet: 480 }), 'Broke an 8-minute lull at 1-Across');
  assert.equal(says({ kind: 'unstuck', key: [[4, 0]] }), 'Broke a long lull at 1-Across', 'from before it said how long');
  assert.equal(says({ kind: 'marquee', on: g.words[2].cells }), 'Solved all 15 squares of 3-Across');
  const down = g.words[15 + 4].cells;
  assert.equal(says({ kind: 'assist', key: [[4, 0]], on: down.slice(1) }), 'Finished 20-Down after it sat for 8 minutes');
  const zone = [0, 0, 8, 8], all = row(0, 0, 63).map(([k]) => [k % 8, k >> 3]);
  assert.equal(says({ kind: 'corner', zone, on: all }), 'Solved all 64 squares in this corner');
  g.cells[0][0].o = PRE_REVEALED;
  assert.equal(says({ kind: 'corner', zone, on: all.slice(3) }), 'Solved 61 of the 63 squares in this corner');
});
