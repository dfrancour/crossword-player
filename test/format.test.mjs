import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPuzzle, publicPuzzle, validatePuzzle } from '../core/format.mjs';

function puzzle() {
  return {
    format: 1, title: 'Test', author: 'Me', copyright: '',
    w: 3, h: 3,
    solution: [['C', 'A', 'T'], ['A', null, 'O'], ['B', 'E', 'D']],
    styles: { '1,0': { circle: true, bg: '#ffcc00' } },
    preRevealed: [[0, 0]],
    words: [
      { i: 0, dir: 'across', num: '1', clue: 'Pet', cells: [[0, 0], [1, 0], [2, 0]], linked: [] },
      { i: 1, dir: 'down', num: '1', clue: 'Taxi', cells: [[0, 0], [0, 1], [0, 2]], linked: [0] },
    ],
  };
}

const rejects = (mutate, pattern) => {
  const p = puzzle();
  mutate(p);
  assert.throws(() => validatePuzzle(p), pattern);
};

test('a well-formed puzzle passes', () => {
  assert.doesNotThrow(() => validatePuzzle(puzzle()));
});

test('rejects malformed grids and words', () => {
  rejects((p) => { p.format = 2; }, /format/);
  rejects((p) => { p.solution.pop(); }, /h rows/);
  rejects((p) => { p.solution[0][0] = 'c'; }, /bad answer/);
  rejects((p) => { p.words[0].cells[2] = [2, 1]; }, /straight line/);
  rejects((p) => { p.words[0].cells.push([1, 1]); }, /open squares/);
  rejects((p) => { p.words[1].i = 5; }, /i = 1/);
  rejects((p) => { p.words[1].linked = [9]; }, /linked/);
  rejects((p) => { p.preRevealed = [[1, 1]]; }, /preRevealed/);
  rejects((p) => { p.notes = 5; }, /notes/);
  rejects((p) => { p.notes = 'x'.repeat(2001); }, /notes/);
});

test('style colors are limited to plain color syntax', () => {
  rejects((p) => { p.styles['1,0'].bg = 'red;background:url(https://x/)'; }, /bad color/);
  rejects((p) => { p.styles['1,0'].bg = 'var(--x)'; }, /bad color/);
  rejects((p) => { p.styles['9,9'] = { circle: true }; }, /style key/);
  rejects((p) => { p.styles['1,0'].onclick = 'x'; }, /unknown style/);
  for (const bg of ['#fc0', '#FFCC00', '#ffcc0080', 'rgb(255, 204, 0)', 'rgba(255,204,0,0.5)']) {
    const p = puzzle();
    p.styles['1,0'].bg = bg;
    assert.doesNotThrow(() => validatePuzzle(p), bg);
  }
});

test('the public view has no answers', () => {
  const pub = publicPuzzle(puzzle());
  assert.equal(pub.solution, undefined);
  assert.deepEqual(pub.blocks[1], [false, true, false]);
  assert.ok(!JSON.stringify(pub).includes('"CAT"'));
});

test('notes are optional, and rooms stored without them show none', () => {
  assert.equal(cleanPuzzle(puzzle()).notes, '');
  assert.equal(publicPuzzle(puzzle()).notes, '');
  assert.equal(publicPuzzle({ ...puzzle(), notes: 'Hi' }).notes, 'Hi');
});

test('the explanation is optional and kept, but not shown before the solve', () => {
  const c = cleanPuzzle({ ...puzzle(), explanation: 'The theme, explained' });
  assert.equal(c.explanation, 'The theme, explained');
  assert.equal(cleanPuzzle(puzzle()).explanation, '');
  assert.doesNotThrow(() => validatePuzzle(c));
  rejects((p) => { p.explanation = 7; }, /explanation/);
  rejects((p) => { p.explanation = 'x'.repeat(2001); }, /explanation/);
  assert.equal(publicPuzzle(c).explanation, undefined);
});

test('a daily date comes only from the server', () => {
  assert.equal(cleanPuzzle({ ...puzzle(), daily: '2026-12-03' }).daily, undefined, 'an upload can’t set it');
  assert.equal(publicPuzzle({ ...puzzle(), daily: '2026-12-03' }).daily, '2026-12-03');
  assert.equal(publicPuzzle(puzzle()).daily, null, 'uploads and older rooms have none');
});

test('cleanPuzzle keeps only format fields', () => {
  const p = { ...puzzle(), id: 'x', notes: 'A note', extra: {} };
  p.words[0].extra = 1;
  const c = cleanPuzzle(p);
  assert.deepEqual(Object.keys(c).sort(), ['author', 'copyright', 'explanation', 'format', 'h', 'notes', 'preRevealed', 'solution', 'styles', 'title', 'w', 'words']);
  assert.equal(c.notes, 'A note');
  assert.equal(c.words[0].extra, undefined);
  assert.doesNotThrow(() => validatePuzzle(c));
});

test('anything that isn’t a puzzle is refused by name, not by a TypeError', () => {
  const noWords = puzzle();
  delete noWords.words;
  const cases = [
    [{}, 'title must be a string of at most 300 characters'],
    [[], 'not an object'],
    [null, 'not an object'],
    [42, 'not an object'],
    ['x', 'not an object'],
    [noWords, 'words must be a non-empty list'],
    [{ ...puzzle(), words: 'x' }, 'words must be a non-empty list'],
    [{ ...puzzle(), words: [null] }, 'word 0 must have i = 0'],
  ];
  for (const [p, why] of cases) {
    assert.throws(() => validatePuzzle(cleanPuzzle(p)), { name: 'Error', message: `invalid puzzle: ${why}` }, JSON.stringify(p));
  }
});
