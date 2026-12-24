import test from 'node:test';
import assert from 'node:assert/strict';
import { dayBefore, isDate, newestFew, readIndex, today } from '../core/daily.mjs';

test('dates are real days written YYYY-MM-DD', () => {
  assert.ok(isDate('2026-12-03'));
  assert.ok(isDate('2028-02-29'));
  for (const s of ['2026-02-29', '2026-13-01', '2026-1-3', '20261203', '../index', '', null, 20261203]) assert.ok(!isDate(s), String(s));
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
});

test('today turns over at midnight in San Francisco, through daylight saving', () => {
  assert.equal(today(new Date('2026-12-03T07:59:59Z')), '2026-12-02'); // 11:59 pm PST
  assert.equal(today(new Date('2026-12-03T08:00:00Z')), '2026-12-03');
  assert.equal(today(new Date('2026-07-04T06:59:59Z')), '2026-07-03'); // 11:59 pm PDT
  assert.equal(today(new Date('2026-07-04T07:00:00Z')), '2026-07-04');
});

const at = (kind, date, rest = {}) => ({ kind, date, path: `puzzles/${kind}/${date}.ipuz`, title: 'T', ...rest });

test('reads an index, skipping what it can’t use', () => {
  const list = readIndex({
    schema_version: 2,
    puzzles: [
      at('crossword', '2026-12-01', { title: ' Older ', author: 'Crossbot', difficulty: 'Tuesday', width: 15, height: 15, extra: 1 }),
      at('crossword', '2026-12-03', { title: 'Rock ’n’ Roll', author: 'Crossbot', width: 3, height: 2, blocks: '#....#' }),
      at('crossword', '2026-11-29', { title: 'Wrong shape', width: 3, height: 2, blocks: '#...#' }),
      at('crossword', '2026-11-28', { title: 'Not blocks', width: 3, height: 2, blocks: '#..x.#' }),
      at('crossword', '2026-12-01', { title: 'Same day again' }),
      at('crossword', '2026-02-30', { title: 'No such day' }),
      at('crossword', '2026-12-02', { title: '' }),
      at('crossword', '2026-12-02', { title: undefined }),
      at('sudoku', '2026-12-02'),
      at(undefined, '2026-12-02'),
      ...[undefined, '../secret.ipuz', '/puzzles/a.ipuz', 'https://example.com/a.ipuz', 'puzzles//a.ipuz', 'index.json', 'a.ipuz?b'].map((path) => at('crossword', '2026-12-02', { path })),
      null,
      at('crossword', '2026-11-30', { title: 'Odd sizes', width: 0, height: '15' }),
    ],
  });
  const read = (date, rest) => ({ kind: 'crossword', date, path: `puzzles/crossword/${date}.ipuz`, author: '', width: 3, height: 2, blocks: null, ...rest });
  assert.deepEqual(list, [
    read('2026-12-03', { title: 'Rock ’n’ Roll', author: 'Crossbot', blocks: '#....#' }),
    read('2026-12-01', { title: 'Older', author: 'Crossbot', width: 15, height: 15 }),
    read('2026-11-30', { title: 'Odd sizes', width: null, height: null }),
    read('2026-11-29', { title: 'Wrong shape' }),
    read('2026-11-28', { title: 'Not blocks' }),
  ]);
  assert.deepEqual(readIndex({ schema_version: 2, puzzles: [] }), []);
});

test('reads a day’s acrostic after its crossword, whichever is listed first', () => {
  const list = readIndex({
    schema_version: 2,
    puzzles: [
      at('acrostic', '2026-12-03', { title: 'A3' }), at('crossword', '2026-12-03', { title: 'C3' }), at('acrostic', '2026-12-03', { title: 'Again' }),
      at('crossword', '2026-12-01', { title: 'C1' }), at('acrostic', '2026-12-01', { title: 'A1' }), at('acrostic', '2026-12-02', { title: 'A2' }),
    ],
  });
  assert.deepEqual(list.map((p) => [p.kind, p.title]), [
    ['crossword', 'C3'], ['acrostic', 'A3'], ['acrostic', 'A2'], ['crossword', 'C1'], ['acrostic', 'A1'],
  ]);
});

test('the home page’s few are counted by kind, however far apart the acrostics are', () => {
  const day = (n) => `2026-12-${String(n).padStart(2, '0')}`;
  const list = readIndex({
    schema_version: 2,
    puzzles: [...Array.from({ length: 20 }, (_, i) => at('crossword', day(28 - i))), ...[20, 15, 10, 5].map((n) => at('acrostic', day(n)))],
  });
  const few = newestFew(list);
  assert.deepEqual(few.filter((p) => p.kind === 'crossword').map((p) => p.date), [28, 27, 26, 25, 24, 23, 22].map(day));
  assert.deepEqual(few.filter((p) => p.kind === 'acrostic').map((p) => p.date), [20, 15, 10].map(day));
});

test('an index of another version, or not an index, reads as nothing', () => {
  assert.equal(readIndex({ schema_version: 1, puzzles: [] }), null);
  assert.equal(readIndex({ puzzles: [] }), null);
  assert.equal(readIndex({ schema_version: 2 }), null);
  assert.equal(readIndex([]), null);
  assert.equal(readIndex(null), null);
});
