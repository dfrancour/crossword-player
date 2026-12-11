import test from 'node:test';
import assert from 'node:assert/strict';
import { difficultyOf, groupScore, par, weekdayOf } from '../core/score.mjs';
import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';

test('a puzzle\'s difficulty: its own, else its daily date\'s weekday', () => {
  assert.equal(weekdayOf('2026-12-05'), 'Saturday');
  assert.equal(weekdayOf('2026-02-30'), null);
  assert.equal(weekdayOf(undefined), null);
  assert.equal(difficultyOf({ difficulty: 'Monday', daily: '2026-12-05' }), 'Monday');
  assert.equal(difficultyOf({ daily: '2026-12-06' }), 'Sunday');
  assert.equal(difficultyOf({}), null);
});

test('the score is par over the time, with help adding time', () => {
  // A Monday 15×15 of 187 squares: par is 411 s, about 6:51.
  assert.equal(Math.round(par(187, 'Monday')), 411);
  assert.equal(groupScore({ seconds: 411, squares: 187, difficulty: 'Monday' }), 100);
  assert.equal(groupScore({ seconds: 150, squares: 187, difficulty: 'Monday' }), 274, 'a 2:30 Monday');
  assert.equal(groupScore({ seconds: 874, squares: 191, difficulty: 'Saturday' }), 120, 'a 14:34 Saturday');
  const clean = groupScore({ seconds: 600, squares: 187, difficulty: 'Friday' });
  assert.ok(groupScore({ seconds: 600, squares: 187, checked: 3, difficulty: 'Friday' }) < clean);
  assert.ok(groupScore({ seconds: 600, squares: 187, revealed: 3, difficulty: 'Friday' })
    < groupScore({ seconds: 600, squares: 187, checked: 3, difficulty: 'Friday' }), 'a reveal costs more than a check');
  assert.equal(groupScore({ seconds: 0, squares: 0 }), 0);
});

test('difficulty is a weekday, kept by cleanPuzzle', () => {
  const p = {
    format: 1, title: 'T', author: '', copyright: '', w: 1, h: 1, solution: [['A']], styles: {}, preRevealed: [],
    words: [{ i: 0, dir: 'across', num: '1', clue: '', cells: [[0, 0]], linked: [] }],
  };
  assert.equal(cleanPuzzle(validatePuzzle({ ...p, difficulty: 'Friday' })).difficulty, 'Friday');
  assert.equal('difficulty' in cleanPuzzle(validatePuzzle(p)), false);
  assert.throws(() => validatePuzzle({ ...p, difficulty: 'Hard' }), /difficulty/);
});
