// The wordmark folded into three by three, for the words that are played on it.
// The rest of the page moves down to make room.

import { done, spring } from './motion.mjs';
import { settled } from './page.mjs';

// In squares, not pixels: a phone may be turned meanwhile.
const inSquares = (/** @type {number} */ n) => `calc(${n} * var(--sq))`;

// With its first row's place, and its columns from this one on. The keys' field
// lies over the first row, and past it, so while it's folded a press goes to the
// squares.
/** @param {import('./stage.mjs').Scene} scene @param {number} from */
export function folding({ stage, mark, squares, calm }, from) {
  const keys = /** @type {HTMLInputElement} */ (mark.querySelector('.wordmark-keys'));
  const hero = /** @type {HTMLElement} */ (mark.parentElement);
  const folded = (/** @type {number} */ k) => `translate(${inSquares(from + (k % 3) - k)}, ${inSquares(Math.floor(k / 3))})`;
  const frame = document.createElement('div'); // under them, so that a press between two is on it
  Object.assign(frame.style, {
    position: 'absolute', zIndex: '0', left: inSquares(from), top: '0', width: inSquares(3), height: inSquares(3),
  });
  const ease = { duration: calm ? 0 : 700, easing: spring(), fill: /** @type {const} */ ('forwards') };
  /** @type {Animation[]} */
  const anims = [];
  /** @param {HTMLElement} el @param {Keyframe[]} frames @param {KeyframeAnimationOptions} opts */
  const move = (el, frames, opts) => { const a = el.animate(frames, opts); anims.push(a); return a; };

  // As it was, whether or not it's been unfolded.
  const says = keys.getAttribute('aria-label') ?? '';
  stage.undo(() => {
    anims.forEach((a) => a.cancel());
    keys.setAttribute('aria-label', says);
    hero.style.paddingBottom = '';
  });
  stage.dress(mark, { zIndex: '20', overflow: 'visible' });
  stage.add(frame, mark);
  stage.dress(keys, { pointerEvents: 'none' });
  stage.dress(/** @type {HTMLElement} */ (hero.querySelector('.mark-clue')), { visibility: 'hidden' });
  stage.dress(squares, { cursor: 'pointer', touchAction: 'manipulation' });

  // What's under the wordmark goes down this many squares, or back up.
  /** @param {number} down */
  function room(down) {
    const below = [.../** @type {HTMLElement} */ (hero.parentElement).children].filter((el) => el !== hero);
    const tops = below.map((el) => el.getBoundingClientRect().top);
    hero.style.paddingBottom = down ? inSquares(down) : '';
    if (calm) return;
    below.forEach((el, i) => {
      const from = tops[i] - el.getBoundingClientRect().top;
      if (from) el.animate([{ translate: `0 ${from}px` }, { translate: '0 0' }], { duration: 600, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
    });
  }

  return {
    keys, frame,
    // With room for its other two rows, or for more if there's something beside it.
    /** @param {boolean} on @param {number} [down] */
    async fold(on, down = 2) {
      if (on) await settled();
      room(on ? down : 0);
      if (calm) await move(mark, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished;
      const moves = squares.map((sq, k) => {
        const row = Math.floor(k / 3), order = on ? [1, 0, 2][row] : [1, 2, 0][row];
        const [a, b] = on ? ['none', folded(k)] : [folded(k), 'none'];
        return move(sq, [{ transform: a }, { transform: b }], { ...ease, delay: calm ? 0 : order * 110, fill: 'both' });
      });
      await done(moves);
      if (calm) await move(mark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }).finished;
    },
  };
}
