// Reading and writing acrostic .ipuz files (core/read-ipuz.mjs, core/ipuz.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { publicPuzzle, validatePuzzle } from '../core/format.mjs';
import { toIpuz } from '../core/ipuz.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { acrostic, answers, spelled } from './acrostics.mjs';

const sample = JSON.parse(await readFile(new URL('acrostic-sample.ipuz', import.meta.url), 'utf8'));
const QUOTE = 'I think, therefore I am', SOURCE = 'F. Aith';

const parse = (file) => validatePuzzle(parseIpuz(JSON.stringify(file)));
const inDir = (p, dir) => p.words.filter((w) => w.dir === dir);
// The small acrostic as a file, with its quotation and source, then changed.
function file(change = () => {}) {
  const f = JSON.parse(JSON.stringify(toIpuz(acrostic())));
  Object.assign(f, { 'org.libipuz:quote': QUOTE, 'org.libipuz:source': SOURCE });
  change(f, f.clues.Clues);
  return f;
}
const moved = (list, by) => list.forEach((c) => { c.cells = c.cells.map(([x, y]) => [x + by, y + by]); });
const refuses = (change, pattern) => assert.throws(() => parse(file(change)), pattern);

test('reads an acrostic: its answers, its quotation and the acrostic', () => {
  const p = parse(sample);
  assert.equal(p.kind, 'acrostic');
  assert.equal(p.title, 'Acrostic Sample');
  const clues = inDir(p, 'down');
  assert.equal(clues.map((w) => w.num).join(''), 'ABCDEFGHIJKLMNOPQRS');
  assert.equal(clues[1].clue, 'Flat, in the States');
  assert.equal(spelled(p, clues[1]), 'APARTMENT');
  assert.deepEqual(inDir(p, 'acrostic').map((w) => spelled(p, w)), ['MARKTWAINROUGHINGIT']);
  assert.deepEqual(inDir(p, 'across').slice(0, 7).map((w) => spelled(p, w)), ['IT', 'DID', 'NOT', 'SO', 'HAPPEN', 'BUT', 'STILL']);
});

test('the quotation and source wait in the explanation', () => {
  const p = parse(sample);
  assert.equal(p.explanation, `“${sample['org.libipuz:quote']}” — Mark Twain, Roughing It`);
  assert.ok(!/so happen|Twain/.test(JSON.stringify(publicPuzzle(p))));

  const explained = (quote, source, explanation) => parse(file((f) => Object.assign(f, { 'org.libipuz:quote': quote, 'org.libipuz:source': source, explanation }))).explanation;
  assert.equal(explained(QUOTE, SOURCE, 'More<br>of it'), '“I think, therefore I am” — F. Aith\n\nMore\nof it');
  assert.equal(explained(QUOTE), '“I think, therefore I am”');
  assert.equal(explained(undefined, SOURCE), '— F. Aith');
  assert.equal(explained(undefined, undefined, 'More'), 'More');
  assert.equal(explained(), '');
  assert.equal(explained('I think,<br>therefore\nI am'), '“I think, therefore I am”', 'on a line of its own');
  assert.equal(explained('"I think, therefore I am"'), '“I think, therefore I am”', 'quoted already');
  assert.equal(explained('“I think,” therefore “I am”'), '““I think,” therefore “I am””', 'quotation marks of its own');
  assert.equal(explained('x'.repeat(5000), SOURCE, 'More').length, 2000);
});

test('squares counted from 0 or 1, whatever the grid prints in them', () => {
  const p = parse(file());
  const prints = {
    'both, as we write them': (v) => v,
    'only the number': (v) => String(parseInt(v, 10)),
    'only the letter': (v) => v.replace(/\d/g, ''),
    'neither': () => 0,
  };
  for (const [what, print] of Object.entries(prints)) for (const from of [0, 1]) {
    assert.deepEqual(parse(file((f, clues) => {
      f.puzzle = f.puzzle.map((row) => row.map((v) => (v === '#' ? v : print(v))));
      moved(clues, from);
    })), p, `${what}, from ${from}`);
  }
});

test('takes the clues however the file lists them', () => {
  const p = parse(file());
  const same = (change, what) => assert.deepEqual(parse(file(change)), p, what);
  same((f, clues) => { f.clues = { 'Clues:Clues': clues }; }, 'under another name, without [QUOTE]');
  same((f, clues) => { f.clues = { Clues: [...f.clues['Zones:Quote'], ...clues] }; }, '[QUOTE] among them');
  same((f, clues) => { clues.push({ clue: 'The quotation', cells: f.clues['Zones:Quote'][0].cells }); delete f.clues['Zones:Quote']; }, 'or by some other name');
  same((f, clues) => { for (const c of clues) { c.number = c.label; delete c.label; } }, 'lettered as numbers are');
  same((f, clues) => { for (const c of clues) delete c.label; }, 'lettered only in the grid');
  same((f, clues) => { f.puzzle = f.puzzle.map((row) => row.map((v) => (v === '#' ? v : 0))); for (const c of clues) delete c.label; }, 'not lettered at all');
  same((f) => { f.kind.push('http://ipuz.org/crossword#1'); }, 'tagged as a crossword too');
  // In the file's order, not the alphabet's.
  const turned = parse(file((f, clues) => clues.reverse()));
  assert.deepEqual(inDir(turned, 'down').map((w) => w.num), ['E', 'D', 'C', 'B', 'A']);
  assert.deepEqual(inDir(turned, 'acrostic').map((w) => spelled(turned, w)), ['HTIAF']);
  assert.deepEqual(inDir(p, 'down').map((w) => spelled(p, w)), answers);
});

test('says what is wrong with an acrostic it can’t play', () => {
  const noSquares = /^Error: This acrostic doesn’t say which squares its clues fill, so it can’t be played\.$/;
  refuses((f, clues) => { for (const c of clues) delete c.cells; }, noSquares);
  refuses((f) => { f.clues = { Clues: [['A', 'In favor of'], 'Bury'] }; }, noSquares);
  for (const clues of [undefined, null, [], {}, 'A', { Clues: 'A' }, { Clues: [null, 5] }]) refuses((f) => { f.clues = clues; }, noSquares);

  const misfit = /^Error: The clues in this \.ipuz file don’t fit its grid\.$/;
  refuses((f, clues) => { clues.pop(); }, misfit);
  refuses((f, clues) => { delete clues[0].cells; }, misfit);
  refuses((f, clues) => { clues[0].cells[0] = [0, 0]; }, misfit); // in two answers
  refuses((f, clues) => { clues[0].cells[0] = [1, 0]; }, misfit); // a block
  for (const cell of [[7, 1], [-1, 0], [0.5, 0], [1e9, 1e9], [], null, 'A', ['x', 'y'], { 0: 6, 1: 1 }]) refuses((f, clues) => { clues[0].cells[0] = cell; }, misfit);
  refuses((f, clues) => { clues[0].cells = Array(200_000).fill([6, 1]); }, misfit);
  refuses((f, clues) => { f.clues.Clues = Array(200_000).fill(clues[0]); }, misfit);

  refuses((f) => { delete f.solution; }, /no solution/);
  refuses((f) => { f.solution[0][0] = null; }, /missing part/);
  refuses((f) => { f.solution[0][0] = '?'; }, /can’t handle/);
  refuses((f) => { f.dimensions.width = 51; }, /too big/);
  refuses((f) => { f.solution[0][0] = 'IT'; }, /^Error: This acrostic has a square with more than one letter, so it can’t be played\.$/);
});

test('a file made to trip the reader gets a short error like any other', () => {
  const odd = { toString: null, valueOf: null }; // nothing can be made of it
  refuses((f, clues) => { clues[0].clue = odd; }, /^Error: This \.ipuz file is damaged\.$/);
  refuses((f) => { f.kind = [odd]; }, /damaged/);
  refuses((f) => { f.puzzle[0][0] = odd; f.title = odd; }, /damaged/);
  refuses((f, clues) => { clues[0].cells[0] = [odd, odd]; }, /damaged/);

  // Names every object has, as names of lists and letters of clues.
  const text = JSON.stringify(file((f, clues) => { clues[0].label = '__proto__'; clues[1].label = 'toString'; }));
  const p = validatePuzzle(parseIpuz(text.replace('"Zones:Quote":', '"__proto__":').replace('"Clues":', '"constructor":')));
  assert.deepEqual(inDir(p, 'down').map((w) => w.num), ['__proto_', 'toString', 'C', 'D', 'E']);
});

test('writes the sample as it is', () => {
  // The room keeps no date, and the block and empty marks go without saying.
  const { block, empty, copyright, ...written } = toIpuz(parse(sample));
  assert.deepEqual(JSON.parse(JSON.stringify(written)), sample);
});

test('writes an acrostic that reads back the same', () => {
  const p = parse(file((f, clues) => {
    Object.assign(f, {
      title: 'This &amp; That', notes: 'One<br>two', explanation: 'More &lt;of&gt; it<br><br>And more', difficulty: 'Thursday',
      'org.libipuz:quote': '“I think,” therefore I am &amp;', 'org.libipuz:source': 'F. &lt;Aith&gt;',
    });
    clues[0].clue = 'In <i>favor</i> of (1)';
    f.puzzle[0][0] = { cell: '1B', value: 'I', style: { shapebg: 'circle', color: 'FFCC00' } };
    f.puzzle[3][6] = null;
  }));
  assert.equal(p.difficulty, 'Thursday');
  assert.deepEqual(p.preRevealed, [[0, 0]]);
  const written = toIpuz(p);
  assert.equal(written['org.libipuz:quote'], '“I think,” therefore I am &amp;');
  assert.equal(written['org.libipuz:source'], 'F. &lt;Aith&gt;');
  assert.equal(written.explanation, 'More &lt;of&gt; it<br><br>And more');
  assert.equal(written.puzzle[0][0].cell, '1B');
  assert.equal(written.puzzle[1][6], '12A');
  assert.deepEqual(parse(written), p);
});

test('a download names a quotation and source only when the explanation has them for certain', () => {
  const download = (explanation) => {
    const p = { ...parse(file()), explanation }, f = toIpuz(p);
    assert.equal(parse(f).explanation, explanation, 'and reads back the same either way');
    return [f['org.libipuz:quote'], f['org.libipuz:source'], f.explanation];
  };
  const no = undefined;
  assert.deepEqual(download('“I think, therefore I am” — F. Aith'), [QUOTE, SOURCE, no]);
  assert.deepEqual(download('“I think, therefore I am” — Descartes\n\nMore'), [QUOTE, 'Descartes', 'More']);
  assert.deepEqual(download('“I think, therefore I am”'), [QUOTE, no, no]);
  assert.deepEqual(download('— F. Aith\n\nMore'), [no, SOURCE, 'More']);
  for (const other of ['', '“I drink, therefore I am” — F. Aith', '— Descartes', 'I think, therefore I am', '“I think, therefore I am”\nMore', '“I think, therefore I am”, he said', '“I think,  therefore I am”']) {
    assert.deepEqual(download(other), [no, no, other.replace(/\n/g, '<br>') || no], other);
  }
});
