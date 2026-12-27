// Where there's nothing to open: NOT FOUND on the wordmark's nine squares, and
// the yellow tile off its grid, wandering. It goes where you point it.
// On the page for paths that aren't anything (404.html) and, in the player,
// for a room that's gone (game.js).

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const REST = 2400; // ms between its moves

// signal: aborts once the page is left.
/** @param {HTMLElement} page @param {AbortSignal} [signal] */
export function lose(page, signal) {
  const tile = document.createElement('span');
  tile.className = 'stray';
  tile.setAttribute('aria-hidden', 'true');
  page.append(tile);
  const to = (/** @type {number} */ x, /** @type {number} */ y) => {
    const max = { x: page.clientWidth - tile.offsetWidth - 8, y: page.clientHeight - tile.offsetHeight - 8 };
    tile.style.translate = `${Math.round(Math.max(8, Math.min(max.x, x)))}px ${Math.round(Math.max(8, Math.min(max.y, y)))}px`;
    tile.style.rotate = `${(Math.random() * 24 - 12).toFixed(1)}deg`;
  };
  // Anywhere but over what there is to read and press.
  const wander = () => {
    const r = /** @type {Element} */ (page.querySelector('.lost-in')).getBoundingClientRect(), p = page.getBoundingClientRect(), s = tile.offsetWidth;
    for (let i = 0; i < 20; i++) {
      const x = Math.random() * (page.clientWidth - s), y = Math.random() * (page.clientHeight - s);
      const over = x + s > r.left - p.left - 8 && x < r.right - p.left + 8 && y + s > r.top - p.top - 8 && y < r.bottom - p.top + 8;
      if (!over) return to(x, y);
    }
  };
  const word = /** @type {Element} */ (page.querySelector('.wordmark')).getBoundingClientRect(), p = page.getBoundingClientRect();
  to(word.right - p.left + 14, word.bottom - p.top + 26);
  let timer = calm.matches ? 0 : setInterval(wander, REST);
  signal?.addEventListener('abort', () => { clearInterval(timer); timer = 0; });
  page.addEventListener('pointerdown', (e) => {
    if (/** @type {Element} */ (e.target).closest('a, button')) return;
    to(e.clientX - p.left - tile.offsetWidth / 2, e.clientY - p.top - tile.offsetHeight / 2);
    if (timer) { clearInterval(timer); timer = setInterval(wander, REST); }
  });
}

/** @type {HTMLElement | null} */
const here = document.querySelector('.lost[data-now]');
if (here) lose(here);
