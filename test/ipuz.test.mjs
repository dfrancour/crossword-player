import test from 'node:test';
import assert from 'node:assert/strict';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { validatePuzzle } from '../core/format.mjs';
import { ipuzFilename, toIpuz } from '../core/ipuz.mjs';

// C A T
// A # O
// B E D
function ipuz(extra = {}) {
  return {
    version: 'http://ipuz.org/v2',
    kind: ['http://ipuz.org/crossword#1'],
    title: '<i>Cats</i> &amp; Dogs',
    author: 'Me',
    dimensions: { width: 3, height: 3 },
    puzzle: [[1, 2, 3], [4, '#', 0], [5, 0, 0]],
    solution: [['C', 'A', 'T'], ['A', '#', 'O'], ['B', 'E', 'D']],
    clues: {
      Across: [[1, 'Pet'], [5, 'Taxi']],
      Down: [[1, 'Taxi'], { number: 3, clue: 'Pull' }, [2, 'unused']],
    },
    ...extra,
  };
}
const parse = (p) => validatePuzzle(parseIpuz(JSON.stringify(p)));
const word = (p, dir, num) => p.words.find((w) => w.dir === dir && w.num === num);

test('reads a plain crossword', () => {
  const p = parse(ipuz());
  assert.equal(p.title, 'Cats & Dogs');
  assert.deepEqual(p.solution[1], ['A', null, 'O']);
  assert.deepEqual(p.words.map((w) => `${w.num}${w.dir[0]}`), ['1a', '1d', '3d', '5a']);
  assert.equal(word(p, 'across', '5').clue, 'Taxi');
  assert.deepEqual(word(p, 'down', '3').cells, [[2, 0], [2, 1], [2, 2]]);
  assert.equal(word(p, 'down', '3').clue, 'Pull');
});

test('joins the intro and notes as plain text', () => {
  const p = parse(ipuz({ intro: '<p>Some squares hold <b>a word</b>.</p><p>Enjoy!</p>', notes: 'From the editor' }));
  assert.equal(p.notes, 'Some squares hold a word.\nEnjoy!\n\nFrom the editor');
  assert.equal(parse(ipuz()).notes, '');
});

test('keeps the explanation, as plain text', () => {
  assert.equal(parse(ipuz({ explanation: 'The <b>theme</b>:<br>cats &amp; dogs' })).explanation, 'The theme:\ncats & dogs');
  assert.equal(parse(ipuz()).explanation, '');
});

test('accepts the version 1 ipuz(...) wrapper and lowercase or accented answers', () => {
  const src = ipuz({ solution: [['c', 'á', 'T'], ['A', '#', 'O'], ['B', 'E', { value: 'd' }]] });
  const p = validatePuzzle(parseIpuz(`ipuz(${JSON.stringify(src)})`));
  assert.deepEqual(p.solution[0], ['C', 'A', 'T']);
  assert.equal(p.solution[2][2], 'D');
});

test('rebus answers, given letters, circles, shading and named styles', () => {
  const p = parse(ipuz({
    styles: { ring: { shapebg: 'circle' } },
    puzzle: [[{ cell: 1, style: 'ring' }, 2, { cell: 3, style: { color: 'FFCC00' } }], [4, '#', { cell: 0, value: 'O' }], [5, 0, { cell: 0, style: { highlight: true } }]],
    solution: [['CAT', 'A', 'T'], ['A', '#', 'O'], ['B', 'E', 'D']],
  }));
  assert.equal(p.solution[0][0], 'CAT');
  assert.deepEqual(p.styles['0,0'], { circle: true });
  assert.deepEqual(p.styles['2,0'], { bg: '#FFCC00' });
  assert.ok(p.styles['2,2'].bg);
  assert.deepEqual(p.preRevealed, [[2, 1]]);
});

test('bars split words and omitted squares become voids', () => {
  // A B | C      bar right of B splits 1-Across into AB and C (one square, no word)
  // D # E
  const p = parse({
    kind: ['http://ipuz.org/crossword#1'],
    dimensions: { width: 3, height: 2 },
    puzzle: [[1, { cell: 2, style: { barred: 'R' } }, 3], [0, null, 0]],
    solution: [['A', 'B', 'C'], ['D', null, 'E']],
    clues: { Across: [[1, 'Ab']], Down: [[1, 'Ad'], [3, 'Ce']] },
  });
  assert.deepEqual(word(p, 'across', '1').cells, [[0, 0], [1, 0]]);
  assert.equal(p.words.filter((w) => w.dir === 'across').length, 1);
  assert.deepEqual(p.styles['1,0'], { wallRight: true });
  assert.deepEqual(p.styles['1,1'], { void: true });
  assert.equal(p.solution[1][1], null);
});

test('continued clues and cross-references link words', () => {
  const p = parse(ipuz({
    showenumerations: true,
    clues: {
      Across: [{ number: 1, clue: 'Pet that naps', enumeration: '3', continued: [{ direction: 'Down', number: 3 }] }, [5, 'Taxi']],
      Down: [{ number: 1, clue: 'See 5-Across', references: [{ direction: 'Across', number: 5 }] }],
    },
  }));
  const a1 = word(p, 'across', '1'), d3 = word(p, 'down', '3'), d1 = word(p, 'down', '1'), a5 = word(p, 'across', '5');
  assert.equal(a1.clue, 'Pet that naps (3)');
  assert.equal(d3.clue, 'See 1 Across');
  assert.deepEqual(a1.linked, [d3.i]);
  assert.deepEqual(d3.linked, [a1.i]);
  assert.deepEqual(d1.linked, [a5.i]);
});

test('clues can name words by first square, and unnumbered clues fill in order', () => {
  const p = parse(ipuz({
    clues: {
      'Across:Across': [{ cells: [[1, 3], [2, 3], [3, 3]], clue: 'Taxi' }, { location: [1, 1], clue: 'Pet' }],
      Down: ['First down', 'Second down'],
    },
  }));
  assert.equal(word(p, 'across', '1').clue, 'Pet');
  assert.equal(word(p, 'across', '5').clue, 'Taxi');
  assert.equal(word(p, 'down', '1').clue, 'First down');
  assert.equal(word(p, 'down', '3').clue, 'Second down');
});

// A B C      every square of the top row and the left column starts a word, so
// D E F      a clue read one square off lands on another word
// G H I
function counted(from, extra = {}) {
  const at = (n, dir, cells) => ({ number: n, clue: `${n} ${dir}`, cells: cells.map(([x, y]) => [x + from, y + from]), ...extra });
  const line = [0, 1, 2];
  return ipuz({
    puzzle: [[1, 2, 3], [4, { cell: 5, style: { barred: 'TL' } }, 0], [6, 0, 0]],
    solution: [['A', 'B', 'C'], ['D', 'E', 'F'], ['G', 'H', 'I']],
    clues: {
      Across: [at(1, 'across', line.map((x) => [x, 0])), at(5, 'across', [[1, 1], [2, 1]]), at(6, 'across', line.map((x) => [x, 2]))],
      Down: [at(1, 'down', line.map((y) => [0, y])), at(3, 'down', line.map((y) => [2, y])), at(5, 'down', [[1, 1], [1, 2]])],
    },
  });
}

test('clues land on their words whether squares are counted from 0 or 1', () => {
  for (const from of [0, 1]) {
    const p = parse(counted(from));
    assert.deepEqual(p.words.map((w) => w.clue), p.words.map((w) => `${w.num} ${w.dir}`), `from ${from}`);
    // Without numbers there are only the squares to go by.
    const bare = parse(counted(from, { number: undefined }));
    assert.deepEqual(bare.words.map((w) => w.clue), p.words.map((w) => w.clue), `from ${from}, no numbers`);
  }
});

test('an arrowword’s clues go to their squares, not the block they’re printed in', () => {
  const p = parse(ipuz({
    kind: ['http://ipuz.org/crossword/arrowword#1'],
    puzzle: [[0, 0, 0], [0, '#', 0], [0, 0, 0]],
    clues: {
      Across: [{ clue: 'Taxi', cells: [[0, 2], [1, 2], [2, 2]], location: [0, 0] }],
      Down: [{ clue: 'Pull', cells: [[2, 0], [2, 1], [2, 2]], location: [0, 0] }],
    },
  }));
  assert.deepEqual(p.words.map((w) => w.clue), ['', '', 'Pull', 'Taxi']);
});

test('refuses a file none of whose clues fit the grid', () => {
  const clues = { Clues: [{ label: 'A', clue: 'Scattered', cells: [[0, 0], [2, 1], [1, 2]] }] };
  assert.throws(() => parse(ipuz({ kind: ['http://ipuz.org/crossword#1', 'http://ipuz.org/acrostic#1'], clues })), /clues .* don’t fit its grid/);
  assert.equal(parse(ipuz({ clues: {} })).words.length, 4, 'one with no clues at all still opens');
});

test('downloads count squares from 0, as the format does', () => {
  const [one, five] = toIpuz(parse(ipuz())).clues.Across;
  assert.deepEqual(one.cells, [[0, 0], [1, 0], [2, 0]]);
  assert.deepEqual(five.cells, [[0, 2], [1, 2], [2, 2]]);
});

test('falls back to standard numbering when the grid has no numbers', () => {
  const p = parse(ipuz({ puzzle: [[0, 0, 0], [0, '#', 0], [0, 0, 0]] }));
  assert.deepEqual(p.words.map((w) => w.num), ['1', '1', '2', '3']);
});

test('says what is wrong with files it cannot play', () => {
  assert.throws(() => parseIpuz('not json'), /isn’t a \.puz or \.ipuz file/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ kind: ['http://ipuz.org/sudoku#1'] }))), /Only crossword/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ kind: ['http://ipuz.org/crossword/diagramless#1'] }))), /Diagramless/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ solution: undefined }))), /no solution/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ solution: [['C', 'A', 'T'], ['A', '#', 'O'], ['B', 'E', null]] }))), /missing part/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ solution: [['C', 'A', '?'], ['A', '#', 'O'], ['B', 'E', 'D']] }))), /can’t handle/);
  assert.throws(() => parseIpuz(JSON.stringify(ipuz({ dimensions: { width: 60, height: 3 } }))), /too big/);
});

test('writes a puzzle that reads back the same', () => {
  const p = parse(ipuz({
    title: 'Cats &lt;&amp;&gt; Dogs',
    intro: 'Line one<br>Line <i>two</i> &amp; more',
    explanation: 'Cats <i>and</i> dogs<br>&amp; more',
    styles: { ring: { shapebg: 'circle' } },
    puzzle: [[{ cell: 1, style: 'ring' }, { cell: 2, style: { barred: 'B' } }, { cell: 3, style: { color: 'FFCC00' } }], [4, '#', { cell: 0, value: 'O' }], [5, 0, 0]],
    solution: [['CAT', 'A', 'T'], ['A', '#', 'O'], ['B', 'E', 'D']],
    clues: {
      Across: [{ number: 1, clue: '<i>Pet</i>', continued: [{ direction: 'Down', number: 3 }] }, [5, 'Taxi']],
      Down: [[1, 'Taxi'], [2, 'Ae']],
    },
  }));
  assert.equal(p.title, 'Cats <&> Dogs');
  assert.equal(p.notes, 'Line one\nLine two & more');
  assert.equal(p.explanation, 'Cats and dogs\n& more');
  assert.deepEqual(parse(toIpuz(p)), p);

  // Omitted squares, bars on the right, the second row of a puzzle with no words
  // starting in it, and a cell numbered out of order.
  const q = parse({
    kind: ['http://ipuz.org/crossword#1'],
    dimensions: { width: 3, height: 2 },
    puzzle: [['7a', { cell: 2, style: { barred: 'R' } }, 3], [0, null, 0]],
    solution: [['A', 'B', 'C'], ['D', null, 'E']],
    clues: { Across: [['7a', 'Ab']], Down: [['7a', 'Ad'], [3, 'Ce']] },
  });
  assert.deepEqual(parse(toIpuz(q)), q);
});

test('titles and bylines show their entities as characters', () => {
  const p = parse(ipuz({ title: 'Don&rsquo;t &#8220;Stop&#x201D; &amp;lt;', author: 'A &mdash; B&hellip; &bogus; &#0;' }));
  assert.equal(p.title, 'Don’t “Stop” &lt;');
  assert.equal(p.author, 'A — B… &bogus; &#0;');
  assert.equal(parse(ipuz({ title: 'Say "When"' })).title, 'Say "When"');
});

test('a daily puzzle downloads with its date', () => {
  const p = { ...parse(ipuz()), daily: '2026-12-07' };
  assert.equal(toIpuz(p).date, '12/07/2026');
  assert.equal(toIpuz(parse(ipuz())).date, undefined);
  assert.equal(ipuzFilename('Shall We?', '2026-12-07'), '2026-12-07 Shall We.ipuz');
});

test('writes any color the format allows as ipuz hex', () => {
  const p = parse(ipuz());
  p.styles = { '0,0': { bg: '#abcd' }, '1,0': { bg: 'rgb(255, 0, 50%)' }, '2,0': { bg: '#11223344' } };
  const cells = toIpuz(p).puzzle[0].map((c) => c.style.color);
  assert.deepEqual(cells, ['abc', 'ff0080', '112233']);
});

test('names the file after the title', () => {
  assert.equal(ipuzFilename('Sunday: "Big" / Small?'), 'Sunday Big Small.ipuz');
  assert.equal(ipuzFilename('Café'), 'Café.ipuz');
  assert.equal(ipuzFilename(' / '), 'puzzle.ipuz');
});

test('difficulty: the puzzle\'s own when it names a weekday, else its date\'s weekday', () => {
  assert.equal(parse(ipuz({ difficulty: 'Thursday', date: '12/05/2026' })).difficulty, 'Thursday');
  assert.equal(parse(ipuz({ difficulty: 'sat' })).difficulty, 'Saturday');
  assert.equal(parse(ipuz({ difficulty: 'Hard', date: '12/05/2026' })).difficulty, 'Saturday');
  assert.equal(parse(ipuz({ date: '2/31/2026' })).difficulty, undefined, 'not a real day');
  assert.equal(parse(ipuz()).difficulty, undefined);
});
