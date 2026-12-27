// Writing a name in squares (client/nameplate.mjs): what of it is kept, and
// how the squares fit the screen. What it does in a browser is in
// test/board.browser.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';

// A browser's, read as the module loads.
globalThis.matchMedia ??= () => ({ matches: false });
const { fit, graphemes, tidy } = await import('../client/nameplate.mjs');
const { cleanName } = await import('../core/players.mjs');

const PHONE = [288, 124], WIDE = [720, 124];

test('a name keeps what the room would', () => {
  for (const name of ['Derek', 'José Núñez', "D'Arcy", 'Anna-Lena', 'J.R.', 'Мария', '小明', 'דוד', 'Sam_2']) {
    assert.deepEqual(tidy(name), { text: name, refused: '' });
    assert.equal(cleanName(name), name);
  }
});

test('phones’ punctuation and loose accents are made plain, not dropped', () => {
  assert.equal(tidy('D’Arcy').text, "D'Arcy");
  assert.equal(tidy('Anna–Lena').text, 'Anna-Lena');
  assert.equal(tidy('José').text, 'José');
  assert.equal(tidy('  Ann B').text, 'Ann B');
});

test('what it can’t have is taken out, and named once', () => {
  assert.deepEqual(tidy('Ann 👩‍🚀🎉'), { text: 'Ann ', refused: '👩‍🚀' });
  assert.deepEqual(tidy('<b>'), { text: 'b', refused: '<' });
  assert.deepEqual(tidy('   '), { text: '', refused: '' });
});

test('every square fits, in order, and no two share a place', () => {
  const names = ['', 'Ed', 'Derek Francour', 'Bartholomew Featherstone', 'abcdefghijklmnopqrstuvwx', 'a b c d e f g h i j k l m', 'Maximilian von und zu Ho'];
  for (const [W, H] of [PHONE, WIDE, [780, 60]]) for (const name of names) {
    const chars = [...graphemes(name), ''];
    const { size, cells, rows, cols } = fit(chars, W, H);
    assert.equal(cells.length, chars.length);
    assert.ok(size >= 20 && size * cols <= W && size * rows <= H, `${name}: ${size}px, ${cols} by ${rows}`);
    assert.equal(new Set(cells.map(String)).size, cells.length);
    cells.forEach(([x, y], i) => {
      if (i) assert.ok(y === cells[i - 1][1] ? x === cells[i - 1][0] + 1 : x === 0 && y === cells[i - 1][1] + 1);
    });
  }
});

test('a short name is one row, and a long one breaks between its words', () => {
  assert.equal(fit([...'Derek', ''], ...PHONE).rows, 1);
  const { cells, rows } = fit([...'Derek Francour', ''], ...PHONE);
  assert.equal(rows, 2);
  assert.deepEqual(cells[6], [0, 1]); // the F
});
