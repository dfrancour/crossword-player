import test from 'node:test';
import assert from 'node:assert/strict';
import { badges } from '../core/badges.mjs';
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
  const g = { w, h, words, cells, seconds: 600, last: [w - 1, h - 1], stuckAt: null };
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
  g.stuckAt = 100;
  assert.deepEqual(g.badges(), {});
});

test('found it: the grid was full but wrong, and they typed the square that finished it', () => {
  const g = solve(5, 3).give([[4, 2]], 1, 500).give([[0, 0]], 1, 20);
  g.last = [4, 2];
  g.stuckAt = 300;
  assert.deepEqual(g.badges()[1], { kind: 'found', key: [[4, 2]], on: [] });
  // Their letter in a square someone else had right first: still theirs.
  g.cells[2][4].s = 0;
  assert.equal(g.badges()[1]?.kind, 'found');
  g.stuckAt = null;
  assert.equal(g.badges()[1], undefined, 'never full and wrong');
  g.stuckAt = 300;
  g.cells[2][4].o = REVEALED;
  assert.equal(g.badges()[1], undefined, 'a reveal finished it');
});

test('unstuck: the first square after the longest quiet, if it was long', () => {
  // Three rows: no column is long enough for an assist.
  const g = solve(5, 3).give([[0, 0], [1, 0]], 0, 10).give([[2, 0]], 1, 200).give([[3, 0]], 0, 205).give([[4, 0]], 1, 230);
  // Everything else at 0: the longest quiet is 10 -> 200, and the run after
  // it goes to 220.
  assert.deepEqual(g.badges()[1], { kind: 'unstuck', key: [[2, 0]], on: [[3, 0]] });
  g.seconds = 3000;
  assert.equal(g.badges()[1], undefined, 'not long for a 50-minute solve');
  g.seconds = 600;
  g.give([[2, 0]], 1, 90);
  assert.equal(g.badges()[1], undefined, 'nothing quiet for 90 seconds');
  g.give([[2, 0]], 1, 200);
  Object.assign(g.cells[0][2], { s: null, o: REVEALED });
  assert.equal(g.badges()[1], undefined, 'a reveal broke the quiet');
});

test('assist: the last square of a word a partner nearly had, a minute or more on', () => {
  // Three rows: the columns are too short to count.
  const g = solve(5, 3).give(row(1, 0, 3), 1, 100).give([[4, 1]], 2, 160);
  assert.deepEqual(g.badges()[2], { kind: 'assist', key: [[4, 1]], on: row(1, 0, 3) });
  g.give([[4, 1]], 2, 159);
  assert.equal(g.badges()[2], undefined, 'too soon: they were filling it together');
  g.give([[4, 1]], 2, 400).give([[0, 1]], 0, 100);
  assert.notEqual(g.badges()[2]?.kind, 'assist', 'three solvers in the word');
  const short = solve(3, 3).give(row(0, 0, 1), 1, 10).give([[2, 0]], 2, 400);
  assert.notEqual(short.badges()[2]?.kind, 'assist', 'too short a word');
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
  g.stuckAt = 300;
  const b = g.badges();
  assert.equal(b[1].kind, 'found');
  assert.equal(b[2].kind, 'marquee');
});
