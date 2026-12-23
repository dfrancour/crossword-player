// The clues: the lists beside the board and in the phone's sheet, and the bar
// over the board with the current one.

import { blanks, drawCopies, pressedBlank } from './copies.mjs';
import { readingOf } from './kinds.mjs';
import { createPassage } from './passage.mjs';

/**
 * @import { PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Copy } from './copies.mjs'
 * @import { Find, Now } from './page.mjs'
 */

const FADE_TOP = 10, FADE_BOTTOM = 44; // the lists fade out at their ends (style.css), so a clue under a fade isn't in view

// Parsed once per clue: the entry's label asks for the current clue on every render.
/** @type {Map<string, string>} */
const texts = new Map();
/** @param {string} html */
function textOf(html) {
  let text = texts.get(html);
  if (text === undefined) {
    text = new DOMParser().parseFromString(html, 'text/html').body.textContent || '';
    texts.set(html, text);
  }
  return text;
}

// Brings a clue into view in its own list.
/** @param {HTMLElement} li */
export function bring(li) {
  const list = li.parentElement;
  if (!(list instanceof HTMLElement) || !list.offsetParent) return;
  const top = li.offsetTop;
  if (top < list.scrollTop + FADE_TOP || top + li.offsetHeight > list.scrollTop + list.clientHeight - FADE_BOTTOM) {
    list.scrollTop = top - list.clientHeight / 3;
  }
}

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {PublicPuzzle} how.puzzle
 * @param {Now} how.now
 * @param {(word: number, inSheet: boolean, at: Square | null) => void} how.onPick  at: one of its squares by the clue, if that's what was pressed
 * @param {() => void} how.onTurn             the bar has been pressed, for the other direction
 * @param {(at: Square) => void} how.onSquare  or one of the squares in it
 * @param {(delta: number) => void} how.onNext  one of the bar's arrows has: 1 for next, -1 for previous
 */
export function createClues({ $, puzzle: P, now, onPick, onTurn, onSquare, onNext }) {
  const bar = $('cluebar'), entry = $('entry'), reading = readingOf(P);
  const passage = P.kind === 'acrostic' ? createPassage(P) : null;
  bar.title = reading.turns;
  // The lists beside the board, then the sheet's.
  const lists = ['', 'sheet-'].flatMap((where) => reading.clued.map((dir) => $(where + dir)));
  for (const where of ['', 'sheet-']) for (const dir of /** @type {const} */ (['across', 'down'])) {
    const section = /** @type {HTMLElement} */ ($(where + dir).closest('section'));
    section.hidden = !reading.clued.includes(dir);
    /** @type {HTMLElement} */ (section.querySelector('h2')).textContent = reading.lists[dir];
  }
  /** @type {Map<number, HTMLElement[]>} */
  const els = new Map();   // word -> its clue in the main list and in the sheet
  /** @type {Map<number, number>} */
  const looks = new Map(); // word -> how its clue last looked

  /** @type {Copy[]} */
  const copies = [];       // the squares under each clue in the lists

  const clued = P.words.filter((w) => reading.clued.includes(w.dir));
  // For a list wide enough to go in two columns (style.css), down one and then the other.
  if (lists.length === 2) for (const list of lists) list.style.setProperty('--rows', String(Math.ceil(clued.length / 2)));
  for (const w of clued) {
    els.set(w.i, [w.dir, `sheet-${w.dir}`].map((id) => {
      const li = document.createElement('li');
      li.dataset.i = String(w.i);
      const b = document.createElement('b');
      b.textContent = w.num;
      const span = document.createElement('span');
      span.textContent = textOf(w.clue);
      if (reading.spread.includes(w.dir)) {
        const row = blanks(w);
        span.append(row.el);
        copies.push(...row.copies);
      }
      li.append(b, span);
      $(id).append(li);
      return li;
    }));
  }

  // The clue numbers' widths, in their own ems, which size the pill round the
  // crossing clue's (style.css). The page's font has narrow ones, so a 1 takes
  // less than a 0. Measured once its font is in, without laying anything out.
  function sizeNums() {
    const font = `600 100px ${getComputedStyle(document.documentElement).getPropertyValue('--font-ui')}`;
    if (document.fonts && !document.fonts.check(font, '0123456789')) {
      document.fonts.load(font, '0123456789').then(sizeNums, () => {});
      return;
    }
    const ctx = document.createElement('canvas').getContext('2d');
    if (!ctx) return;
    ctx.font = font;
    for (const [i, lis] of els) {
      const nw = (ctx.measureText(String(P.words[i].num)).width / 100).toFixed(3);
      for (const li of lis) li.style.setProperty('--nw', nw);
    }
  }
  sizeNums();

  for (const list of lists) {
    list.addEventListener('click', (e) => {
      const li = /** @type {Element} */ (e.target).closest('li');
      if (!li) return;
      const word = Number(li.dataset.i), k = pressedBlank(e);
      onPick(word, list.id.startsWith('sheet'), k === null ? null : P.words[word].cells[k]);
    });
  }
  bar.addEventListener('click', (e) => {
    const k = pressedBlank(e), at = passage?.pressed(e) ?? (k !== null && shown ? shown.cells[k] : null);
    if (at) onSquare(at);
    else onTurn();
  });
  $('prev-clue').addEventListener('click', () => onNext(-1));
  $('next-clue').addEventListener('click', () => onNext(1));

  // Steps the clue bar's type down until the clue fits in its two lines; 3
  // scrolls what still doesn't. It measures the clue's layout height, which
  // its entrance animation doesn't change, and rounding can overflow by a
  // pixel or two, so only a hidden line counts; or, over an answer's squares,
  // which come last, any of it.
  function fit() {
    const clue = /** @type {HTMLElement | null} */ (bar.firstElementChild);
    bar.dataset.fit = '0';
    if (!clue || clue === passage?.el) return;
    for (let f = 1; f <= 3 && clue.offsetHeight > bar.clientHeight + (barCopies.length ? 0 : 4); f++) bar.dataset.fit = String(f);
  }
  // A narrower bar wraps the clue onto more lines, and it was fitted in the
  // device's font if the page's own came late.
  new ResizeObserver(() => {
    fit();
    if (shown && bar.firstElementChild === passage?.el) passage.show(shown, false);
  }).observe(bar);
  document.fonts?.ready.then(fit);

  // Built only when the clue changes, so its entrance plays once per clue.
  // Next and Previous, and moving along the same direction, slide the new
  // clue in from that side; switching direction drops it in from below.
  /** @type {Word | null} */
  let shown = null;
  /** @type {Copy[]} */
  let barCopies = [];      // its squares there
  /** @param {Word} w @param {number} toward */
  function drawBar(w, toward) {
    if (shown === w) return;
    if (passage && w.dir === 'across') {
      const there = bar.firstElementChild === passage.el;
      shown = w;
      bar.dataset.w = String(w.i);
      barCopies = [];
      if (!there) bar.replaceChildren(passage.el);
      fit();
      return passage.show(w, there);
    }
    const step = toward || (shown?.dir === w.dir ? Math.sign(w.i - shown.i) : 0);
    shown = w;
    bar.dataset.w = String(w.i);
    const clue = document.createElement('span');
    clue.className = 'clue';
    if (step) clue.dataset.from = step > 0 ? 'next' : 'prev';
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = reading.chip(w);
    clue.append(num, textOf(w.clue));
    barCopies = [];
    if (reading.spread.includes(w.dir)) {
      // The words by themselves: a long clue scrolls, and its squares stay.
      const words = document.createElement('span'), row = blanks(w);
      words.className = 'words';
      words.textContent = textOf(w.clue);
      clue.replaceChildren(num, ...(w.clue ? [words] : []), row.el);
      barCopies = row.copies;
    }
    bar.replaceChildren(clue);
    fit();
  }

  /** @type {Now['cur'] | null} */
  let seen = null;         // where the player was when this was last drawn
  let stays = false;       // and whether they typed their way there

  const current = () => (now.word ? els.get(now.word.i) : undefined);

  return {
    els,
    lists,

    // Returns the clues to bring into view. toward: which way the move went
    // through the clues, if it was by the next or the previous one. readable:
    // they're there to be read, and not on their way in or hidden. typing: that's
    // what this is drawn for.
    /** @param {{ toward: number, readable: boolean, typing: boolean }} how @returns {HTMLElement[]} */
    draw({ toward, readable, typing }) {
      const { cur, cells, word: w } = now;
      const cross = now.wordOf(cur.x, cur.y, reading.turn[cur.dir]);
      for (const word of clued) {
        const look = (word === w ? 1 : 0) | (word === cross ? 2 : 0) | (word.cells.every(([x, y]) => cells[y][x]?.v) ? 4 : 0);
        const was = looks.get(word.i) ?? 0;
        if (was === look) continue;
        looks.set(word.i, look);
        // The crossing clue moves with every letter typed: it jumps, and only a
        // change of the current clue is animated (style.css).
        const hop = !((was ^ look) & 1);
        for (const li of els.get(word.i) ?? []) {
          li.classList.toggle('hop', hop);
          li.classList.toggle('active', !!(look & 1));
          li.classList.toggle('cross', !!(look & 2));
          li.classList.toggle('done', !!(look & 4));
        }
      }
      drawCopies(copies, now);
      if (w) {
        drawBar(w, toward);
        if (passage && w.dir === 'across') passage.draw(now);
        else drawCopies(barCopies, now);
        // What a screen reader says for the entry input: no clue while they're hidden.
        const at = w.cells.findIndex(([x, y]) => x === cur.x && y === cur.y) + 1;
        const here = cells[cur.y][cur.x]?.v || 'empty';
        const says = [reading.spoken(w), textOf(w.clue)].filter(Boolean).join(': ');
        const label = readable ? `${says}. Square ${at} of ${w.cells.length}, ${here}.` : 'Answer';
        if (entry.getAttribute('aria-label') !== label) entry.setAttribute('aria-label', label);
      }
      // Each letter of an acrostic's quotation is another clue's: typed along,
      // the list would jump with every one, or with the room's answer to it.
      if (cur !== seen) { seen = cur; stays = typing && !reading.straight; }
      const follow = stays ? [w] : [w, cross];
      return follow.flatMap((x) => (x ? els.get(x.i)?.slice(0, 1) ?? [] : []));
    },

    // Brings the current clue into view beside the board.
    bringCurrent() {
      const li = current()?.[0];
      if (li) bring(li);
    },
    // And in the sheet, as it opens.
    centerInSheet() { current()?.[1]?.scrollIntoView({ block: 'center' }); },
  };
}
