// People typing on made-up acrostics, and where their letters end up: for
// nav.test.mjs, which says who may never put one wrong. A board has random
// letters, as often as English has them, and some of its squares are filled.
import { acrosticWords } from '../core/acrostic.mjs';

const LETTERS = Object.entries({ E: 12, T: 9, A: 8, O: 8, I: 7, N: 7, S: 6, H: 6, R: 6, D: 4, L: 4, U: 3, C: 3, M: 3, W: 2, F: 2, G: 2, Y: 2, P: 2, B: 1, V: 1, K: 1 })
  .flatMap(([letter, n]) => Array(n).fill(letter));
const KEY_MS = 200;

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

// How they type the words they go through:
//   whole     all of each, from its first letter
//   missing   only what's missing
//   fixes     one word, again from the first of up to three wrong letters in it

// One board, and one of them going through a few of its words. nav: the module,
// so another version of it can be tried. pal: how often a partner fills a square
// between two keys. Returns how many squares are left wrong, and how many blank
// in the words they went through.
export function solve(nav, { seed, fill, typist, dir, pal = 0 }) {
  const rnd = random(seed), p = made(rnd), b = nav.makeBoard(p);
  const right = ([x, y]) => p.solution[y][x], other = (c) => { let l; do l = rnd.of(LETTERS); while (l === right(c)); return l; };
  const cells = p.solution.map((row, y) => row.map((v, x) => (v === null ? null : { v: rnd.next() < fill ? v : '' })));
  const v = ([x, y]) => cells[y][x].v, all = p.solution.flatMap((row, y) => row.flatMap((c, x) => (c ? [[x, y]] : [])));
  const put = ([x, y, l]) => { cells[y][x] = { v: l }; };
  const ways = p.words.filter((w) => w.dir === dir);
  let word = rnd.of(ways), cur, trail = null, t = 0, last = -Infinity;
  const went = [];
  const key = (l) => {
    t += KEY_MS;
    const did = nav.typeAlong(b, cells, cur, l, trail, t - last > nav.PAUSE_MS);
    last = t;
    did.edits.forEach(put);
    cur = did.cur ?? cur;
    trail = did.trail;
    if (rnd.next() < pal) {
      // Often in the very word.
      const blank = (rnd.next() < 0.5 ? nav.wordOf(b, cur).cells : all).filter((c) => !v(c));
      if (blank.length) { const c = rnd.of(blank); put([...c, right(c)]); }
    }
  };

  if (typist === 'fixes') {
    for (const c of word.cells) if (!v(c) && rnd.next() < 0.5) put([...c, right(c)]);
    const there = word.cells.filter(v), bad = Array.from({ length: Math.min(there.length, 1 + rnd.below(3)) }, () => rnd.of(there));
    if (!bad.length) return { wrong: 0, blank: 0 };
    for (const c of bad) put([...c, other(c)]);
    const from = word.cells.findIndex((c) => bad.includes(c));
    cur = nav.place(b, ...word.cells[from], dir);
    trail = nav.setOut(b, cells, cur);
    word.cells.slice(from).forEach((c) => key(right(c)));
  } else {
    const order = b.after[dir].length && dir !== 'acrostic' ? b.after[dir].map((i) => b.words[i]) : [word];
    if (word.cells.every(v)) word = ways.find((w) => !w.cells.every(v)) ?? word;
    cur = nav.enterWord(b, cells, word.i);
    trail = nav.setOut(b, cells, cur, true);
    for (let n = 0; n < 4 && word; n++) {
      went.push(word);
      const says = typist === 'whole' ? word.cells : word.cells.filter((c) => !v(c));
      if (typist !== 'missing') for (const c of says) key(right(c));
      // Reads on: a letter that has just come from someone else is left out.
      else for (const c of says) if (!v(c) || v(c) !== right(c)) key(right(c));
      // On without a stop as often as not, to the next with something missing,
      // or, reading the quotation out, simply the next.
      if (rnd.next() < 0.5) t += 5000;
      const k = order.indexOf(word), rest = [...order.slice(k + 1), ...(dir === 'across' ? [] : order.slice(0, k))];
      word = dir === 'acrostic' ? null : dir === 'across' && typist !== 'missing' ? rest[0] : rest.find((w) => !w.cells.every(v));
    }
  }
  return {
    wrong: all.filter((c) => v(c) && v(c) !== right(c)).length,
    blank: went.flatMap((w) => w.cells).filter((c) => !v(c)).length,
  };
}
