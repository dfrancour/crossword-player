// The board's size in the room it has: the grid as large as shows whole, or,
// where that would make its squares too small to pick (layout.css, --sq-fits),
// squares of --sq-min, and the board scrolls. Solved, it's a picture, and
// always shows whole.

/**
 * Returns the width it shows in, for what goes under it, and the least a square
 * should be.
 * @param {HTMLElement} board  in the scroller, which it's laid out in but doesn't stretch
 * @param {{ w: number, h: number }} grid
 */
export function fitBoard(board, { w, h }) {
  const view = /** @type {HTMLElement} */ (board.parentElement), s = getComputedStyle(view);
  const px = (/** @type {string} */ name) => parseFloat(s.getPropertyValue(name));
  // To the fraction of a pixel, which clientWidth isn't, less any scrollbars.
  const r = view.getBoundingClientRect();
  const W = r.width - (view.offsetWidth - view.clientWidth) - px('padding-left') - px('padding-right');
  const H = r.height - (view.offsetHeight - view.clientHeight) - px('padding-top') - px('padding-bottom');
  if (W <= 0 || H <= 0) return null;
  let width = Math.min(W, (H * w) / h);
  const least = !document.body.hasAttribute('data-results') && (width - 4 - (w - 1)) / w < px('--sq-fits');
  if (least) width = Math.max(width, w * px('--sq-min') + (w - 1) + 4);
  board.style.setProperty('--in', `${width - 4}px`);
  board.style.setProperty('--over', `${Math.max(0, (H - (width * h) / w) / 2)}px`);
  return { across: Math.min(width, W), least: px('--sq-fits') };
}
