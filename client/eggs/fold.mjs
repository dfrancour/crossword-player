// The wordmark folded into three by three, for the words that are played on it.

import { done, spring } from './motion.mjs';

// In squares, not pixels: a phone may be turned meanwhile.
export const inSquares = (/** @type {number} */ n) => `calc(${n} * var(--sq))`;

// With its first row's place, and its columns from this one on. The keys' field
// lies over the first row, and past it, so while it's folded a press goes to the
// squares.
/** @param {import('./stage.mjs').Scene} scene @param {number} from */
export function folding({ stage, mark, squares, calm }, from) {
  const keys = /** @type {HTMLInputElement} */ (mark.querySelector('.wordmark-keys'));
  const look = getComputedStyle(mark);
  const edge = parseFloat(look.borderTopWidth);
  const folded = (/** @type {number} */ k) => `translate(${inSquares(from + (k % 3) - k)}, ${inSquares(Math.floor(k / 3))})`;
  const frame = document.createElement('div');
  const side = `calc(3 * var(--sq) - 1px + ${2 * edge}px)`;
  Object.assign(frame.style, {
    position: 'absolute', zIndex: '0', boxSizing: 'border-box', opacity: '0',
    left: `calc(${from} * var(--sq) - ${edge}px)`, top: `${-edge}px`, width: side, height: side,
    background: look.backgroundColor, border: `${edge}px solid ${look.borderTopColor}`,
  });
  const bare = { backgroundColor: 'transparent', borderColor: 'transparent' };
  const dressed = { backgroundColor: look.backgroundColor, borderColor: look.borderTopColor };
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
  });
  stage.dress(mark, { zIndex: '20', overflow: 'visible' });
  stage.add(frame, mark);
  stage.dress(keys, { pointerEvents: 'none' });
  stage.dress(/** @type {HTMLElement} */ (mark.parentElement?.querySelector('.mark-clue')), { visibility: 'hidden' });
  stage.dress(squares, { cursor: 'pointer', touchAction: 'manipulation' });
  return {
    keys, frame,
    /** @param {boolean} on */
    async fold(on) {
      if (calm) await move(mark, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished;
      const moves = squares.map((sq, k) => {
        const row = Math.floor(k / 3), order = on ? [1, 0, 2][row] : [1, 2, 0][row];
        const [a, b] = on ? ['none', folded(k)] : [folded(k), 'none'];
        return move(sq, [{ transform: a }, { transform: b }], { ...ease, delay: calm ? 0 : order * 110, fill: 'both' });
      });
      move(mark, [on ? dressed : bare, on ? bare : dressed], { duration: calm ? 0 : 250, fill: 'forwards' });
      move(frame, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: calm ? 0 : 300, delay: on && !calm ? 350 : 0, fill: 'forwards' });
      await done(moves);
      if (calm) await move(mark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }).finished;
    },
  };
}
