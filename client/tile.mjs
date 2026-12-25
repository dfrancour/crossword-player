// The player's own square: a yellow tile that slides from square to square,
// over the squares and under their letters (style.css, .tile). It's on the
// board, and in an acrostic on its row and on the answer over the board too.

/** @param {HTMLElement} on what holds the squares */
export function createTile(on) {
  const el = document.createElement('div');
  el.className = 'tile';
  on.append(el);
  let at = '';
  return {
    el,
    // To the square so many across and down. The same one again touches nothing.
    /** @param {number} x @param {number} y */
    to(x, y) {
      if (at === (at = `${x} ${y}`)) return;
      el.style.setProperty('--x', String(x));
      el.style.setProperty('--y', String(y));
    },
  };
}
