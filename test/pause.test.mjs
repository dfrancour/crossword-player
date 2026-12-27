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
  assert.equal(rows[7], '....PAUSED.....');
  assert.equal(rows.join('').replaceAll('.', ''), 'PAUSED');
});

test('with no middle square for it, it leans one way, however the middle was measured', () => {
  for (const x of [6.98, 7, 7.004]) assert.equal(drawn(15, 15, spell(15, 15, anywhere, { x, y: 7 }))[7], '....PAUSED.....', x);
});

test('a smaller grid breaks it, and the smallest goes without', () => {
  assert.deepEqual(drawn(6, 3, spell(6, 3, anywhere)).map((r) => r.replaceAll('.', '')).filter(Boolean), ['PAUSED']);
  assert.deepEqual(drawn(3, 3, spell(3, 3, anywhere)), ['PAU', 'SED', '...']);
  assert.equal(spell(2, 2, anywhere).size, 0);
});

test('it keeps to the squares in view, near their middle', () => {
  // A grid scrolled so that only its last ten columns show.
  const at = spell(21, 21, (x) => x >= 11, { x: 15.5, y: 10 });
  assert.equal(at.size, 6);
  for (const key of at.keys()) assert.ok(Number(key.split(',')[0]) >= 11, key);
});
