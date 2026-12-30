// The clues: the lists beside the board and in the phone's sheet, and the bar
// over the board with the current one.

import { blanks, drawCopies, inkCopies, pressedBlank } from './copies.mjs';
import { readingOf } from './kinds.mjs';
import { markOf } from './marks.mjs';
import { readPunctuation } from './punctuation.mjs';
import { createTile } from './tile.mjs';

/**
 * @import { PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Copy } from './copies.mjs'
 * @import { Find, Now } from './page.mjs'
 */

// Beside the board an acrostic's clues are as large as lets all of them show, in
// rem: the largest of these, or the last, and then they scroll.
const SIZES = [1.7, 1.62, 1.54, 1.47, 1.4, 1.33, 1.27, 1.21, 1.15, 1.1, 1.05, 1, 0.96, 0.92, 0.88];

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
 * @param {(delta: number) => void} how.onNext  one of the bar's arrows has: 1 for next, -1 for previous
 * @param {MediaQueryList} how.calm  no motion
 */
export function createClues({ $, puzzle: P, now, onPick, onTurn, onNext, calm }) {
  const bar = $('cluebar'), entry = $('entry'), reading = readingOf(P), punctuation = readPunctuation(P);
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
  // crossing clue's (player.css). The page's font has narrow ones, so a 1 takes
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

  let pressing = false;    // a clue in the list, right now
  for (const list of lists) {
    list.addEventListener('click', (e) => {
      const li = /** @type {Element} */ (e.target).closest('li');
      if (!li) return;
      const word = Number(li.dataset.i), k = pressedBlank(e);
      pressing = true;
      onPick(word, list.id.startsWith('sheet'), k === null ? null : P.words[word].cells[k]);
      pressing = false;
    });
  }
  // It turns, as Space does. An acrostic's has squares too, each pressed as it is in the list.
  bar.addEventListener('click', (e) => {
    const k = pressedBlank(e);
    if (k !== null && shown) onPick(shown.i, false, shown.cells[k]);
    else onTurn();
  });
  const arrows = /** @type {const} */ ([['prev-clue', 'Previous', -1], ['next-clue', 'Next', 1]]);
  for (const [id, , delta] of arrows) $(id).addEventListener('click', () => onNext(delta));
  // They go where Tab does: to a clue, or to a word that has none.
  /** @param {Word} w */
  function nameArrows(w) {
    const to = reading.onward[w.dir].some((dir) => reading.clued.includes(dir)) ? 'clue' : 'word';
    for (const [id, which] of arrows) {
      const says = `${which} ${to}`;
      if ($(id).getAttribute('aria-label') !== says) $(id).setAttribute('aria-label', says);
    }
  }

  // Steps the clue bar's type down until the clue fits in its two lines; 3
  // scrolls what still doesn't. It measures the clue's layout height, which
  // its entrance animation doesn't change, and rounding can overflow by a
  // pixel or two, so only a hidden line counts. Over an answer's squares it has
  // what they leave it.
  function fit() {
    const clue = /** @type {HTMLElement | null} */ (bar.firstElementChild);
    bar.dataset.fit = '0';
    if (!clue) return;
    const words = /** @type {HTMLElement | null} */ (clue.querySelector('.words')), squares = /** @type {HTMLElement | null} */ (clue.querySelector('.blanks'));
    const over = () => (words ? words.offsetHeight > clue.offsetHeight - (squares?.offsetHeight ?? 0) : clue.offsetHeight > bar.clientHeight + 4);
    for (let f = 1; f <= 3 && over(); f++) bar.dataset.fit = String(f);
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
  /** @type {ReturnType<typeof createTile> | null} */
  let barTile = null;      // and the tile on them, while they're typed along
  // It's the player's own word or, where that has no clue, the clue of their
  // square, whose name is quieter then, as it is in the list.
  /** @param {Word} w @param {number} toward @param {boolean} typing */
  function drawBar(w, toward, typing) {
    const has = reading.clued.includes(w.dir) ? w : now.wordOf(now.cur.x, now.cur.y, reading.turn[w.dir]) ?? w;
    bar.classList.toggle('cross', has !== w);
    if (shown === has) return;
    const step = toward || (shown?.dir === has.dir ? Math.sign(has.i - shown.i) : 0);
    shown = has;
    bar.dataset.w = String(has.i);
    barCopies = [];
    barTile = null;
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
      barTile = createTile(row.el);
    }
    bar.replaceChildren(clue);
    fit();
  }

  // Beside the board an acrostic's clues are in columns (acrostic.css), as large as
  // they can be with all of them in view. This lays the page out again for each
  // size it tries, so it's only for a new window or font, or the chat or the
  // results coming or going, not for what's typed or pressed.
  function settle() {
    const panel = $('clues'), view = /** @type {HTMLElement} */ (lists[0].parentElement);
    if (!view.clientHeight) return;
    panel.toggleAttribute('data-whole', true);
    /** @param {number} size */
    const at = (size) => { panel.style.setProperty('--list', String(size)); };
    // Answers whose squares are on more than one line: no more of them for the
    // sake of larger type.
    const broken = () => rows.filter((el) => /** @type {HTMLElement} */ (el.lastChild).offsetTop > /** @type {HTMLElement} */ (el.firstChild).offsetTop).length;
    let lo = 0, hi = SIZES.length - 1;
    at(SIZES[hi]);
    // Two columns show more at once, but not where most answers would break in
    // them: those are in one, which is easier to read and to press.
    panel.toggleAttribute('data-single', false);
    let least = broken();
    if (least * 2 > rows.length) {
      panel.toggleAttribute('data-single', true);
      least = broken();
    }
    const fits = () => view.scrollHeight <= view.clientHeight && broken() <= least;
    // A larger one never fits where a smaller doesn't.
    while (lo < hi) { const mid = (lo + hi) >> 1; at(SIZES[mid]); if (fits()) hi = mid; else lo = mid + 1; }
    at(SIZES[lo]);
    panel.toggleAttribute('data-whole', fits());
    bringCurrent();
  }
  const rows = /** @type {HTMLElement[]} */ ([...lists[0].querySelectorAll('.blanks')]);
  if (rows.length) {
    const view = document.createElement('div');
    view.className = 'columns';
    view.style.setProperty('--longest', String(Math.max(...clued.map((w) => w.cells.length))));
    lists[0].before(view);
    view.append(lists[0]);
    new ResizeObserver(settle).observe($('clues'));
    document.fonts?.ready.then(settle);
  }

  /** @type {Now['cur'] | null} */
  let seen = null;         // where the player was when this was last drawn
  let stays = false;       // and whether they typed their way there, or went to the next word
  let held = false;        // or pressed a clue in the list, which stays under the pointer
  /** @type {(Word | null | undefined)[]} */
  let toFollow = [];       // the words whose clues are to be in view
  /** @type {Now['cur'] | null} */
  let followed = null;     // where the player was when those last were

  const current = () => (now.word ? els.get(now.word.i) : undefined);
  // Beside the board.
  function bringCurrent() {
    const li = current()?.[0];
    if (li) bring(li);
  }

  return {
    els,
    lists,

    // Where a word's clue is shown, for a ping to light.
    /** @param {Word} w @returns {HTMLElement[]} */
    elsOf(w) { return [...els.get(w.i) ?? [], ...(shown === w && bar.parentElement ? [bar.parentElement] : [])]; },
    // toward: which way the move went through the clues or the quotation, if it
    // was to the next or the previous.
    // readable: they're there to be read, and not on their way in or hidden.
    // typing: that's what this is drawn for.
    /** @param {{ toward: number, readable: boolean, typing: boolean }} how */
    draw({ toward, readable, typing }) {
      const { cur, cells, word: w } = now;
      const cross = now.wordOf(cur.x, cur.y, reading.turn[cur.dir]);
      for (const word of clued) {
        const look = (word === w ? 1 : 0) | (word === cross ? 2 : 0) | (word.cells.every(([x, y]) => cells[y][x]?.v) ? 4 : 0);
        const was = looks.get(word.i) ?? 0;
        if (was === look) continue;
        looks.set(word.i, look);
        // The crossing clue moves with every letter typed: it jumps, and only a
        // change of the current clue is animated (player.css).
        const hop = !((was ^ look) & 1);
        for (const li of els.get(word.i) ?? []) {
          li.classList.toggle('hop', hop);
          li.classList.toggle('active', !!(look & 1));
          li.classList.toggle('cross', !!(look & 2));
          li.classList.toggle('done', !!(look & 4));
        }
      }
      for (const list of copies) drawCopies(list, now, 'down');
      if (w) {
        drawBar(w, toward, typing);
        nameArrows(w);
        drawCopies(barCopies, now, 'down', () => shown === w);
        // What a screen reader says for the entry input: no clue while they're hidden.
        const at = w.cells.findIndex(([x, y]) => x === cur.x && y === cur.y) + 1;
        if (shown === w) barTile?.to(at - 1, 0);
        const own = cells[cur.y][cur.x], here = [own?.v || 'empty', markOf(own)].filter(Boolean).join(', ');
        const beside = w.dir === reading.onBoard ? punctuation.beside(w.cells) : '';
        const says = [[reading.spoken(w), textOf(w.clue)].filter(Boolean).join(': '), beside].filter(Boolean).join(', ');
        const label = readable ? `${says}. Square ${at} of ${w.cells.length}, ${here}.` : 'Answer';
        if (entry.getAttribute('aria-label') !== label) entry.setAttribute('aria-label', label);
      }
      // Each letter of an acrostic's quotation is another clue's: typed along, or
      // gone through word by word, the list would jump with every one, or with the
      // room's answer to it.
      if (cur !== seen) { seen = cur; stays = (typing || !!toward) && !reading.straight; held = pressing && !reading.straight; }
      toFollow = held ? [] : stays ? [w] : [w, cross];
    },

    // Brings the player's clues into view beside the board, once for each move of
    // theirs: a list they've scrolled stays where it is, whatever anyone else does.
    follow() {
      if (now.cur === followed || !lists[0].offsetParent) return;
      followed = now.cur;
      for (const w of toFollow) {
        const li = w && els.get(w.i)?.[0];
        if (li) bring(li);
      }
    },

    // Letters that have just come from others.
    /** @param {{ x: number, y: number, by: string | null }[]} came */
    ink(came) {
      if (!rows.length || !came.length || calm.matches || !now.lit) return;
      inkCopies(barCopies, came);
      if ($('clues').clientHeight) inkCopies(copies[0], came);
      if (!$('clue-sheet').hidden) inkCopies(copies[1], came);
    },

    // Brings the current clue into view beside the board.
    bringCurrent,
    // And in the sheet, as it opens.
    centerInSheet() { current()?.[1]?.scrollIntoView({ block: 'center' }); },
  };
}
