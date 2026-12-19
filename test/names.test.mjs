// The lobby's crossword of players' names (client/names.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { gridNames, layout } from '../client/names.mjs';

// What anyone could check by eye: every name reads off the grid, and any two
// squares side by side belong to one name.
function check(words, aspect) {
  const l = layout(words, aspect);
  assert.equal(l.entries.length, words.length);
  for (const e of l.entries) {
    assert.equal(e.cells.map(([x, y]) => l.squares.get(`${x},${y}`).ch).join(''), words[e.word]);
  }
  for (const [k, s] of l.squares) {
    const [x, y] = k.split(',').map(Number);
    assert.ok(x >= 0 && y >= 0 && x < l.w && y < l.h, k);
    for (const n of [`${x + 1},${y}`, `${x},${y + 1}`]) {
      const t = l.squares.get(n);
      if (t) assert.ok(t.words.some((w) => s.words.includes(w)), `${k} touches ${n}`);
    }
  }
  return l;
}

test('names that share letters cross', () => {
  assert.equal(check(['DEREK', 'ROBIN'], 1).crossings, 1);
  assert.equal(check(['DEREK', 'ROBIN', 'NORA'], 1.4).crossings, 2);
});

test('a name that shares no letter sits apart until one links it', () => {
  const apart = check(['DEREK', 'SAM'], 1);
  assert.equal(apart.crossings, 0);
  assert.equal(check(['DEREK', 'SAM', 'MAE'], 1).crossings, 2);
});

test('a full room fits, quickly, whatever its shape', () => {
  const words = ['DEREK', 'ROBIN', 'NORA', 'PRIYA', 'THEO', 'INES', 'OMAR', 'LEAH'];
  const t = performance.now();
  for (const aspect of [0.6, 1, 2]) assert.ok(check(words, aspect).crossings >= 7);
  assert.ok(performance.now() - t < 1500);
  assert.deepEqual(layout(words, 1), layout(words, 1), 'the same every time');
});

test('squares are numbered where names start, in reading order', () => {
  const l = layout(['DEREK', 'ROBIN', 'NORA'], 1.4);
  const nums = [...l.squares].filter(([, s]) => s.num)
    .map(([k, s]) => [...k.split(',').map(Number), Number(s.num)])
    .sort((a, b) => a[1] - b[1] || a[0] - b[0]).map((x) => x[2]);
  assert.deepEqual(nums, nums.map((_, i) => i + 1));
});

test('one name, the same name twice, and none', () => {
  assert.deepEqual([check(['ED'], 1).w, check(['ED'], 1).h], [2, 1]);
  assert.equal(check(['ANNA', 'ANNA'], 1).crossings, 1);
  assert.equal(layout([], 1).squares.size, 0);
});

test('the grid takes whole names, their words run together', () => {
  assert.deepEqual(gridNames(['Derek', 'the girl', 'Sam B', 'Sam Cole']), ['DEREK', 'THEGIRL', 'SAMB', 'SAMCOLE']);
  assert.deepEqual(gridNames(['José', 'Мария', "D'Arcy", 'Bartholomew-James']), ['JOSÉ', 'МАРИЯ', 'DARCY', 'BARTHOLOMEWJAMES']);
  assert.deepEqual(gridNames(['😀', '7']), ['?', '7']);
});

test('long names fit, quickly', () => {
  const words = gridNames(['Derek Francour', 'the girl', 'Bartholomew-James', 'Mary Ann Smith', 'Jo', 'Robin Hood', 'Ines', 'Omar Khalil']);
  const t = performance.now();
  for (const aspect of [0.6, 1, 2]) check(words, aspect);
  assert.ok(performance.now() - t < 1500);
});
