// The paused board's message (client/pause.mjs): where it goes, and how it
// breaks on a grid it doesn't fit across.

import test from 'node:test';
import assert from 'node:assert/strict';
import { spell } from '../client/pause.mjs';

const anywhere = () => true;
// The message as rows of text, dots for the plain backs.
const drawn = (w, h, at) => Array.from({ length: h }, (_, y) => Array.from({ length: w }, (_, x) => at.get(`${x},${y}`) ?? '.').join(''));

test('a full-size grid spells it on one row, in the middle', () => {
  const rows = drawn(15, 15, spell(15, 15, anywhere));
  assert.equal(rows[7], '....PAUSED▶....');
  assert.equal(rows.join('').replaceAll('.', ''), 'PAUSED▶');
});

test('smaller grids break it, and always have the square that resumes', () => {
  assert.deepEqual(drawn(6, 3, spell(6, 3, anywhere)).map((r) => r.replaceAll('.', '')).filter(Boolean), ['PAUSED', '▶']);
  assert.deepEqual(drawn(3, 3, spell(3, 3, anywhere)), ['PAU', 'SED', '.▶.']);
  assert.deepEqual([...spell(2, 2, anywhere).values()], ['▶']);
});

test('it keeps to the squares in view, near their middle', () => {
  // A grid scrolled so that only its last ten columns show.
  const at = spell(21, 21, (x) => x >= 11, { x: 15.5, y: 10 });
  assert.equal(at.size, 7);
  for (const key of at.keys()) assert.ok(Number(key.split(',')[0]) >= 11, key);
});
