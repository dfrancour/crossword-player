// SCRAMBLED: the page's own letters trade places, so that every word on it is an
// anagram of itself; then they do it again, and then each word is worked out, from
// the top of the page to the bottom, the wordmark last. As in any swap by hand,
// what goes right goes over and what goes left goes under.

import { mix, smooth } from './motion.mjs';
import { eachLetter, selector } from './page.mjs';

/**
 * One of a word's letters, on its own: where it belongs, and how far along from
 * there it is.
 * @typedef {{ ch: string, el: HTMLElement, r: DOMRect, dx: number }} Tile
 * A word, and where its letters go, by their order in it.
 * @typedef {{ tiles: Tile[], spots: (order: number[]) => number[] }} Word
 */

// Another order for these, with as few as can be where they were. Two letters
// the same are the same.
/** @param {string[]} letters */
function anagram(letters) {
  /** @type {number[]} */
  let best = [], least = Infinity;
  for (let tries = 0; tries < 12 && least; tries++) {
    const order = letters.map((_, i) => i);
    for (let i = order.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    const kept = order.filter((from, at) => letters[from] === letters[at]).length;
    if (kept < least) { best = order; least = kept; }
  }
  return best;
}

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, squares, letters, calm }) {
  selector(squares)(-1); // every square is as good as another
  const over = document.createElement('div');
  over.inert = true;
  over.setAttribute('aria-hidden', 'true');
  Object.assign(over.style, { position: 'absolute', left: '0', top: '0', zIndex: '20', pointerEvents: 'none' }); // it scrolls with the page

  /** @param {string} ch @param {CSSStyleDeclaration} look @param {DOMRect} r @returns {Tile} */
  const lift = (ch, look, r) => {
    const el = document.createElement('div');
    el.textContent = ch;
    Object.assign(el.style, {
      position: 'absolute', left: `${r.left + scrollX}px`, top: `${r.top + scrollY}px`, whiteSpace: 'pre', lineHeight: `${r.height}px`, color: look.color,
      fontFamily: look.fontFamily, fontSize: look.fontSize, fontWeight: look.fontWeight, fontStyle: look.fontStyle, textTransform: look.textTransform,
    });
    over.append(el);
    return { ch, el, r, dx: 0 };
  };

  // The page's words: letters side by side on one line, set again in their new
  // order as wide as each is. What else is in the same text stays where it is.
  /** @type {Word[]} */
  const words = [];
  /** @type {Map<Element, { node: Text, i: number, ch: string, look: CSSStyleDeclaration, r: DOMRect }[]>} */
  const texts = new Map();
  eachLetter(({ el, ...letter }) => { texts.set(el, [...texts.get(el) ?? [], letter]); });
  for (const [el, all] of texts) {
    /** @type {typeof all[]} */
    const runs = [];
    for (const [k, one] of all.entries()) {
      const last = all[k - 1], isLetter = /\p{L}/u.test(one.ch);
      if (isLetter && last && /\p{L}/u.test(last.ch) && last.node === one.node && last.i === one.i - 1 && Math.abs(last.r.top - one.r.top) < 1) runs[runs.length - 1].push(one);
      else runs.push([one]);
    }
    const moves = runs.map((run) => new Set(run.map((l) => l.ch)).size > 1);
    if (!moves.includes(true) || /[\ud800-\udfff]/.test(el.textContent ?? '')) continue;
    stage.dress(/** @type {HTMLElement} */ (el), { webkitTextFillColor: 'transparent' }); // only its text, not its icons
    runs.forEach((run, n) => {
      const tiles = run.map(({ ch, look, r }) => lift(ch, look, r));
      if (!moves[n]) return;
      words.push({ tiles, spots: (order) => {
        /** @type {number[]} */
        const to = [];
        let x = tiles[0].r.left;
        for (const k of order) { to[k] = x - tiles[k].r.left; x += tiles[k].r.width; }
        return to;
      } });
    });
  }
  words.sort((a, b) => a.tiles[0].r.top - b.tiles[0].r.top || a.tiles[0].r.left - b.tiles[0].r.left);

  // And the wordmark, whose letters have a square each.
  const range = document.createRange();
  const own = letters.map((b) => { range.selectNodeContents(b); return lift(b.textContent ?? '', getComputedStyle(b), range.getBoundingClientRect()); });
  const middle = own.map(({ r }) => r.left + r.width / 2);
  const mark = { tiles: own, spots: (/** @type {number[]} */ order) => {
    /** @type {number[]} */
    const to = [];
    order.forEach((k, at) => { to[k] = middle[at] - middle[k]; });
    return to;
  } };
  stage.dress(letters, { visibility: 'hidden' });
  stage.add(over);

  // Every word's letters off to these places: the nth word after so long, and
  // each of its letters a little after the one before.
  /** @param {Word[]} list @param {(word: Word) => number[]} where @param {{ ms: number, spread: number, each?: number }} pace */
  const deal = (list, where, { ms, spread, each = 0 }) => Promise.all(list.flatMap((word, n) => {
    const to = where(word);
    return word.tiles.map((tile, k) => {
      const from = tile.dx, d = to[k] - from;
      tile.dx = to[k];
      if (Math.abs(d) < 0.5) return null;
      const high = -Math.sign(d) * Math.min(tile.r.height * 0.55, Math.abs(d) * 0.25 + tile.r.height * 0.25);
      const frames = Array.from({ length: 13 }, (_, i) => ({ transform: `translate(${mix(from, to[k], smooth(i / 12))}px, ${high * Math.sin((i / 12) * Math.PI)}px)` }));
      return tile.el.animate(frames, { duration: ms, delay: (n / list.length) * spread + k * each, fill: 'both' }).finished;
    });
  }));
  const jumble = (/** @type {Word} */ word) => word.spots(anagram(word.tiles.map((t) => t.ch)));
  const home = (/** @type {Word} */ word) => word.tiles.map(() => 0);

  const all = [mark, ...words];
  if (calm) {
    await deal(all, jumble, { ms: 0, spread: 0 });
    await stage.wait(2200);
    return;
  }
  await deal(all, jumble, { ms: 520, spread: 380 });
  await stage.wait(140);
  await deal(all, jumble, { ms: 480, spread: 160 });
  await stage.wait(900); // long enough to try one
  await deal(words, home, { ms: 460, spread: 1100, each: 14 });
  await deal([mark], home, { ms: 560, spread: 0, each: 35 });
}
