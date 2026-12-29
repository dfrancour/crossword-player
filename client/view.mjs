// The grid's view. A grid too big to show whole with squares a finger can pick
// scrolls (layout.css, --sq-min). It follows the player: when they type or move
// by key or clue, their word comes into view with a square around it, or, if
// the word is too long for that, their square does. Taps on the grid and
// partners' moves never move it, and nothing does while the player looks
// around, until they type or move again.

import { initials, paint } from './common.mjs';
import { stretchesOf } from './kinds.mjs';
import { setText } from './page.mjs';

/** @import { Find, Now } from './page.mjs' */

const TURN_MS = 320;   // how long a second tap on a square, which turns, can take to come
const FLING_MS = 150;  // since the last scroll: it's over
const INSET = 20;      // of the pins from the edge of the view
const PIN = 30;        // the room each takes along it
const PINGED_MS = 5000; // a pin points at what its player has just pinged, and is larger:
const LARGER = 10;

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {{ el: HTMLElement }[][]} how.squares
 * @param {Now} how.now
 * @param {MediaQueryList} how.calm  no motion
 * @param {AbortSignal} how.signal
 * @param {() => boolean} how.playing  whether the player's own square is one they can type in
 * @param {() => void} how.onScroll    drawn with the next frame
 * @param {() => void} how.focus       gives the grid the keys
 */
export function createView({ $, squares, now, calm, signal, playing, onScroll, focus }) {
  const sc = $('board-scroll'), layer = $('offscreen');
  let due = true;         // the player has moved, and the view is to follow
  let tapping = false;    // by a tap, so it isn't
  let browsing = false;   // they've scrolled the grid themselves since they last moved
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let tapTimer;
  /** @type {Map<string, HTMLButtonElement>} */
  const pins = new Map(); // player -> badge on the edge of the view, while they're out of it

  // Where each player has just pinged, by color: their pin points there meanwhile.
  /** @type {Map<string, { x: number, y: number }>} */
  const pinged = new Map();
  /** @type {Map<string, ReturnType<typeof setTimeout>>} */
  const pingedFor = new Map();

  const middle = (/** @type {DOMRect} */ r) => ({ x: (r.left + r.right) / 2, y: (r.top + r.bottom) / 2 });

  /** @param {boolean} smooth @param {boolean} [squareOnly] */
  function follow(smooth, squareOnly = false) {
    due = false;
    const { cur, word: w } = now;
    if (sc.scrollWidth <= sc.clientWidth && sc.scrollHeight <= sc.clientHeight) return;
    const view = sc.getBoundingClientRect();
    /** @param {[x: number, y: number]} square */
    const box = ([x, y]) => {
      const r = squares[y][x].el.getBoundingClientRect();
      return { l: r.left - view.left + sc.scrollLeft, t: r.top - view.top + sc.scrollTop, r: r.right - view.left + sc.scrollLeft, b: r.bottom - view.top + sc.scrollTop };
    };
    const at = box([cur.x, cur.y]);
    // Of a word whose squares are here and there, those beside the player's.
    const near = w && !squareOnly && stretchesOf(w).find((s) => s.some(([x, y]) => x === cur.x && y === cur.y));
    const [first, last] = near ? [box(near[0]), box(near[near.length - 1])] : [at, at];
    // A square tapped at the edge comes in just far enough to show it whole.
    const pad = squareOnly ? 0 : at.r - at.l;
    // The least scroll that shows lo..hi in a view of size, from pos. A word
    // too long for the view turns a page when the square leaves it: the square
    // goes to the far side, and as much of the word as fits comes in ahead of it.
    /** @type {(pos: number, size: number, lo: number, hi: number, curLo: number, curHi: number) => number} */
    const fit = (pos, size, lo, hi, curLo, curHi) => {
      if (hi - lo + 2 * pad > size) {
        if (curLo - pad >= pos && curHi + pad <= pos + size) return pos;
        if (curHi + pad > pos + size) return Math.min(curLo - pad, hi + pad - size);
        return Math.max(curHi + pad - size, lo - pad);
      }
      if (lo - pad < pos) return lo - pad;
      if (hi + pad > pos + size) return hi + pad - size;
      return pos;
    };
    const left = fit(sc.scrollLeft, sc.clientWidth, first.l, last.r, at.l, at.r);
    const top = fit(sc.scrollTop, sc.clientHeight, first.t, last.b, at.t, at.b);
    if (Math.abs(left - sc.scrollLeft) < 1 && Math.abs(top - sc.scrollTop) < 1) return;
    sc.scrollTo({ left, top, behavior: smooth && !calm.matches ? 'smooth' : 'auto' });
  }

  // Scrolls a square to the middle of the view, for a partner's badge.
  /** @param {number} x @param {number} y */
  function showSquare(x, y) {
    const el = squares[y]?.[x]?.el;
    if (!el) return;
    const to = middle(el.getBoundingClientRect()), from = middle(sc.getBoundingClientRect());
    sc.scrollTo({ left: sc.scrollLeft + to.x - from.x, top: sc.scrollTop + to.y - from.y, behavior: calm.matches ? 'auto' : 'smooth' });
  }

  // Partners whose square is out of view, and the player's own once they've
  // looked away from it: a pin on the edge of the view, where a line from its
  // middle to the square crosses it, pointing at the square. Pressing a
  // partner's shows them; pressing the player's own brings their word back.
  function drawPins() {
    const { snap } = now, live = new Set();
    const scrolls = sc.scrollWidth > sc.clientWidth + 1 || sc.scrollHeight > sc.clientHeight + 1;
    if (scrolls && snap?.started) {
      const view = sc.getBoundingClientRect(), origin = layer.getBoundingClientRect(), mid = middle(view);
      // Which way a square is, if it's out of view.
      const way = (/** @type {{ x: number, y: number }} */ at) => {
        const el = squares[at.y]?.[at.x]?.el;
        if (!el) return null;
        const r = el.getBoundingClientRect(), to = middle(r), dx = to.x - mid.x, dy = to.y - mid.y;
        return Math.abs(dx) <= view.width / 2 - r.width / 3 && Math.abs(dy) <= view.height / 2 - r.height / 3 ? null : { dx, dy };
      };
      const whom = snap.players.flatMap((p) => {
        const sent = pinged.get(p.color ?? ''), larger = !!sent && !!way(sent), at = larger ? sent : p.cursor;
        return p.you || !at ? [] : [{ id: `${p.color} ${p.name}`, name: p.name, color: p.color, at, me: false, larger }];
      });
      // Only once they've looked away: otherwise the view follows it.
      if (playing() && browsing) whom.push({ id: 'me', name: now.name, color: null, at: now.cur, me: true, larger: false });
      const placed = [];
      for (const p of whom) {
        const out = way(p.at);
        if (!out) continue;
        const { dx, dy } = out, inset = INSET + (p.larger ? LARGER : 0), hw = view.width / 2 - inset, hh = view.height / 2 - inset;
        const k = Math.min(hw / Math.abs(dx || 1e-6), hh / Math.abs(dy || 1e-6), 1);
        live.add(p.id);
        let b = pins.get(p.id);
        if (!b) {
          b = document.createElement('button');
          b.type = 'button';
          b.toggleAttribute('data-me', p.me);
          // The player's own goes over partners'.
          if (p.me) layer.append(b);
          else layer.prepend(b);
          pins.set(p.id, b);
        }
        b.classList.toggle('pinged', p.larger);
        setText(b, initials(p.name));
        b.title = p.me ? 'Back to your square' : `Show ${p.name}`;
        b.setAttribute('aria-label', b.title);
        b.dataset.x = String(p.at.x);
        b.dataset.y = String(p.at.y);
        if (p.color) paint(b, p.color);
        b.style.setProperty('--a', `${Math.atan2(dy, dx)}rad`);
        // Along the top or bottom edge, or down a side.
        const across = Math.abs(dy) * hw >= Math.abs(dx) * hh;
        placed.push({ b, larger: p.larger, across, edge: across ? Math.sign(dy) : Math.sign(dx), x: mid.x + dx * k - origin.left, y: mid.y + dy * k - origin.top });
      }
      // Pins that would overlap on an edge stand side by side along it.
      placed.sort((a, c) => (a.across ? a.x : a.y) - (c.across ? c.x : c.y));
      for (const [i, m] of placed.entries()) {
        const prev = placed.slice(0, i).findLast((q) => q.across === m.across && q.edge === m.edge);
        if (!prev) continue;
        const key = m.across ? 'x' : 'y';
        m[key] = Math.max(m[key], prev[key] + PIN + (m.larger || prev.larger ? LARGER : 0));
      }
      for (const m of placed) {
        m.b.style.setProperty('--px', `${m.x}px`);
        m.b.style.setProperty('--py', `${m.y}px`);
      }
    }
    for (const [id, b] of pins) if (!live.has(id)) { b.remove(); pins.delete(id); }
  }

  // A scroll while a finger or the mouse is down is the player looking
  // around. Touch events, since a pointer is cancelled once the page pans.
  let frame = 0, held = false;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let still;
  for (const t of ['pointerdown', 'touchstart']) sc.addEventListener(t, () => { held = true; }, { passive: true });
  for (const t of ['pointerup', 'touchend', 'touchcancel']) addEventListener(t, () => { held = false; }, { passive: true, signal });
  sc.addEventListener('wheel', () => { browsing = true; }, { passive: true });
  sc.addEventListener('scroll', () => {
    if (held) browsing = true;
    // The badges keep up with a fling rather than easing after it.
    layer.classList.add('moving');
    clearTimeout(still);
    still = setTimeout(() => layer.classList.remove('moving'), FLING_MS);
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(() => { drawPins(); onScroll(); });
  }, { passive: true });
  // A new size (a turned phone, a resized window, the results) can leave the
  // word out of view, but doesn't take the player from where they've looked.
  new ResizeObserver(() => { if (!browsing) follow(false); drawPins(); }).observe(sc);
  layer.addEventListener('click', (e) => {
    const b = /** @type {Element} */ (e.target).closest('button');
    if (!b) return;
    if (b.hasAttribute('data-me')) {
      browsing = false;
      follow(true);
    } else {
      browsing = true;
      showSquare(Number(b.dataset.x), Number(b.dataset.y));
    }
    focus();
  });

  return {
    drawPins,

    // Someone has pinged a square of the board, in view or not.
    /** @param {{ x: number, y: number }} at @param {string} color */
    point(at, color) {
      pinged.set(color, at);
      clearTimeout(pingedFor.get(color));
      pingedFor.set(color, setTimeout(() => { pinged.delete(color); drawPins(); }, PINGED_MS));
      drawPins();
    },

    // The player has moved.
    moved() {
      if (tapping) return;
      due = true;
      browsing = false;
    },
    // Follows them, if they have since it last did.
    follow() { if (due) follow(true); },

    // A move by a tap on the grid. The square is in view already, and the grid
    // staying put means a second tap lands on the square the first did. One
    // tapped at the edge of the view comes fully into it, once a second tap on
    // it (to turn) can no longer come.
    /** @param {() => void} move */
    tap(move) {
      tapping = true;
      move();
      tapping = false;
      clearTimeout(tapTimer);
      const was = now.cur;
      tapTimer = setTimeout(() => { if (now.cur === was && !browsing) follow(true, true); }, TURN_MS);
    },
  };
}
