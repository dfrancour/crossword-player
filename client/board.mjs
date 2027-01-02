// The board: its squares, the player's own tile over them, the box several
// letters are typed into, and what lights up as words fill. What draws its big
// moments (fx.mjs) gets its picture of the squares from here (faces).

import { paint } from './common.mjs';
import { fitBoard } from './fit.mjs';
import { clearGlows, glow } from './glow.mjs';
import { readingOf } from './kinds.mjs';
import { setHidden, setText } from './page.mjs';
import { readPunctuation } from './punctuation.mjs';
import { shove } from './shove.mjs';
import { createTile } from './tile.mjs';

/**
 * @import { Dir, PublicPuzzle, Square, Word } from '../core/format.mjs'
 * @import { Row } from './acrostic-row.mjs'
 * @import { Cur, Face } from './fx-paint.mjs'
 * @import { Cells, Find, Now } from './page.mjs'
 * @import { How } from './shove.mjs'
 * @typedef {'open' | 'block' | 'void'} Kind
 *
 * A square on the page, and what it last showed, so only those that change are
 * touched.
 * @typedef {{ el: HTMLElement, v: HTMLElement, look: number, text?: string, own?: string }} Drawn
 *
 * The colors things are drawn in (fx.mjs, readLook).
 * @typedef {{ look: Record<string, string>, color: (c: string) => string, colors: Map<string, { c: string, t: string }>, mix: (a: string, share: string, b: string, space?: string) => string }} Look
 */

// A square's classes, by their bit in its look.
const LOOKS = ['sel', 'word', 'linked', 'wrong', 'right', 'revealed'];

const STEP_MS = 45;      // a wash or a glow, from one square of a word to the next
const SHOWN_MS = 1500;   // an answer the player has gone on from
const GRAY_PEAK = 0.36;  // nobody's color is stronger than a player's
const INKED_MS = 800;    // someone else's letter landing (board.css)
const NEAR = 3.6;        // squares, how far a near miss gets

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {PublicPuzzle} how.puzzle
 * @param {Record<Dir, number[][]>} how.wordAt  each square's word that way, or -1 (nav.mjs)
 * @param {Row | null} how.row  the acrostic's, which is part of the board
 * @param {Now} how.now
 * @param {MediaQueryList} how.calm  no motion
 * @param {AbortSignal} how.signal
 */
export function createBoard({ $, body, puzzle: P, wordAt, row, now, calm, signal }) {
  const board = $('board'), reading = readingOf(P), punctuation = readPunctuation(P);
  board.setAttribute('aria-label', reading.board);
  /** @type {(tag: string, className: string) => HTMLElement} */
  const make = (tag, className) => Object.assign(document.createElement(tag), { className });

  // The puzzle's shape, for the board and for the layout around it.
  document.documentElement.style.setProperty('--w', String(P.w));
  document.documentElement.style.setProperty('--h', String(P.h));
  const fit = row ? () => row.fit(() => fitBoard(board, P)) : () => { fitBoard(board, P); };
  fit();
  new ResizeObserver(fit).observe($('board-scroll'));
  // The keyboard comes and goes with the phase, and takes the board's height.
  // Before the page is laid out, as an acrostic's row gives the board some of it
  // back: left to the observer over this, the browser would call that an error.
  new MutationObserver(fit).observe(body, { attributeFilter: ['data-results', 'data-phase'] });
  matchMedia('(pointer: coarse)').addEventListener('change', fit, { signal });

  const styleAt = (/** @type {number} */ x, /** @type {number} */ y) => P.styles[`${x},${y}`];
  /** @type {Kind[][]} */
  const kinds = P.blocks.map((row, y) => row.map((b, x) => (styleAt(x, y)?.void ? 'void' : b ? 'block' : 'open')));
  /** @type {string[][]} */
  const numAt = P.blocks.map((row) => row.map(() => ''));
  for (const w of P.words) for (const [x, y] of reading.marked(w)) numAt[y][x] = w.num;

  /** @type {Drawn[][]} */
  const squares = P.blocks.map((blocks, y) => {
    // For screen readers: the squares lie in the board's own grid (board.css).
    const row = make('div', 'board-row');
    row.setAttribute('role', 'row');
    board.append(row);
    return blocks.map((block, x) => {
      const el = make('div', 'cell');
      el.setAttribute('role', 'gridcell');
      const st = styleAt(x, y) ?? {};
      if (block) el.classList.add('block');
      if (st.void) el.classList.add('void');
      if (st.circle) el.classList.add('circle');
      if (st.wallRight) el.classList.add('wall-r');
      if (st.wallBottom) el.classList.add('wall-b');
      if (st.bg) { el.classList.add('shaded'); el.style.setProperty('--cbg', st.bg); }
      const n = make('span', 'n'), v = make('span', 'v');
      n.textContent = numAt[y][x];
      el.append(n, v);
      const read = block && punctuation.at(x, y);
      if (read) {
        el.setAttribute('aria-label', punctuation.says(read));
        const drawn = punctuation.drawn(read);
        if (drawn.fit < 1) el.style.setProperty('--many', String(drawn.fit));
        for (const side of /** @type {const} */ (['after', 'middle', 'before'])) {
          if (drawn[side]) el.append(Object.assign(make('span', `p ${side}`), { textContent: drawn[side] }));
        }
      }
      el.dataset.x = String(x);
      el.dataset.y = String(y);
      row.append(el);
      return { el, v, look: 0 };
    });
  });
  // What flashes over the squares (glow.mjs), under the tile and their letters.
  board.append(make('div', 'glows'));
  const tile = createTile(board);
  // And one letter taking another's place (shove.mjs), over them.
  board.append(make('div', 'shoves'));
  // In an acrostic, whether what's typed goes along a clue or the acrostic: then
  // the board's marks are pale, and only the place typed in is lit in full.
  const elsewhere = () => !!reading.onBoard && now.cur.dir !== reading.onBoard;
  // While typing several letters into one square, they show in a box over it.
  const box = make('div', 'rebus-box'), typed = document.createElement('span'), hint = make('span', 'hint');
  box.id = 'rebus-box';
  box.hidden = true;
  hint.textContent = 'Enter to finish';
  box.append(typed, hint);
  board.append(box);

  // Restarts a one-shot animation class on a square, and takes it off after.
  /** @type {WeakMap<HTMLElement, ReturnType<typeof setTimeout>>} */
  const flashing = new WeakMap();
  /** @param {HTMLElement} el @param {string} cls @param {number} ms */
  function flash(el, cls, ms) {
    if (el.classList.contains(cls)) {
      el.classList.remove(cls);
      void el.offsetWidth;
    }
    el.classList.add(cls);
    clearTimeout(flashing.get(el));
    flashing.set(el, setTimeout(() => el.classList.remove(cls), ms));
  }

  // A word that just filled up, by anyone's letter, washes square by square,
  // each in the color of whoever typed it, and gray where nobody did. It says
  // the word is full, not that it's right. filled: the squares that were empty.
  // Not for the last of them all: what comes then is the solve's wave, or the
  // one that dies away because something's wrong, and a wash would cheer it.
  // An acrostic's answer that the player has just typed (along: which way) stays
  // lit a while, as they're on to the next by then and its squares are all over
  // the quotation.
  /** @param {Square[]} filled @param {Dir} [along] */
  function wash(filled, along) {
    const { cells } = now;
    if (!filled.length || calm.matches || !now.lit) return;
    if (cells.every((row) => row.every((c) => !c || c.v))) return;
    /** @type {Set<Word>} */
    const full = new Set();
    for (const [x, y] of filled) for (const dir of /** @type {Dir[]} */ (['across', 'down', 'acrostic'])) {
      const w = now.wordOf(x, y, dir);
      if (w?.cells.every(([u, v]) => cells[v][u]?.v)) full.add(w);
    }
    for (const w of full) {
      const stays = !!row && along === 'down' && w.dir === along;
      // However long it is, its last square is lit for half the time.
      const step = stays ? Math.min(STEP_MS, SHOWN_MS / 2 / w.cells.length) : STEP_MS;
      w.cells.forEach(([x, y], i) => {
        const c = cells[y][x], by = (!c?.o && c?.by) || null, delay = i * step;
        // They come one by one, and go together.
        const how = stays ? { ms: SHOWN_MS - delay, rise: 0.1, hold: 0.6 } : { ms: 520, hold: 0.25 };
        glow((w === row?.word ? row.squares[i] : squares[y][x]).el, by, { delay, peak: by ? 1 : GRAY_PEAK, ...how });
      });
    }
  }

  // Which way the player was going as they typed or erased a square, until it's
  // drawn: what changes otherwise is someone else's doing.
  /** @type {Map<string, Dir>} */
  const own = new Map();
  // The squares where one player's letter has just taken another's place.
  /** @type {Map<string, How>} */
  const shoved = new Map();

  // How a letter that has just gone from a square is seen to, or null if it isn't:
  // by whoever it was, or with a reveal, or as the page isn't there to see it.
  /** @param {number} x @param {number} y @param {{ text: string, by: string, look: number }} was @param {NonNullable<Cells[number][number]>} is @returns {How | null} */
  function shoving(x, y, was, is) {
    if (!was.text || !was.by || is.o || calm.matches || !now.lit || now.snap?.solved) return null;
    const mine = own.get(`${x},${y}`), others = (now.snap?.players ?? []).filter((p) => !p.you);
    // An empty square doesn't say who emptied it, but they're still on it.
    const on = others.filter((p) => p.cursor?.x === x && p.cursor.y === y);
    const by = mine ? now.color : is.v ? is.by : on.some((p) => p.color === was.by) ? was.by : on[0]?.color ?? '';
    if (by === was.by) return null;
    // A quotation has no words down, and its answers' squares are here and there.
    const dir = mine ?? others.find((p) => p.color === by)?.cursor?.dir;
    return { was: was.text, is: is.v, by: mine ? null : by, down: dir === 'down' && !row, wrong: !!(was.look & 8) };
  }

  return {
    squares,
    kinds,

    // The player is about to type or erase these.
    /** @param {[x: number, y: number, v: string][]} list @param {Dir} dir */
    typing(list, dir) { for (const [x, y] of list) own.set(`${x},${y}`, dir); },

    draw() {
      const { cells, cur, word: w } = now; // the acrostic is lit in its own row
      shoved.clear();
      const linked = new Set(w?.linked ?? []);
      for (let y = 0; y < P.h; y++) for (let x = 0; x < P.w; x++) {
        const c = cells[y][x];
        if (!c) continue;
        const sq = squares[y][x], { el, v } = sq;
        const isCur = x === cur.x && y === cur.y;
        const isWord = !isCur && !!w && cur.dir !== 'acrostic' && wordAt[cur.dir][y][x] === w.i;
        const isLinked = linked.size > 0 && (linked.has(wordAt.across[y][x]) || linked.has(wordAt.down[y][x]));
        const look = (isCur ? 1 : 0) | (isWord ? 2 : 0) | (isLinked ? 4 : 0) | (c.chk === 'wrong' ? 8 : 0) | (c.chk === 'right' ? 16 : 0) | (c.o === 'revealed' ? 32 : 0);
        if (sq.text !== c.v) {
          const how = shoving(x, y, { text: sq.text ?? '', by: sq.own ?? '', look: sq.look }, c);
          if (how) shoved.set(`${x},${y}`, how);
          sq.text = c.v;
          v.textContent = c.v;
          if (row && !c.v) clearGlows(el); // not left lit for the letter that was in it
          v.classList.toggle('rebus', c.v.length > 1);
        }
        // Once solved, who solved the square, for its color.
        const by = c.by ?? '';
        if (sq.own !== by) {
          sq.own = by;
          paint(el, by, 'own');
        }
        const was = sq.look;
        if (was === look) continue;
        sq.look = look;
        LOOKS.forEach((name, i) => { if ((was ^ look) & (1 << i)) el.classList.toggle(name, !!(look & (1 << i))); });
      }
      tile.to(cur.x, cur.y);
      if (row) board.classList.toggle('elsewhere', elsewhere());
      row?.draw();
      own.clear();
      for (const [at, how] of shoved) {
        const [x, y] = at.split(',').map(Number);
        shove(squares[y][x], { ...how, tile: x === cur.x && y === cur.y && !elsewhere() });
        const copy = row?.squares.find((s) => s.x === x && s.y === y);
        if (copy) shove(copy, { ...how, tile: x === cur.x && y === cur.y && cur.dir === 'acrostic' });
      }
    },

    // The box grows away from the nearer edge of the grid's view, and its hint
    // goes above it where there's no room below.
    drawRebus() {
      const { rebus, cur } = now;
      setHidden(box, rebus === null);
      if (rebus === null) return;
      setText(typed, rebus);
      box.style.setProperty('--x', String(cur.x));
      box.style.setProperty('--y', String(cur.y));
      const view = $('board-scroll').getBoundingClientRect();
      const sq = squares[cur.y][cur.x].el.getBoundingClientRect();
      box.classList.toggle('from-right', sq.left + sq.right > view.left + view.right);
      box.classList.remove('hint-up');
      box.classList.toggle('hint-up', cur.y === P.h - 1 || hint.getBoundingClientRect().bottom > view.bottom);
    },

    wash,

    // Another player's letters land in their color, or come in with it if they push
    // another out. This browser's own typing stays still. prev: the squares
    // before. Returns the letters.
    /** @param {Cells | null} prev */
    ink(prev) {
      /** @type {{ x: number, y: number, by: string }[]} */
      const came = [];
      if (!prev || calm.matches) return came;
      /** @type {Square[]} */
      const filled = [];
      now.cells.forEach((row, y) => row.forEach((b, x) => {
        const a = prev[y][x];
        if (!b?.v || a?.v === b.v || !b.by || b.by === now.color || b.o === 'revealed') return;
        const { el } = squares[y][x];
        paint(el, b.by);
        el.classList.toggle('pushing', shoved.has(`${x},${y}`));
        flash(el, 'inked', INKED_MS);
        came.push({ x, y, by: b.by });
        if (!a?.v) filled.push([x, y]);
      }));
      wash(filled);
      return came;
    },

    // The grid is full, but not right. The wave that ends a solve sets out from
    // the last square filled, dies within three or so, and the board shakes its
    // head. It starts from the square just typed and looks the same whatever is
    // wrong, so it gives nothing away. A room on an older version doesn't say
    // which square, and gets just the shake.
    /** @param {Square | null | undefined} last @param {string | null | undefined} color */
    nearMiss(last, color) {
      if (calm.matches || !now.lit) return;
      if (last) {
        now.cells.forEach((row, y) => row.forEach((c, x) => {
          const d = Math.hypot(x - last[0], y - last[1]);
          if (d >= NEAR || !c) return;
          // The last letter itself may still be on its way here.
          glow(squares[y][x].el, d ? c.by : color, { delay: d * 85, peak: (1 - d / 5) * (d && !c.by ? GRAY_PEAK : 1), ms: 520 });
        }));
      }
      for (const el of [board.closest('.board-wrap'), row?.el]) {
        el?.animate(
          [0, -5, 5, -5, 5, 0].map((x) => ({ translate: `${x}px` })),
          { duration: 420, delay: last ? 560 : 0, easing: 'ease-in-out' },
        );
      }
    },

    // The player's square comes in, once the board has (lobby.mjs, deal).
    land() {
      tile.el.animate({ scale: [0.4, 1], opacity: [0, 1] }, { duration: 200, easing: 'ease-out' });
    },

    // How each square looks now, for the canvas that draws the big moments to
    // have its face ready (fx.mjs).
    /** @param {Look} colors @returns {{ cur: Cur, cells: Face[] }} */
    faces({ look, color, colors, mix }) {
      const { cells, cur, word } = now, solved = !!now.snap?.solved, pale = elsewhere();
      /** @param {Square[] | undefined} list */
      const keys = (list) => new Set(list?.map(([x, y]) => y * P.w + x));
      const mine = keys(word?.dir === 'acrostic' ? [] : word?.cells), linked = keys(solved ? [] : word?.linked.flatMap((i) => P.words[i]?.cells ?? []));
      return {
        cur: { x: cur.x, y: cur.y, ring: pale || undefined },
        cells: cells.flatMap((row, y) => row.map((c, x) => {
          const st = styleAt(x, y), k = y * P.w + x, here = x === cur.x && y === cur.y;
          if (!c) {
            const read = punctuation.at(x, y);
            return { block: !st?.void, void: !!st?.void, base: '', bg: '', ...read && { signs: punctuation.drawn(read) } };
          }
          const base = st?.bg ? mix(st.bg, '70%', look.cell, 'srgb') : look.cell;
          // Solved, as it stays: its solver's color, or gray, and darker if it's shaded.
          const by = solved ? c.by : null, own = solved ? (by ? color(by) : look.nobody) : undefined;
          return {
            n: numAt[y][x], v: c.v, base, lettered: reading.quoted || undefined, soft: (reading.quoted && !mine.has(k) && !here) || undefined,
            bg: own ? (st?.bg ? mix(own, '78%', 'black', 'srgb') : own) : mine.has(k) ? (pale ? mix(look.word, '70%', look.cell, 'srgb') : look.word) : linked.has(k) ? look.linked : base,
            was: solved && mine.has(k) ? look.word : undefined,
            solved: solved || undefined, own, tint: (by && colors.get(by)?.t) || undefined, given: c.o === 'pre' || undefined,
            sel: (!solved && !pale && here) || undefined, here: here || undefined,
            mark: c.chk === 'wrong' ? 'wrong' : c.o === 'revealed' ? 'revealed' : c.chk === 'right' ? 'right' : undefined,
            circle: st?.circle || undefined, wallR: st?.wallRight || undefined, wallB: st?.wallBottom || undefined,
          };
        })),
      };
    },
  };
}
