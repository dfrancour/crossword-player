import test from 'node:test';
import assert from 'node:assert/strict';
import { HOLD, replayTurns } from '../client/replay.mjs';

const solve = { w: 2, h: 1, seconds: 100, full: 2000 };
const squares = [{ x: 0, y: 0, v: 'A', t: 50 }, { x: 1, y: 0, v: 'B', t: 100 }];

test('each square turns as it did in the solve, scaled to the replay', () => {
  const letters = [[10_000, 0, 0, 'X'], [40_000, 0, 0, ''], [50_000, 0, 0, 'A'], [100_900, 1, 0, 'B']];
  assert.deepEqual(replayTurns(squares, letters, solve), [[[200, 'X'], [800, ''], [1000, null]], [[2000, null]]]);
});

test('without the letters, each square comes when it was solved', () => {
  assert.deepEqual(replayTurns(squares, null, solve), [[[1000, null]], [[2000, null]]]);
});

test('a given square or a block has no turns', () => {
  assert.deepEqual(replayTurns([squares[1]], [[100_000, 1, 0, 'B']], solve), [null, [[2000, null]]]);
});

test('a mistake put right at once stands long enough to see', () => {
  const [a] = replayTurns(squares, [[10_000, 0, 0, 'X'], [10_300, 0, 0, ''], [10_500, 0, 0, 'A']], solve);
  assert.deepEqual(a, [[200, 'X'], [200 + HOLD, ''], [200 + HOLD, null]]);
});

test('the end doesn’t wait: a mistake just before it is brought forward', () => {
  const [, b] = replayTurns(squares, [[99_000, 1, 0, 'X'], [99_500, 1, 0, ''], [100_000, 1, 0, 'B']], solve);
  assert.deepEqual(b, [[2000 - HOLD, 'X'], [2000, ''], [2000, null]]);
});

test('however many letters a square had, they come in order and in time', () => {
  const letters = Array.from({ length: 41 }, (_, i) => [90_000 + i, 1, 0, i % 2 ? 'X' : 'B']);
  const [, b] = replayTurns(squares, letters, solve);
  assert.equal(b.length, 41);
  assert.ok(b.every(([at], i) => at >= 0 && at <= 2000 + 1e-6 && (!i || at >= b[i - 1][0])));
  assert.equal(b.at(-1)[1], null);
});
