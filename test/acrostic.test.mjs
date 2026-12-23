// The acrostic's words and their rules (core/acrostic.mjs, core/format.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleanPuzzle, publicPuzzle, validatePuzzle } from '../core/format.mjs';
import { wordIndex } from '../core/grid.mjs';
import { takeQuote, withQuote } from '../core/quotation.mjs';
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
  assert.throws(broken((p, word) => { word('down').cells.pop(); }), /in an answer/);
});

test('a quotation and source are taken out of the explanation only if they spell the puzzle', () => {
  const grid = 'ITHINKTHEREFOREIAM', firsts = 'FAITH';
  /** @type {(quote: string, source: string, more?: string) => void} */
  const back = (quote, source, more = '') => assert.deepEqual(takeQuote(withQuote(quote, source, more), grid, firsts), { quote, source, explanation: more });
  back('I think, therefore I am.', 'Faith', 'More.\n\nAnd more.');
  back('“I think”, therefore I am', 'Someone');
  back('', 'Faith');
  assert.deepEqual(takeQuote('“I thought.” — Faith', grid, firsts), { quote: '', source: '', explanation: '“I thought.” — Faith' });
  assert.deepEqual(takeQuote(null, grid, firsts), { quote: '', source: '', explanation: '' });
});

test('an upload can’t break the server, whatever it says is an acrostic', () => {
  const upload = (change) => () => { const p = acrostic(); change(p, p.words); validatePuzzle(cleanPuzzle(JSON.parse(JSON.stringify(p)))); };
  const invalid = /^Error: invalid puzzle: /;
  for (const dir of ['__proto__', 'constructor', 'toString', 'Down', '', null, ['down'], {}]) {
    assert.throws(upload((p, words) => { words[0].dir = dir; }), invalid, JSON.stringify(dir));
  }
  for (const kind of ['__proto__', 'constructor', ['acrostic'], {}, 1]) assert.throws(upload((p) => { p.kind = kind; }), invalid, JSON.stringify(kind));
  for (const num of [null, 1, {}, 'ABCDEFGHI']) assert.throws(upload((p, words) => { words[0].num = num; }), invalid, JSON.stringify(num));
  for (const cells of [[], null, 'AB', [[7, 0]], [[0, 4]], [[-1, 0]], [[0.5, 0]], [['0', 0]], [[1, 0]], [[0, 0, 0]], [null], { length: 1 }]) {
    for (const i of [0, 5, 10]) assert.throws(upload((p, words) => { words[i].cells = cells; }), invalid, JSON.stringify(cells));
  }
  // As much as an upload can carry: the same square, answer or acrostic over and over.
  assert.throws(upload((p, words) => { words[0].cells = Array(40_000).fill([6, 1]); }), /in two answers/);
  assert.throws(upload((p, words) => { words[5].cells = Array(40_000).fill([0, 0]); }), /reading order/);
  assert.throws(upload((p, words) => { words[10].cells = Array(40_000).fill([6, 1]); }), /first square of each answer/);
  for (const i of [0, 5, 10]) {
    assert.throws(upload((p, words) => { while (words.length < 3000) words.push({ ...words[i], i: words.length }); }), invalid);
  }
});

test('a letter that’s the name of something every object has is only a letter', () => {
  const p = acrostic();
  p.words[0].num = 'toString';
  assert.equal(validatePuzzle(cleanPuzzle(p)).words[0].num, 'toString');
});
