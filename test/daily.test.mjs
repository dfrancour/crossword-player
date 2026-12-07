import test from 'node:test';
import assert from 'node:assert/strict';
import { dayBefore, isDate, puzzlePath, readIndex, today } from '../core/daily.mjs';

test('dates are real days written YYYY-MM-DD', () => {
  assert.ok(isDate('2026-12-03'));
  assert.ok(isDate('2028-02-29'));
  for (const s of ['2026-02-29', '2026-13-01', '2026-1-3', '20261203', '../index', '', null, 20261203]) assert.ok(!isDate(s), String(s));
  assert.equal(dayBefore('2026-03-01'), '2026-02-28');
  assert.equal(dayBefore('2027-01-01'), '2026-12-31');
  assert.equal(puzzlePath('2026-12-03'), 'puzzles/2026/2026-12-03.ipuz');
});

test('today turns over at midnight in San Francisco, through daylight saving', () => {
  assert.equal(today(new Date('2026-12-03T07:59:59Z')), '2026-12-02'); // 11:59 pm PST
  assert.equal(today(new Date('2026-12-03T08:00:00Z')), '2026-12-03');
  assert.equal(today(new Date('2026-07-04T06:59:59Z')), '2026-07-03'); // 11:59 pm PDT
  assert.equal(today(new Date('2026-07-04T07:00:00Z')), '2026-07-04');
});

test('reads an index, skipping what it can’t use', () => {
  const list = readIndex({
    schema_version: 1,
    puzzles: [
      { date: '2026-12-01', title: ' Older ', author: 'Crossbot', difficulty: 'Tuesday', width: 15, height: 15, extra: 1 },
      { date: '2026-12-03', title: 'Rock ’n’ Roll', author: 'Crossbot', width: 3, height: 2, blocks: '#....#' },
      { date: '2026-11-29', title: 'Wrong shape', width: 3, height: 2, blocks: '#...#' },
      { date: '2026-11-28', title: 'Not blocks', width: 3, height: 2, blocks: '#..x.#' },
      { date: '2026-12-01', title: 'Same day again' },
      { date: '2026-02-30', title: 'No such day' },
      { date: '2026-12-02', title: '' },
      { date: '2026-12-02' },
      null,
      { date: '2026-11-30', title: 'Odd sizes', width: 0, height: '15' },
    ],
  });
  assert.deepEqual(list, [
    { date: '2026-12-03', title: 'Rock ’n’ Roll', author: 'Crossbot', width: 3, height: 2, blocks: '#....#' },
    { date: '2026-12-01', title: 'Older', author: 'Crossbot', width: 15, height: 15, blocks: null },
    { date: '2026-11-30', title: 'Odd sizes', author: '', width: null, height: null, blocks: null },
    { date: '2026-11-29', title: 'Wrong shape', author: '', width: 3, height: 2, blocks: null },
    { date: '2026-11-28', title: 'Not blocks', author: '', width: 3, height: 2, blocks: null },
  ]);
  assert.deepEqual(readIndex({ schema_version: 1, puzzles: [] }), []);
});

test('an index of another version, or not an index, reads as nothing', () => {
  assert.equal(readIndex({ schema_version: 2, puzzles: [] }), null);
  assert.equal(readIndex({ puzzles: [] }), null);
  assert.equal(readIndex({ schema_version: 1 }), null);
  assert.equal(readIndex([]), null);
  assert.equal(readIndex(null), null);
});
