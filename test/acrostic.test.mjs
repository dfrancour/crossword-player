// The acrostic's words and their rules (core/acrostic.mjs, core/format.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPuzzle, publicPuzzle, validatePuzzle } from '../core/format.mjs';
import { wordIndex } from '../core/grid.mjs';
import { acrostic, answers, spelled } from './acrostics.mjs';

test('an acrostic’s words: its answers, the quotation’s, and the acrostic', () => {
  const p = acrostic();
  const inDir = (dir) => p.words.filter((w) => w.dir === dir);
  assert.deepEqual(inDir('down').map((w) => spelled(p, w)), answers);
  assert.deepEqual(inDir('across').map((w) => spelled(p, w)), ['I', 'THINK', 'THEREFORE', 'I', 'AM']);
  assert.deepEqual(inDir('acrostic').map((w) => spelled(p, w)), ['FAITH']);
  assert.deepEqual(p.words.map((w) => w.i), [...p.words.keys()]);
  // Every square is in a word of the quotation and in an answer.
  const at = wordIndex(p.w, p.h, p.words);
  p.solution.forEach((row, y) => row.forEach((v, x) => {
    assert.equal(at.across[y][x] >= 0, v !== null);
    assert.equal(at.down[y][x] >= 0, v !== null);
  }));
});

test('an acrostic is valid, and keeps its kind', () => {
  assert.equal(validatePuzzle(cleanPuzzle(acrostic())).kind, 'acrostic');
  assert.equal(publicPuzzle(acrostic()).kind, 'acrostic');
  const { kind, ...old } = acrostic();
  assert.equal(publicPuzzle(old).kind, 'crossword');
});

test('what an acrostic can’t be', () => {
  const broken = (change) => { const p = acrostic(); change(p, (dir) => p.words.find((w) => w.dir === dir)); return () => validatePuzzle(p); };
  assert.throws(broken((p) => { p.kind = 'sudoku'; }), /kind must be/);
  assert.throws(broken((p) => { delete p.kind; }), /straight line|bad dir/);
  assert.throws(broken((p, word) => { word('across').cells = [[2, 0]]; }), /one word of the quotation/);
  assert.throws(broken((p, word) => { p.words[word('across').i + 1].cells.reverse(); }), /reading order/);
  assert.throws(broken((p, word) => { word('down').cells[2] = [0, 0]; }), /in two answers/);
  assert.throws(broken((p, word) => { word('acrostic').cells.reverse(); }), /first square of each answer/);
  assert.throws(broken((p) => { p.words.pop(); }), /one acrostic word/);
});
