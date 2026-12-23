// The clues: the lists beside the board and in the phone's sheet, and the bar
// over the board with the current one. An acrostic's quotation as text is here
// too (passage.mjs), as it goes with either: under its clues, where there's room
// for the whole of both, or in the bar while the player goes along it. The
// results have it as it was written, and then it's only there.

import { blanks, drawCopies, inkCopies, pressedBlank, showCopies } from './copies.mjs';
import { readingOf } from './kinds.mjs';
import { createPassage } from './passage.mjs';

/**
 * @import { Dir, PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Copy } from './copies.mjs'
 * @import { Find, Now } from './page.mjs'
 */

// Beside the board an acrostic's clues are as large as lets all of them show, in
// rem: the largest of these. The last is for the quotation to fit with them.
const SIZES = [1.7, 1.62, 1.54, 1.47, 1.4, 1.33, 1.27, 1.21, 1.15, 1.1, 1.05, 1, 0.96, 0.92, 0.88];
const SIZE = 0.92;        // and what they are when they scroll
const LINES = 3;          // of the quotation in the bar, and more where there's room over it
const CLEAR = 14;         // px, under the acrostic's row then: badges hang from it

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
  const own = li.parentElement;
  if (!(own instanceof HTMLElement) || !own.offsetParent) return;
  // One in columns is scrolled by what it's in.
  const list = /** @type {HTMLElement} */ (own.closest('.columns')) ?? own;
  if (list.scrollHeight <= list.clientHeight) return;
  const look = getComputedStyle(list), [over, under] = ['top', 'end'].map((end) => parseFloat(look.getPropertyValue(`--fade-${end}`)));
  const top = li.offsetTop;
  if (top < list.scrollTop + over || top + li.offsetHeight > list.scrollTop + list.clientHeight - under) {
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
 * @param {(at: Square, dir: Dir) => void} how.onSquare  or one of its squares, or of the quotation's, to go along that way
 * @param {(delta: number) => void} how.onNext  one of the bar's arrows has: 1 for next, -1 for previous
 * @param {MediaQueryList} how.beside  whether the lists are beside the board
 * @param {MediaQueryList} how.calm  no motion
 */
export function createClues({ $, puzzle: P, now, onPick, onTurn, onSquare, onNext, beside, calm }) {
  const bar = $('cluebar'), entry = $('entry'), reading = readingOf(P);
  const passage = reading.quoted ? createPassage(P, (at) => onSquare(at, 'across')) : null;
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

  /** @type {Copy[][]} */
  const copies = [[], []]; // the squares under each clue, beside the board and in the sheet

  const clued = P.words.filter((w) => reading.clued.includes(w.dir));
  for (const w of clued) {
    els.set(w.i, [w.dir, `sheet-${w.dir}`].map((id, k) => {
      const li = document.createElement('li');
      li.dataset.i = String(w.i);
      const b = document.createElement('b');
      b.textContent = w.num;
      const span = document.createElement('span');
      span.textContent = textOf(w.clue);
      if (reading.spread.includes(w.dir)) {
        const row = blanks(w);
        span.append(row.el);
        copies[k].push(...row.copies);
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
    const k = pressedBlank(e);
    if (k !== null && shown) onSquare(shown.cells[k], shown.dir);
    else if (!passage?.pressed(e)) onTurn();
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
  new ResizeObserver(fit).observe(bar);
  document.fonts?.ready.then(fit);

  // Built only when the clue changes, so its entrance plays once per clue.
  // Next and Previous, and moving along the same direction, slide the new
  // clue in from that side; switching direction drops it in from below.
  /** @type {Word | null} */
  let shown = null;
  /** @type {Copy[]} */
  let barCopies = [];      // its squares there
  // It's the player's own word or, where that has no clue, the clue of their
  // square, whose name is quieter then, as it is in the list. Going along the
  // quotation it's the quotation, unless that's to be read somewhere else.
  /** @param {Word} w @param {number} toward @param {boolean} typing */
  function drawBar(w, toward, typing) {
    const reads = !!passage && !whole && !told() && w.dir === 'across';
    const has = !passage || reads || w.dir === 'down' ? w : now.wordOf(now.cur.x, now.cur.y, 'down') ?? w;
    if (passage) {
      bar.classList.toggle('cross', has !== w);
      passage.draw(now);
    }
    if (reads) {
      const there = bar.firstElementChild === passage.el;
      if (!there) {
        bar.dataset.fit = '0';
        bar.replaceChildren(passage.el);
        passage.moved();
        if (lines === null) grow();
      }
      passage.show(now, there);
    }
    if (shown === has) return;
    const step = toward || (shown?.dir === has.dir ? Math.sign(has.i - shown.i) : 0);
    shown = has;
    bar.dataset.w = String(has.i);
    barCopies = [];
    if (reads) return;
    const clue = document.createElement('span');
    clue.className = 'clue';
    // Along the quotation every letter typed is another clue's: they'd be coming
    // in all the time.
    if (typing && has !== w) clue.dataset.from = 'here';
    else if (step) clue.dataset.from = step > 0 ? 'next' : 'prev';
    const num = document.createElement('span');
    num.className = 'num';
    num.textContent = reading.chip(has);
    clue.append(num, textOf(has.clue));
    if (reading.spread.includes(has.dir)) {
      // The words by themselves: a long clue scrolls, and its squares stay.
      const words = document.createElement('span'), row = blanks(has);
      words.className = 'words';
      words.textContent = textOf(has.clue);
      clue.replaceChildren(num, ...(has.clue ? [words] : []), row.el);
      barCopies = row.copies;
    }
    bar.replaceChildren(clue);
    fit();
  }

  // ---------- the quotation's place ----------

  const told = () => !$('results').hidden; // the results have it
  let whole = false;       // it's under the clues, all of it
  let listed = false;      // the clues are beside the board
  /** @type {number | null} */
  let lines = null;        // of it in the bar, once that's known for this window

  // In the bar it has the room there is over it, up to the acrostic's row, in
  // whole lines. The bar grows upward into that and nothing else moves (style.css).
  function grow() {
    if (!passage) return;
    const box = /** @type {HTMLElement} */ (bar.parentElement);
    box.style.setProperty('--lines', String(LINES));
    box.style.setProperty('--more', '0px');
    const { line, count } = passage.lines, r = box.getBoundingClientRect();
    if (!line) return;
    const room = r.top - $('acrostic').getBoundingClientRect().bottom - CLEAR;
    lines = Math.max(LINES, Math.min(count, LINES + Math.floor(room / line)));
    box.style.setProperty('--lines', String(lines));
    box.style.setProperty('--more', `${(lines - LINES) * line}px`);
  }

  // Beside the board the clues are as large as they can be with the quotation
  // whole under them, or, if there isn't the room even for the smallest, without
  // it, and it goes to the bar. This lays the page out again for each size it
  // tries, so it's only for a new window or font, or the results coming or going,
  // not for what's typed.
  function settle() {
    if (!passage) return;
    const panel = $('clues'), view = /** @type {HTMLElement} */ (lists[0].parentElement);
    listed = beside.matches && view.clientHeight > 0;
    lines = null;
    const was = whole;
    /** @param {number} size */
    const fits = (size) => {
      panel.style.setProperty('--list', String(size));
      return view.scrollHeight <= view.clientHeight;
    };
    /** @param {number[]} sizes  a larger one never fits where a smaller doesn't */
    const largest = (sizes) => {
      let lo = 0, hi = sizes.length;
      while (lo < hi) { const mid = (lo + hi) >> 1; if (fits(sizes[mid])) hi = mid; else lo = mid + 1; }
      return lo < sizes.length && fits(sizes[lo]);
    };
    panel.toggleAttribute('data-whole', listed);
    whole = listed && !told();
    if (was && !whole) passage.el.remove();
    if (listed) {
      if (whole) panel.append(passage.el);
      if (!whole || !largest(SIZES)) {
        whole = false;
        passage.el.remove();
        if (!largest(SIZES.filter((s) => s >= SIZE))) {
          panel.style.setProperty('--list', String(SIZE));
          panel.removeAttribute('data-whole');
        }
      }
    }
    const { word: w, cur } = now;
    if (!w || !now.cells[cur.y]?.[cur.x]) return;
    if (whole !== was || bar.firstElementChild === passage.el) shown = null;
    if (shown === null) bar.replaceChildren();
    drawBar(w, 0, true);
    drawCopies(barCopies, now);
    if (listed) bringCurrent();
  }
  if (passage) {
    const view = document.createElement('div');
    view.className = 'columns';
    view.style.setProperty('--longest', String(Math.max(...clued.map((w) => w.cells.length))));
    lists[0].before(view);
    view.append(lists[0]);
    const seen = new ResizeObserver(settle);
    for (const el of [$('clues'), /** @type {HTMLElement} */ (bar.closest('.main'))]) seen.observe(el);
    document.fonts?.ready.then(settle);
    new MutationObserver(settle).observe($('results'), { attributeFilter: ['hidden'] });
  }

  /** @type {Now['cur'] | null} */
  let seen = null;         // where the player was when this was last drawn
  let stays = false;       // and whether they typed their way there

  const current = () => (now.word ? els.get(now.word.i) : undefined);
  // Beside the board.
  function bringCurrent() {
    const li = current()?.[0];
    if (li) bring(li);
  }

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
      for (const list of copies) drawCopies(list, now);
      if (w) {
        drawBar(w, toward, typing);
        drawCopies(barCopies, now);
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

    // Letters that have just come from others, or, own, from this player, who
    // typed them along the way dir: they show it in the quotation only when
    // they weren't typing it there.
    /** @param {{ x: number, y: number, by: string | null }[]} came @param {Dir} [own] */
    ink(came, own) {
      if (!passage || !came.length || calm.matches || !now.lit) return;
      if (own !== 'across' && passage.el.isConnected) inkCopies(passage.copies, came);
      if (own) return;
      inkCopies(barCopies, came, true);
      if (listed) inkCopies(copies[0], came, true);
      if (!$('clue-sheet').hidden) inkCopies(copies[1], came, true);
    },

    // An answer the player has gone on from, in the quotation, as on the board
    // (board.mjs, wash).
    /** @param {{ x: number, y: number, by: string | null }[]} squares */
    show(squares) {
      if (squares.length && passage?.el.isConnected) showCopies(passage.copies, squares);
    },

    // Brings the current clue into view beside the board.
    bringCurrent,
    // And in the sheet, as it opens.
    centerInSheet() { current()?.[1]?.scrollIntoView({ block: 'center' }); },
  };
}
