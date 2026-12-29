// When each square turns yellow as a solve ends, and when the rest of it comes.
import test from 'node:test';
import assert from 'node:assert/strict';
import { finaleOf } from '../client/finale.mjs';
import { sample } from './acrostics.mjs';
import { publicPuzzle } from '../core/format.mjs';

// '#' is a black square, and every run of two or more a word.
function grid(...rows) {
  const w = rows[0].length, h = rows.length, blocks = rows.map((r) => [...r].map((c) => c === '#')), words = [];
  const runs = (n, m, at) => {
    for (let a = 0; a < n; a++) for (let b = 0, run = []; b <= m; b++) {
      if (b < m && !blocks[at(a, b)[1]][at(a, b)[0]]) { run.push(at(a, b)); continue; }
      if (run.length > 1) words.push({ cells: run });
      run = [];
    }
  };
  runs(h, w, (y, x) => [x, y]);
  runs(w, h, (x, y) => [x, y]);
  return { w, h, blocks, words };
}

test('yellow goes along the words through the last square, then those that cross them', () => {
  const { lit, from, full, burst, still, ms } = finaleOf(grid('...', '.#.', '...'), [0, 0]);
  assert.deepEqual(from, { x: 0, y: 0 });
  const [a, b, c, d, block, f, g, h, i] = lit;
  assert.equal(a, 0);
  assert.equal(block, null);
  assert.deepEqual([b, c], [d, g], 'both ways at once');
  assert.ok(a < b && b < c && c < f && f < i && h < i);
  assert.ok(i < full && full < burst && burst < still && still < ms);
});

test('a part of the grid no word crosses into comes last', () => {
  const { lit } = finaleOf(grid('..#..', '..#..'), [0, 0]);
  const left = [0, 1, 5, 6].map((i) => lit[i]), right = [3, 4, 8, 9].map((i) => lit[i]);
  assert.ok(Math.min(...right) > Math.max(...left));
});

test('with no last square it’s the open one nearest the middle', () => {
  assert.deepEqual(finaleOf(grid('...', '.#.', '...'), null).from, { x: 1, y: 0 });
});

test('it’s about as long for any puzzle', () => {
  const big = grid(...Array.from({ length: 21 }, (_, y) => Array.from({ length: 21 }, (_, x) => ((x * 5 + y * 3) % 11 ? '.' : '#')).join('')));
  for (const [puzzle, last] of [[grid('...', '...', '...'), [2, 2]], [big, [20, 20]], [publicPuzzle(sample()), null]]) {
    const { lit, burst, ms } = finaleOf(puzzle, last);
    assert.ok(lit.every((at, i) => (at === null) === puzzle.blocks[Math.floor(i / puzzle.w)][i % puzzle.w]));
    assert.ok(burst > 900 && ms < 4200, `${burst} ${ms}`);
  }
});
