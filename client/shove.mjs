// One player's letter taking the place of another's: it comes in from the
// square's edge, meets the old one and stops where that was, and the old one
// goes on out, at the speed it was hit at. Erased, there's nothing to push it,
// so it goes back the way a Backspace does. Only for someone else's letter:
// putting your own right is still. None of it leaves the square, as whoever is
// solving is reading those round it.
//
// The two are drawn over the square, which has the new letter from the start,
// not to be seen till they're done. Hit again before that, whatever is there
// goes from where it has got to, so a square never has more than two.

import { paint } from './common.mjs';

/**
 * @typedef {object} How
 * @property {string} was          the letter that goes
 * @property {string} [is]         and the one that comes, if any
 * @property {string | null} [by]  whose that is, if not this player's: it's in their color
 * @property {boolean} down        along a word down, not across
 * @property {boolean} [wrong]     the old one was marked wrong
 * @property {boolean} [tile]      in the player's own square, on the yellow
 *
 * Where the two are at t ms, in squares from their place, and how much is seen
 * of the old one.
 * @typedef {{ ms: number, come: (t: number) => number, go: (t: number) => number, seen: (t: number) => number }} Path
 */

const PUSH_MS = 180, BACK_MS = 130;
const FRAMES = 14;
const SLOWEST = 0.0055; // squares a ms: the old one, once it's hit

// In squares. A letter is drawn a little below the middle of its square (LOW),
// and every capital is as tall; how wide depends on the letter.
const LOW = 0.085, HALF = 0.215, GAP = 0.03;
const EDGE = 0.5, TILE_EDGE = 0.43; // from the middle (board.css, .tile)

/** @type {(x1: number, y1: number, x2: number, y2: number) => (x: number) => number} */
const bezier = (x1, y1, x2, y2) => (x) => {
  if (x <= 0 || x >= 1) return x <= 0 ? 0 : 1;
  const at = (/** @type {number} */ a, /** @type {number} */ b, /** @type {number} */ t) => 3 * a * t * (1 - t) ** 2 + 3 * b * t * t * (1 - t) + t ** 3;
  let lo = 0, hi = 1;
  for (let i = 0; i < 16; i++) { const t = (lo + hi) / 2; if (at(x1, x2, t) < x) lo = t; else hi = t; }
  return at(y1, y2, lo);
};
const IN = bezier(0.25, 0.6, 0.35, 1), BACK = bezier(0.35, 0.15, 0.75, 0.75);
const part = (/** @type {number} */ n) => Math.min(1, Math.max(0, n));

// How far a letter's ink reaches to each side of its square's middle. Several
// in one square are half the size (board.css, .rebus).
/** @type {Map<string, { left: number, right: number }>} */
const reaches = new Map();
/** @type {CanvasRenderingContext2D | null} */
let pen = null;
/** @param {string} text */
function reachOf(text) {
  const had = reaches.get(text);
  if (had) return had;
  pen ??= /** @type {CanvasRenderingContext2D} */ (document.createElement('canvas').getContext('2d'));
  pen.font = '500 100px "Schibsted Grotesk"';
  const m = pen.measureText(text), k = (text.length > 1 ? 0.3 : 0.6) / 100;
  const reach = { left: Math.min(EDGE, (m.width / 2 + m.actualBoundingBoxLeft) * k), right: Math.min(EDGE, (m.actualBoundingBoxRight - m.width / 2) * k) };
  if (document.fonts.check(pen.font)) reaches.set(text, reach);
  return reach;
}

// from: where the old one is as it's hit, along the way it's going.
/** @param {How} how @param {number} from @returns {Path} */
function pathOf({ was, is, down, tile }, from) {
  const old = down ? { left: HALF, right: HALF } : reachOf(was), wide = old.left + old.right;
  const edge = tile ? TILE_EDGE : EDGE, low = down ? LOW : 0;
  if (!is) {
    const out = edge + low + old.right, go = (/** @type {number} */ t) => from - (from + out) * BACK(t / BACK_MS);
    return { ms: BACK_MS, come: () => 0, go, seen: (t) => part((go(t) + out) / wide) };
  }
  const front = down ? HALF : reachOf(is).right, touch = front + GAP + old.left, out = edge - low + old.left;
  const come = (/** @type {number} */ t) => -(edge + low + front) * (1 - IN(t / PUSH_MS));
  let hit = 0;
  while (hit < PUSH_MS && come(hit) + touch < from) hit++;
  const speed = Math.max((come(hit + 4) - come(hit)) / 4, SLOWEST);
  const go = (/** @type {number} */ t) => (t < hit ? from : Math.max(come(t) + touch, from + speed * (t - hit)));
  // It fades as the edge cuts it off: what's left of a letter there looks like
  // another one.
  return { ms: PUSH_MS, come, go, seen: (t) => part((out - go(t)) / wide) };
}

/** @type {Map<HTMLElement, { path: Path, down: boolean, comes: Animation | null, stop: () => void }>} */
const live = new Map();

/**
 * @param {{ el: HTMLElement, v: HTMLElement }} square  as it is now, with the new letter in it
 * @param {How} how
 */
export function shove({ el, v }, how) {
  const { was, is, by, down, wrong, tile } = how, before = live.get(el);
  // Where the old one has got to, if it was itself still coming in.
  const got = before?.comes ? before.path.come(Number(before.comes.currentTime ?? PUSH_MS)) : 0;
  const along = before?.down === down ? got : 0, aside = got - along;
  // A partner's that has just come is still in their color, or on its way out of it.
  const color = !wrong && !tile && el.classList.contains('inked') ? getComputedStyle(v).color : '';
  before?.stop();
  if (!by) el.classList.remove('inked');

  const path = pathOf(how, along), box = document.createElement('div');
  box.className = tile ? 'shove on-tile' : 'shove';
  box.setAttribute('aria-hidden', 'true');
  // Over the board, for the reason glow.mjs has.
  const layer = el.closest('.board')?.querySelector(':scope > .shoves');
  if (layer) {
    box.style.setProperty('--x', el.dataset.x ?? '');
    box.style.setProperty('--y', el.dataset.y ?? '');
  }
  /** @type {Animation[]} */
  const moves = [];
  /** @param {string} text @param {string} className @param {(t: number) => number} at @param {(t: number) => number} side @param {(t: number) => number} seen */
  function letter(text, className, at, side, seen) {
    const m = document.createElement('span');
    m.className = `moving ${className}${text.length > 1 ? ' rebus' : ''}`;
    m.textContent = text;
    box.append(m);
    return { m, start() {
      const a = m.animate(Array.from({ length: FRAMES + 1 }, (_, i) => {
        const t = (i / FRAMES) * path.ms, to = [side(t), at(t)].map((n) => `${(n * 100).toFixed(2)}%`);
        return { transform: `translate(${(down ? to : to.reverse()).join(', ')})`, opacity: seen(t) };
      }), { duration: path.ms, fill: 'forwards' });
      moves.push(a);
      return a;
    } };
  }
  const goes = letter(was, wrong ? 'wrong' : '', path.go, (t) => aside * (1 - t / path.ms), path.seen);
  if (color) goes.m.style.color = color;
  const comes = is ? letter(is, by ? 'theirs' : '', path.come, () => 0, () => 1) : null;
  if (by) paint(box, by);
  (layer ?? el).append(box);
  const out = goes.start(), come = comes?.start() ?? null;
  moves.push(v.animate({ opacity: [0, 0] }, path.ms));
  const stop = () => {
    if (live.get(el)?.stop === stop) live.delete(el);
    out.onfinish = null;
    for (const a of moves) a.cancel();
    box.remove();
  };
  out.onfinish = stop;
  live.set(el, { path, down, comes: come, stop });
}

// All of them done at once, as the board is about to show something else.
export function clearShoves() {
  for (const { stop } of [...live.values()]) stop();
}
