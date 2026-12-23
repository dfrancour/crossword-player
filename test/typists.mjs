// People typing on made-up acrostics, and where their letters end up: for
// nav.test.mjs, which says how often one may go wrong. A board has random
// letters, as often as English has them, and some of its squares are filled.
// They look at the board before each key, and know nothing of how nav.mjs works.
import { acrosticWords } from '../core/acrostic.mjs';

const LETTERS = Object.entries({ E: 12, T: 9, A: 8, O: 8, I: 7, N: 7, S: 6, H: 6, R: 6, D: 4, L: 4, U: 3, C: 3, M: 3, W: 2, F: 2, G: 2, Y: 2, P: 2, B: 1, V: 1, K: 1 })
  .flatMap(([letter, n]) => Array(n).fill(letter));
const WORDS = 4;         // they go through
const PARTNER = 0.3;     // how often a partner fills a square between two keys

/** @param {number} seed */
export function random(seed) {
  let s = seed;
  const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
  return { next, below: (n) => Math.floor(next() * n), of: (list) => list[Math.floor(next() * list.length)] };
}

// Words of 1 to 9 letters, 14 squares across; ten answers.
function made(rnd) {
  const line = [];
  while (line.filter(Boolean).length < 84) line.push(...Array.from({ length: 1 + rnd.below(9) }, () => rnd.of(LETTERS)), null);
  const solution = [];
  while (line.length) { const row = line.splice(0, 14); while (row.length < 14) row.push(null); solution.push(row); }
  const open = solution.flatMap((row, y) => row.flatMap((v, x) => (v ? [[x, y]] : [])));
  for (let i = open.length - 1; i > 0; i--) { const j = rnd.below(i + 1); [open[i], open[j]] = [open[j], open[i]]; }
  const answers = Array.from({ length: 10 }, (_, k) => ({ num: String(k), clue: '', cells: open.filter((_, i) => i % 10 === k) }));
  return { w: 14, h: solution.length, solution, kind: 'acrostic', blocks: solution.map((row) => row.map((c) => c === null)), words: acrosticWords(solution, answers) };
}

// Where each goes, and what of each word they type:
//   whole    all of it
//   stops    all of it, till it's full
//   missing  only what's missing
//   mixed    all of one, and only what's missing from another
//   fix      one word again, from a wrong letter in it to its end
//   fixes    the same, from the first of up to three
//   every    along the quotation, all of every word, the full ones too
// A word that's full is passed by, but for the last.
export const TYPISTS = {
  down: ['whole', 'stops', 'missing', 'mixed', 'fix', 'fixes'],
  across: ['every', 'whole', 'stops', 'missing', 'mixed', 'fix', 'fixes'],
  acrostic: ['whole', 'stops', 'missing'], // the row, then clues
};

// One board, and one of them going through a few of its words. hands: what they
// type with, for a board and its squares: choose(word), press(x, y, dir) and
// key(letter, paused), which changes the squares. partner: someone fills others
// meanwhile. pauses: they stop before each word. Returns how many squares end up
// wrong, how many are blank in the words they went through, and how many right
// letters were typed over with gaps still on the board.
export function solve(hands, { seed, fill, typist, dir, partner = false, pauses = false }) {
  const rnd = random(seed), p = made(rnd);
  const right = ([x, y]) => p.solution[y][x], other = (c) => { let l; do l = rnd.of(LETTERS); while (l === right(c)); return l; };
  const cells = p.solution.map((row) => row.map((v) => (v === null ? null : { v: rnd.next() < fill ? v : '' })));
  const v = ([x, y]) => cells[y][x].v, all = p.solution.flatMap((row, y) => row.flatMap((c, x) => (c ? [[x, y]] : [])));
  const put = ([x, y], l) => { cells[y][x] = { v: l }; };
  const gap = (c) => !v(c), open = (w) => w.cells.some(gap);
  const mine = hands(p, cells);
  let over = 0;
  const key = (l, paused) => {
    const were = all.some(gap) ? all.filter((c) => v(c) === right(c)) : [];
    mine.key(l, paused);
    over += were.filter((c) => v(c) !== right(c)).length;
    if (!partner || rnd.next() >= PARTNER) return;
    // Often in the very word.
    const blank = (rnd.next() < 0.5 ? word.cells : all).filter(gap);
    if (blank.length) { const c = rnd.of(blank); put(c, right(c)); }
  };

  const ways = p.words.filter((w) => w.dir === dir), clues = p.words.filter((w) => w.dir === 'down');
  let word = rnd.of(ways.filter(open)), from = 0;
  if (!word) return { wrong: 0, blank: 0, over: 0 };
  const went = [];
  if (typist.startsWith('fix')) {
    const there = word.cells.filter((c) => v(c));
    if (!there.length) { const c = rnd.of(word.cells); there.push(c); }
    const bad = Array.from({ length: Math.min(there.length, typist === 'fix' ? 1 : 1 + rnd.below(3)) }, () => rnd.of(there));
    for (const c of bad) put(c, other(c));
    from = word.cells.findIndex((c) => bad.includes(c));
    mine.press(...word.cells[from], dir);
  } else if (dir === 'down') {
    mine.choose(word.i);
  } else {
    // By a press: on its first square, or on its first gap and from there.
    if (!['whole', 'every'].includes(typist) || rnd.next() < 0.5) from = word.cells.findIndex(gap);
    mine.press(...word.cells[from], dir);
  }
  for (let n = 0; n < (typist.startsWith('fix') ? 1 : WORDS) && word; n++) {
    went.push([word, from]);
    let first = true;
    const only = typist === 'missing' || (typist === 'mixed' && rnd.next() < 0.5);
    for (const c of word.cells.slice(from)) {
      if (typist === 'stops' && !open(word)) break;
      if (only && !gap(c)) continue;
      key(right(c), pauses && n > 0 && first);
      first = false;
    }
    from = 0;
    const next = word.dir === 'across' ? ways.slice(ways.indexOf(word) + 1) : [...clues.slice(clues.indexOf(word) + 1), ...clues.slice(0, clues.indexOf(word))];
    // On from the row, it's to the clue after its last square's.
    word = typist === 'every' ? next[0] : (word.dir === 'acrostic' ? clues : next).find(open);
  }
  return {
    wrong: all.filter((c) => v(c) && v(c) !== right(c)).length,
    blank: went.flatMap(([w, k]) => w.cells.slice(k)).filter(gap).length,
    over,
  };
}
