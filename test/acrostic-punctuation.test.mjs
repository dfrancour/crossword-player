// An acrostic's punctuation on the board: where it goes, and that it's all of
// the quotation that players are sent before the end (core/quotation.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrosticWords } from '../core/acrostic.mjs';
import { cleanPuzzle, publicPuzzle, validatePuzzle } from '../core/format.mjs';
import { toIpuz } from '../core/ipuz.mjs';
import { punctuationOf, wordsOf } from '../core/quotation.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { Room } from '../core/room.mjs';
import { stretchesOf } from '../client/kinds.mjs';
import { readPunctuation } from '../client/punctuation.mjs';
import { acrostic, sample, spelled } from './acrostics.mjs';
import { puzzle as crossword } from './wrangler.mjs';

// A grid with something to say, all of it the answer to one clue.
function saying(quote, ...rows) {
  const solution = rows.map((row) => [...row].map((c) => (c === '#' ? null : c)));
  const cells = solution.flatMap((row, y) => row.flatMap((v, x) => (v ? [[x, y]] : [])));
  return validatePuzzle({
    format: 1, kind: 'acrostic', title: 'T', author: '', copyright: '', explanation: `“${quote}” — Someone, Somewhere`,
    w: rows[0].length, h: rows.length, solution, styles: {}, preRevealed: [],
    words: acrosticWords(solution, [{ num: 'A', clue: 'All of it', cells }]),
  });
}
// Each square's: what's by the word before it | in the middle | by the word after.
const shown = (...how) => Object.fromEntries(punctuationOf(saying(...how))
  .map(({ x, y, after = '', middle = '', before = '' }) => [`${x},${y}`, `${after}|${middle}|${before}`]));

test('each mark is in the black square beside its word', () => {
  assert.deepEqual(shown('Go, she said.', 'GO#SHE#SAID#'), { '2,0': ',||', '11,0': '.||' });
  assert.deepEqual(shown('“Go,” she said. “Now!”', '#GO#SHE#SAID#NOW#'), { '0,0': '||“', '3,0': ',”||', '12,0': '.||“', '16,0': '!”||' });
  assert.deepEqual(shown('no (or so) it is', 'NO#OR#SO#IT#IS'), { '2,0': '||(', '8,0': ')||' });
  assert.deepEqual(shown('no "or" so', 'NO#OR#SO'), { '2,0': '||“', '5,0': '”||' }, 'straight quotes are curled');
  assert.deepEqual(shown('a „so“ b «so» c « so » d', 'A#SO#B#SO#C#SO#D'), { '1,0': '||„', '4,0': '“||', '6,0': '||«', '9,0': '»||', '11,0': '||«', '14,0': '»||' });
});

test('a mark without a square there isn’t shown, and the rest are', () => {
  // Before the first word, and after one at the end of a row, or of the grid.
  assert.deepEqual(shown('“Go,” she said, “now.”', 'GO#SHE', '#SAID#', 'NOW###'), { '2,0': ',”||', '5,1': ',||', '3,2': '.”||' });
  assert.deepEqual(shown('Oh, no, she said', 'OH#NO', '#SHE#', 'SAID#'), { '2,0': ',||' }, 'not at the start of the next row');
  assert.deepEqual(shown('Oh no “she said', 'OH#NO', '#SHE#', 'SAID#'), { '0,1': '||“' }, 'but an opening one is, by its word');
  assert.deepEqual(shown('Oh no — she said', 'OH#NO', '#SHE#', 'SAID#'), {}, 'and a dash goes after a word');
  assert.deepEqual(shown('Oh, no.', 'OHNO'), {}, 'nor between two squares');
  const gap = saying('Oh, no.', 'OH#NO#');
  gap.styles['2,0'] = { void: true };
  assert.deepEqual(punctuationOf(gap), [{ x: 5, y: 0, after: '.' }], 'nor in a gap in the grid’s shape');
});

test('an apostrophe is in its own square, or nowhere', () => {
  assert.deepEqual(shown('I don’t', 'I#DON#T'), { '5,0': '|’|' });
  assert.deepEqual(shown("I don't", 'I#DON#T'), { '5,0': '|’|' });
  assert.deepEqual(shown('I donʼt', 'I#DON#T'), { '5,0': '|’|' });
  assert.deepEqual(shown('I don’t, no', 'I#DONT#NO'), { '6,0': ',||' });
  assert.deepEqual(shown('I don’t', 'I#DON', '#T###'), {}, 'or at the end of a row');
  assert.deepEqual(shown('The dogs’ bed, ’tis so', 'THE#DOGS#BED#TIS#SO'), { '8,0': '’||', '12,0': ',||’' });
});

test('a typed single quote opens a quotation if a later one closes it, and is an apostrophe if not', () => {
  const NO = { '7,0': '||‘', '10,0': '’||' };
  assert.deepEqual(shown("He said 'no' and 'yes', 'twas so.", 'HE#SAID#NO#AND#YES#TWAS#SO#'), { ...NO, '14,0': '||‘', '18,0': '’,||’', '26,0': '.||' });
  assert.deepEqual(shown("He said 'no'", 'HE#SAID#NO#'), NO);
  assert.deepEqual(shown("'Twas so.", '#TWAS#SO#'), { '0,0': '||’', '8,0': '.||' });
  assert.deepEqual(shown("'Tis 'no'", '#TIS#NO#'), { '0,0': '||’', '4,0': '||‘', '7,0': '’||' }, 'the later one closes the nearest');
  assert.deepEqual(shown("'I can't,' he said", '#I#CAN#T#HE#SAID'), { '0,0': '||‘', '6,0': '|’|', '8,0': ',’||' }, 'one inside a word doesn’t close it');
  assert.deepEqual(shown('A "\'no\'" so', 'A#NO#SO'), { '1,0': '||“‘', '4,0': '’”||' });
  assert.deepEqual(shown("The boys' day", 'THE#BOYS#DAY'), { '8,0': '’||' });
});

test('dashes and ellipses, however they’re typed', () => {
  for (const dash of ['—', ' — ', '--', ' -- ', '― ']) assert.deepEqual(shown(`so${dash}no`, 'SO#NO'), { '2,0': '|—|' }, dash);
  assert.deepEqual(shown('so – no twenty-four', 'SO#NO#TWENTY#FOUR'), { '2,0': '|–|', '12,0': '|-|' });
  for (const dots of ['…', '...', ' . . . ', ' … ']) assert.deepEqual(shown(`so${dots}no`, 'SO#NO')['2,0'].replaceAll('|', ''), '…', dots);
  assert.deepEqual(shown('…so—“no”', '#SO#NO#'), { '0,0': '||…', '3,0': '—||“', '6,0': '”||' });
});

test('marks share a square, those nearest the word before first, as far as there’s room', () => {
  assert.deepEqual(shown('“No,” “so”', '#NO#SO#'), { '0,0': '||“', '3,0': ',”||“', '6,0': '”||' });
  assert.deepEqual(shown('“No!”—“so”', 'NO#SO#'), { '2,0': '!”—||“', '5,0': '”||' });
  assert.deepEqual(shown('No?’”—(“so', 'NO#SO'), { '2,0': '?’”—||(“' });
  assert.deepEqual(shown('No?!…’”—(“so', 'NO#SO'), { '2,0': '?!…’”—||' });
  assert.deepEqual(shown('No?!…’”(“so', 'NO#SO'), { '2,0': '?!…’”||“' }, 'the one by its word');
  assert.deepEqual(shown('No?!…’”—(“so', 'NO##SO'), { '2,0': '?!…’”—||', '3,0': '||(“' }, 'or have one each');
});

test('a crowd is drawn smaller, and its dash short', () => {
  const { drawn } = readPunctuation({});
  const at = (after, before = '') => { const d = drawn({ x: 0, y: 0, after, before }); return `${d.after}|${d.before} ${d.fit.toFixed(2)}`; };
  assert.deepEqual([at(','), at(',”'), at('?’”'), at('…”'), at('.', '“')], [',| 1.00', ',”| 1.00', '?’”| 1.00', '…”| 1.00', '.|“ 1.00']);
  assert.deepEqual([at('—', '“'), at('!”—', '“'), at('?’”—', '(“')], ['—|“ 0.71', '!”–|“ 0.63', '?’”–|(“ 0.45']);
  assert.equal(drawn({ x: 0, y: 0, middle: '—' }).fit, 1);
});

test('letters are lined up without their accents, those written as one by two, and digits as they are', () => {
  assert.deepEqual(shown('Cæsar’s œuvre: ﬁne, Straße.', 'CAESAR#S#OEUVRE#FINE#STRASSE#'), { '6,0': '|’|', '15,0': ':||', '20,0': ',||', '28,0': '.||' });
  assert.deepEqual(shown('ÆON, ŒIL, GROẞ, ǽ.', 'AEON#OEIL#GROSS#AE#'), { '4,0': ',||', '9,0': ',||', '15,0': ',||', '18,0': '.||' });
  assert.deepEqual(shown('Déjà, vu: 24, no', 'DEJA#VU#24#NO'), { '4,0': ',||', '7,0': ':||', '10,0': ',||' });
  assert.deepEqual(shown('Déjà, vu'.normalize('NFD'), 'DEJA#VU'), { '4,0': ',||' });
});

test('quotation marks round all of it have their squares, though it’s always kept in a pair', () => {
  const file = (quote, row = '#GO#SHE#SAID#') => JSON.stringify({
    version: 'http://ipuz.org/v2', kind: ['http://ipuz.org/acrostic#1'], dimensions: { width: row.length, height: 1 }, 'org.libipuz:quote': quote,
    puzzle: [[...row]], solution: [[...row]], clues: { Clues: [{ label: 'A', clue: 'All of it', cells: [...row].flatMap((c, x) => (c === '#' ? [] : [[x, 0]])) }] },
  });
  const marks = (p) => punctuationOf(p).map(({ x, after, before }) => [x, after ?? before]);
  for (const quote of ['“Go, she said.”', '"Go, she said."']) {
    const p = parseIpuz(file(quote)), kept = validatePuzzle(cleanPuzzle(p));
    assert.deepEqual(marks(kept), [[0, '“'], [3, ','], [12, '.”']]);
    assert.equal(p.explanation, '“Go, she said.”', 'and it reads as it did');
    assert.equal('quoted' in publicPuzzle(kept), false);
    assert.deepEqual(parseIpuz(JSON.stringify(toIpuz(kept))), p, 'a download has them');
    // A room opened before it was kept that they were there.
    const { quoted, ...old } = kept;
    assert.deepEqual(marks(old), [[3, ','], [12, '.']]);
  }
  assert.deepEqual(marks(parseIpuz(file('“‘Go,’ she said.”'))), [[0, '“‘'], [3, ',’'], [12, '.”']]);
  assert.equal('quoted' in parseIpuz(file('“Go,” she said.')), false);
  assert.throws(() => validatePuzzle({ ...parseIpuz(file('Go, she said.')), quoted: 'yes' }), /quoted must be/);
});

test('a quotation that isn’t the grid’s has nothing to show', () => {
  const own = saying('Go, she said.', 'GO#SHE#SAID#');
  assert.equal(punctuationOf(own).length, 2);
  for (const explanation of [
    undefined, '', 'Go, she said.', '— Someone, Somewhere', '“Go, she sang.” — Someone', '“Go, she said, she did.” — Someone', '“Go, she.” — Someone',
    'It’s a joke.\n\n“Go, she said.” — Someone',
  ]) {
    const p = { ...own, explanation }, sent = publicPuzzle(p);
    assert.equal('punctuation' in sent, false, explanation);
    assert.equal(wordsOf(p), p.words);
  }
  assert.equal('punctuation' in publicPuzzle(acrostic()), false);
});

test('only punctuation is ever sent, though more is written between the letters', () => {
  // In other alphabets there are no squares for it, and it says something.
  assert.deepEqual(shown('so (привет), no & “yes”, 5% π, $5 ™ go', 'SO#NO#YES#5#5#GO'), { '5,0': '||“', '9,0': '”,||' });
  const signs = new Set(punctuationOf(sample()).flatMap(({ x, y, ...side }) => Object.values(side).flatMap((s) => [...s])));
  assert.deepEqual([...signs].sort(), [',', '-', '.']);
});

test('what players are sent has the marks and their squares, and none of the letters', () => {
  const puzzle = sample(), room = new Room(puzzle, { defer: () => {} });
  const inbox = [], conn = { identity: 'a', name: 'a', lastSeq: 0, send: (m) => inbox.push(m), close() {} };
  room.join(conn);
  room.open(conn);
  room.handle(conn, { t: 'set', cells: [[0, 0, 'X']], dir: 'across' });
  room.handle(conn, { t: 'check', scope: 'puzzle', x: 0, y: 0, dir: 'across' });
  const sent = publicPuzzle(puzzle);
  assert.deepEqual(sent.punctuation, [
    { x: 3, y: 1, after: ',' }, { x: 13, y: 1, after: ',' }, { x: 5, y: 4, middle: '-' }, { x: 16, y: 4, after: ',' },
    { x: 5, y: 8, after: ',' }, { x: 7, y: 10, after: ',' }, { x: 12, y: 13, after: '.' },
  ]);
  // Exactly what it was without them, but for that, and its one hyphenated word.
  const { punctuation, words, ...rest } = sent, { words: grid, ...bare } = publicPuzzle({ ...puzzle, explanation: '' });
  assert.deepEqual(rest, bare);
  const at = grid.findIndex((w) => w.dir === 'across' && String(w.cells[0]) === '6,4'), hyphened = { ...grid[at - 1], cells: [...grid[at - 1].cells, ...grid[at].cells] };
  assert.deepEqual(words, grid.toSpliced(at - 1, 2, hyphened).map((w, i) => ({ ...w, i })));
  assert.doesNotMatch(JSON.stringify([inbox, room.summary(), room.snapshotFor(conn), sent]), /did not|happen|Twain/i);
  assert.doesNotMatch(JSON.stringify(inbox), /punctuation/, 'it comes with the puzzle, not with each move');
});

test('a crossword is sent as it was', () => {
  for (const explanation of [undefined, '“Cat!”', '“C-a-t” — Someone']) assert.equal('punctuation' in publicPuzzle({ ...crossword, explanation }), false);
});

test('DON’T is one word to play, whether or not there’s a square for its apostrophe', () => {
  const words = (...how) => { const p = saying(...how); return publicPuzzle(p).words.filter((w) => w.dir === 'across').map((w) => spelled(p, w)).join(' '); };
  assert.equal(words('I don’t, he’d say', 'I#DON#T#HE#D#SAY'), 'I DONT HED SAY');
  assert.equal(words('I don’t', 'I#DON', '#T###'), 'I DONT');
  assert.equal(words('at 9 a.m. I’d’ve', 'AT#9#A#M#I#D#VE'), 'AT 9 AM IDVE');
  assert.equal(words('O’Brien’s rock’n’roll', 'O#BRIEN#S#ROCK#N#ROLL'), 'OBRIENS ROCKNROLL');
  assert.equal(words('[T]he cat(s), (un)happy', 'T#HE#CAT#S#UN#HAPPY'), 'THE CATS UNHAPPY');
  assert.equal(words('the U.S.’s “Hamlet”’s', 'THE#U#S#S#HAMLET#S'), 'THE USS HAMLETS');
  assert.equal(words('1,000 at 10:30, 9/11', '1#000#AT#10#30#9#11'), '1000 AT 1030 911');
  assert.equal(words('1, 2 and/or a,b', '1#2#AND#OR#A#B'), '1 2 AND OR A B');
  assert.equal(words('rock ’n’ roll o’ mine (so) “no” J. R.', 'ROCK#N#ROLL#O#MINE#SO#NO#J#R'), 'ROCK N ROLL O MINE SO NO J R');
  assert.equal(words('so…no “so”—‘no’', 'SO#NO#SO#NO'), 'SO NO SO NO');
  assert.equal(words('my mother-in-law’s x‑ray', 'MY#MOTHER#IN#LAW#S#X#RAY'), 'MY MOTHERINLAWS XRAY');
  assert.equal(words('U.S.-led (ex-)pro-“so”', 'U#S#LED#EX#PRO#SO'), 'USLED EXPROSO');
  assert.equal(words('two- or three-day – no -- so - go', 'TWO#OR#THREE#DAY#NO#SO#GO'), 'TWO OR THREEDAY NO SO GO', 'a hyphen by a space, or for a dash, is between two');
  assert.equal(words('dogs’ beds, ’tis a—b', 'DOGS#BEDS#TIS#A#B'), 'DOGS BEDS TIS A B', 'and any other mark is between two');

  const p = saying('I don’t, no', 'I#DON#T#NO'), stored = structuredClone(p), sent = publicPuzzle(p).words;
  assert.deepEqual(sent.map((w) => w.i), [...sent.keys()]);
  assert.deepEqual(sent.map((w) => w.dir), ['down', 'across', 'across', 'across', 'acrostic']);
  assert.deepEqual(p, stored, 'what’s stored is the grid’s');
  assert.deepEqual(new Room(p, { defer: () => {} }).scopeCells({ scope: 'word', x: 6, y: 0, dir: 'across' }), [[2, 0], [3, 0], [4, 0], [6, 0]], 'a check takes all of it');
});

test('a word is outlined over its apostrophe, and row by row', () => {
  const { words } = publicPuzzle(saying('I don’t', 'I#DON#T'));
  assert.equal(stretchesOf(words.find((w) => w.cells.length === 4)).length, 1);
  assert.equal(stretchesOf({ dir: 'across', cells: [[3, 0], [4, 0], [0, 1], [2, 1]] }).length, 2);
  assert.equal(stretchesOf({ dir: 'down', cells: [[2, 0], [3, 0], [4, 0], [6, 0]] }).length, 2, 'an answer’s squares are apart');
});

test('a screen reader hears the marks on either side of a word', () => {
  const { at, says, beside } = readPunctuation({ punctuation: punctuationOf(saying('“Don’t,” she said. “No—wait…”', '#DON#T#SHE#SAID#NO#WAIT#')) });
  assert.equal(beside([[1, 0], [2, 0], [3, 0], [5, 0]]), 'open quote before, apostrophe after square 3, comma, close quote after');
  assert.equal(beside([[11, 0], [12, 0], [13, 0], [14, 0]]), 'period after');
  assert.equal(beside([[16, 0], [17, 0]]), 'open quote before, dash after');
  assert.equal(says(at(15, 0)), 'period, open quote');
  assert.equal(readPunctuation({}).beside([[0, 0]]), '');
});
