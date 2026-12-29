// The acrostic: the first square of each clue's answer, in a row under the
// board. They're squares of the quotation, so a letter in one is in the other,
// and the row is part of the board: it's dealt in with it (lobby.mjs), turns
// face down with it at a pause, and its letters lift off and come again with
// the board's as a solve ends. To acrostic.css it's a board of its own, as many
// squares across as there are clues, or on two lines where they'd be small.

import { copyOf, drawCopies, setLetter } from './copies.mjs';
import { turnAt } from './replay.mjs';
import { createTile } from './tile.mjs';

/**
 * @import { PublicPuzzle, Square } from '../core/format.mjs'
 * @import { Finale } from './finale.mjs'
 * @import { Find, Now } from './page.mjs'
 * @import { Turn } from './replay.mjs'
 *
 * A wave over the board: from which square, and how many ms to the next.
 * @typedef {{ x: number, y: number, step: number, wait?: number }} Wave
 * @typedef {NonNullable<ReturnType<typeof createRow>>} Row
 */

const TURN = [170, 200]; // ms: a square's turn, away and in (fx-paint.mjs)
const EASY = 27;         // px: in a smaller square the letter crowds the clue's
const KEPT = 0.92;       // of the board's width, at least, with a second line under it
const EASIER = 1.2;      // px more, and one line leaves all of the second's room to the board
/** @type {Keyframe} */
const YELLOW = { backgroundColor: 'var(--sel)', color: 'var(--sel-ink)' };
const BELOW = 0.5;       // squares: how far under the board the row is, for a wave to reach it

/**
 * Null for a puzzle that has no acrostic.
 * @param {object} how
 * @param {Find} how.$
 * @param {PublicPuzzle} how.puzzle
 * @param {Now} how.now
 * @param {(square: Square) => void} how.onPress
 */
export function createRow({ $, puzzle: P, now, onPress }) {
  const word = P.words.find((w) => w.dir === 'acrostic');
  if (!word) return null;
  const n = word.cells.length, bar = $('cluebar'), root = document.documentElement;
  /** @type {(tag: string, className: string) => HTMLElement} */
  const make = (tag, className) => Object.assign(document.createElement(tag), { className });

  const wrap = $('acrostic'), el = make('div', 'acrostic'), line = make('div', 'board-row');
  el.setAttribute('role', 'grid');
  el.setAttribute('aria-label', 'The acrostic');
  line.setAttribute('role', 'row');
  /** @type {HTMLElement[]} */
  const backs = [];
  const letterAt = new Map(P.words.filter((w) => w.dir === 'down').map((w) => [String(w.cells[0]), w.num]));
  const squares = word.cells.map((square) => {
    const cell = make('div', 'cell'), num = make('span', 'n'), v = make('span', 'v'), back = make('s', 'back');
    cell.setAttribute('role', 'gridcell');
    num.textContent = letterAt.get(String(square)) ?? '';
    cell.append(num, v, back);
    backs.push(back);
    line.append(cell);
    return copyOf(cell, v, square);
  });
  // On two lines of an odd number there's a black square left over, that turns
  // over too.
  const spare = make('div', 'spare');
  backs.push(make('s', 'back'));
  spare.append(backs[n]);
  el.append(line, spare);
  const tile = createTile(el); // while it's typed along (.typed)
  wrap.replaceChildren(el);
  wrap.hidden = false;

  // A press just over or under it is for the square nearest.
  wrap.addEventListener('click', (e) => {
    /** @type {(at: number, lo: number, hi: number) => number} */
    const off = (at, lo, hi) => Math.max(lo - at, 0, at - hi);
    const far = squares.map((s) => {
      const r = s.el.getBoundingClientRect();
      return Math.hypot(off(e.clientX, r.left, r.right), off(e.clientY, r.top, r.bottom));
    });
    const { x, y } = squares[far.indexOf(Math.min(...far))];
    onPress([x, y]);
  });

  let lines = 0, cols = n, wide = 0;
  let laidIn = '';         // the window, and the board's width in it, that's for
  // How tall that many lines are, next to the board's width.
  /** @param {number} on */
  const tall = (on) => on / Math.max(Math.ceil(n / on), P.w);
  root.style.setProperty('--row-one', String(tall(1)));
  // The tile, on the player's square while they type along the row.
  function seat() {
    const { cur } = now, k = cur.dir === 'acrostic' ? squares.findIndex((s) => s.x === cur.x && s.y === cur.y) : -1;
    if (k >= 0) tile.to(k % cols, Math.floor(k / cols));
  }
  // On so many lines, with the board as large as that leaves it, or as a height of
  // so much (room) would. board: fits that, and says the width it shows in, in px,
  // and the least a square may be.
  /** @param {number} on @param {() => { across: number, least: number } | null} board @param {number} [room] */
  function lay(on, board, room = tall(on)) {
    root.style.setProperty('--row-room', String(room));
    if (on !== lines) {
      lines = on;
      cols = Math.ceil(n / lines);
      root.style.setProperty('--row-cols', String(cols));
      root.style.setProperty('--row-lines', String(lines));
      spare.hidden = cols * lines === n;
      seat();
    }
    // On a phone on its side it's beside the board, with a width of its own.
    const beside = getComputedStyle(wrap).getPropertyValue('--beside');
    let fits = board();
    // The width it's given is its height too, which the board may have to make
    // way for, or may have.
    for (let n = 0; fits && n < 2; n++) {
      const to = beside ? wrap.clientWidth : fits.across;
      if (to === wide) break;
      wide = to;
      wrap.style.setProperty('--across', `${wide}px`);
      fits = board();
    }
    return fits && { ...fits, size: wide / Math.max(cols, P.w) };
  }
  // Two lines where one's squares are too small, or small and the board is
  // about as large over two. They're no larger than the board's on any.
  /** @param {() => { across: number, least: number } | null} board */
  function fit(board) {
    /** @param {{ across: number } | null} room */
    const within = (room) => `${root.clientWidth} ${root.clientHeight} ${room?.across}`;
    // Each try lays out the page. Most calls are the board's answer to the last.
    if (laidIn && within(board()) === laidIn) return;
    // They're tried without what the board may give the clues (--give), which
    // would have it go back and forth.
    root.style.setProperty('--give', '0px');
    const one = lay(1, board);
    let on = 1, room = tall(1);
    if (one && one.size < EASY + EASIER && n > P.w) {
      const two = lay(2, board);
      if (two && (one.size < one.least || two.across >= one.across * KEPT)) {
        // Going from two to one, the board has the room little by little.
        if (one.size < EASY) on = 2;
        room = tall(2) + (tall(1) - tall(2)) * Math.max(0, one.size - EASY) / EASIER;
      }
    }
    root.style.removeProperty('--give');
    const laid = lay(on, board, room);
    laidIn = laid ? within(laid) : '';
  }

  // Where a square of the row is in the board's own squares, for a wave to
  // reach it when it would.
  /** @param {number} k */
  function place(k) {
    const size = P.w / Math.max(cols, P.w);
    return { x: ((k % cols) + 0.5) * size - 0.5, y: P.h + BELOW + Math.floor(k / cols) * size };
  }

  // ---------- its moments ----------

  /** @type {Animation[]} */
  let anims = [];
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  let covered = false; // its letters come and go as the solve ends, and aren't the board's
  /** @type {(number | undefined)[]} */
  let shown = [];      // while it's replayed, how far along each square is in its turns
  /** @type {(Turn[] | null)[]} */
  let turns = [];      // and those

  /** @type {(target: HTMLElement, frames: Keyframe[], how: KeyframeAnimationOptions) => void} */
  const run = (target, frames, how) => { anims.push(target.animate(frames, how)); };
  function stop() {
    clearTimeout(timer);
    for (const a of anims) a.cancel();
    anims = [];
    el.classList.remove('turning');
  }
  /** @param {boolean} on */
  function cover(on) {
    covered = on;
    el.classList.toggle('covered', on);
    // Nor are those by the clue over the board.
    bar.classList.toggle('covered', on);
  }
  // When a wave comes to a square, in ms.
  /** @param {Wave} wave @param {number} k */
  function reach({ x, y, step, wait = 0 }, k) {
    const at = place(k);
    return wait + Math.hypot(at.x - x, at.y - y) * step;
  }
  /** @param {Wave} wave @param {(k: number, wait: number) => void} each */
  function ripple(wave, each) {
    squares.forEach((_, k) => each(k, reach(wave, k)));
  }

  function draw() {
    if (covered) return;
    const { word: w, cur } = now;
    drawCopies(squares, now, 'acrostic', (s) => !!w && now.wordOf(s.x, s.y, w.dir) === w);
    el.classList.toggle('typed', cur.dir === 'acrostic');
    seat();
  }

  return {
    el, word, squares, place, fit, draw,
    // What an outline round all of it goes round: a stretch for each line.
    get stretches() {
      return Array.from({ length: lines || 1 }, (_, y) => ({ x: 0, y, cols: y < lines - 1 ? cols : n - y * cols, rows: 1 }));
    },
    // Where a square of the puzzle is in the row, for a badge on it.
    /** @param {Square} square */
    spot([x, y]) {
      const k = squares.findIndex((s) => s.x === x && s.y === y);
      return { x: k % cols, y: Math.floor(k / cols) };
    },

    // Face down or up again with the board's squares, or with no wave, at once:
    // acrostic.css has how it lies while it's paused.
    /** @param {boolean} down @param {Wave | null} wave */
    turn(down, wave) {
      stop();
      if (!wave) return;
      el.classList.add('turning');
      const [away, back] = TURN;
      let last = 0;
      const turn = (/** @type {number} */ k, /** @type {number} */ wait) => {
        last = Math.max(last, wait);
        run(squares[k]?.el ?? spare, [
          { transform: 'none', easing: 'ease-in' },
          { transform: 'scaleY(0)', offset: away / (away + back), easing: 'ease-out' },
          { transform: 'none' },
        ], { duration: away + back, delay: wait });
        run(backs[k], [{ opacity: down ? 0 : 1 }, { opacity: down ? 1 : 0 }], { duration: 1, delay: wait + away, fill: 'both' });
      };
      ripple(wave, turn);
      if (!spare.hidden) turn(n, reach(wave, n));
      timer = setTimeout(stop, last + away + back);
    },

    // The solve's wave: each letter lifts off as its square flares in the color
    // of whoever solved it. again: off a row already in those colors.
    /** @param {Wave} wave @param {boolean} again */
    lift(wave, again) {
      stop();
      draw();
      if (again) el.classList.add('played');
      cover(true);
      ripple(wave, (k, delay) => {
        const s = squares[k], given = now.cells[s.y][s.x]?.o === 'pre';
        const own = 'var(--own, var(--nobody))', tint = 'var(--own-tint, var(--nobody))', cell = 'var(--cell)', white = 'var(--player-ink)', ink = 'var(--ink)';
        run(s.el, [
          { backgroundColor: again ? own : cell, color: again ? white : ink }, { backgroundColor: again ? own : tint, color: white, offset: 0.1 }, { backgroundColor: own, offset: 0.18 },
          { backgroundColor: own, offset: 0.45 }, { color: white, offset: 0.55 }, { backgroundColor: tint, color: ink, offset: 0.7 }, { backgroundColor: cell, color: ink },
        ], { duration: 520, delay, fill: 'both' });
        if (given) return;
        run(s.v, [
          { transform: 'none', opacity: 1, easing: 'ease-out' },
          { transform: 'translateY(-26%)', opacity: 1, offset: 0.45, easing: 'ease-in' },
          { transform: 'translateY(-80%)', opacity: 0 },
        ], { duration: 420, delay, fill: 'forwards' });
      });
    },
    // It fills in again, from blank. to: when each square of the grid changes,
    // and to what.
    /** @param {(Turn[] | null)[]} to */
    replay(to) {
      stop();
      cover(true);
      shown = [];
      turns = to;
      this.replayAt(0);
    },
    // How it stands t ms into that.
    /** @param {number} t */
    replayAt(t) {
      squares.forEach((s, k) => {
        const list = turns[s.y * P.w + s.x];
        // A given letter has none.
        const j = list ? turnAt(list, t) : 0;
        if (shown[k] === j) return;
        const first = shown[k] === undefined;
        shown[k] = j;
        const wrong = j < 0 ? '' : list?.[j][1] ?? null;
        setLetter(s, wrong ?? now.cells[s.y][s.x]?.v ?? '');
        s.el.classList.toggle('miss', !!wrong);
        s.el.classList.toggle('in', wrong === null);
        if (!first && s.text) run(s.v, [{ scale: 0.3, easing: 'ease-out' }, { scale: 1 }], { duration: 220 });
      });
    },
    // As the board has it again.
    clear() {
      if (!covered) return;
      stop();
      el.classList.add('played');
      cover(false);
      for (const s of squares) s.el.classList.remove('miss', 'in');
      draw();
    },

    // The end of the solve (finale.mjs). Yellow comes to a square with its other
    // one on the board, and goes as the ring from the last square gets to it.
    /** @param {Finale} f */
    charge({ lit, burst }) {
      stop();
      squares.forEach((s, k) => {
        const delay = lit[s.y * P.w + s.x] ?? 0;
        run(s.el, [YELLOW, YELLOW], { duration: burst - delay + 100, delay }); // till release
        run(s.el, [{ scale: 1, zIndex: 1 }, { scale: 1.42, zIndex: 1 }, { scale: 1, zIndex: 1 }], { duration: 210, delay });
      });
    },
    /** @param {Finale} f */
    release({ from, ring, far }) {
      stop();
      ripple({ ...from, step: ring / far }, (k, delay) => {
        run(squares[k].el, [YELLOW, YELLOW], { duration: delay + 45 });
        run(squares[k].el, [{ scale: 1, zIndex: 1 }, { scale: 1.4, zIndex: 1, offset: 0.3 }, { scale: 0.95, zIndex: 1, offset: 0.7 }, { scale: 1, zIndex: 1 }], { duration: 300, delay });
      });
    },
    still: stop,

    // A badge lit on the board: of the row too, only its squares keep their
    // color. None puts it out.
    /** @param {Square[] | null} on */
    light(on) {
      const lit = new Set(on?.map(String));
      el.classList.toggle('spot', !!on);
      for (const s of squares) s.el.classList.toggle('on', lit.has(`${s.x},${s.y}`));
    },
  };
}
