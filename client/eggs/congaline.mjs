// CONGALINE: the letters step out of their squares as tiles and dance off
// in a line after the pointer (or a finger), each in the steps of the one
// ahead; left alone, the leader takes them round the screen in a figure
// eight. Then they file back into their squares.

import { done, spring } from './motion.mjs';

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, letters, calm }) {
  if (calm) {
    await done(letters.map((b, i) => b.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 700, delay: i * 110, easing: 'ease-in-out' })));
    return;
  }
  const s = squares[0].offsetWidth;
  const gap = squares[1].offsetLeft - squares[0].offsetLeft; // in a line, as in the squares
  const font = getComputedStyle(mark);
  const centre = (/** @type {Element} */ el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const tiles = letters.map((b, i) => {
    const el = document.createElement('div');
    el.textContent = b.textContent;
    Object.assign(el.style, {
      position: 'fixed', left: '0', top: '0', width: `${s}px`, height: `${s}px`, boxSizing: 'border-box',
      display: 'grid', placeItems: 'center', paddingTop: `${s * 0.12}px`,
      font: `${font.fontWeight} ${font.fontSize} / 1 ${font.fontFamily}`, color: 'var(--fill-ink)',
      background: 'var(--fill)', borderRadius: `${s * 0.16}px`, boxShadow: 'var(--shadow)',
      pointerEvents: 'none', zIndex: String(60 - i), willChange: 'transform',
    });
    return { el, ...centre(squares[i]) };
  });
  // The leader's footsteps, newest first, starting with the squares themselves.
  const path = tiles.map(({ x, y }) => ({ x, y }));
  const along = (/** @type {number} */ d) => {
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (d <= len) return { x: a.x + ((b.x - a.x) * d) / (len || 1), y: a.y + ((b.y - a.y) * d) / (len || 1) };
      d -= len;
    }
    return path[path.length - 1];
  };
  let px = 0, py = 0, moved = -Infinity;
  /** @param {{ el: HTMLElement, x: number, y: number }} tile @param {number} i @param {number} t */
  const place = ({ el, x, y }, i, t) => {
    const beat = t * 2.2 * 2 * Math.PI - i * 0.7; // the line sways in time, back to front
    const shrink = 1 - 0.16 * Math.min(1, t / 0.3);
    el.style.transform = `translate(${x - s / 2}px, ${y - s / 2}px) rotate(${Math.sin(beat) * 9}deg) translateY(${-Math.abs(Math.sin(beat)) * s * 0.1}px) scale(${shrink})`;
  };
  stage.follow((x, y) => { px = x; py = y; moved = performance.now(); });
  tiles.forEach((tile, i) => { place(tile, i, 0); stage.add(tile.el); });
  stage.dress(letters, { visibility: 'hidden' });
  let last = performance.now();
  await stage.run(5500, (ms, now) => {
    const dt = Math.min(0.05, (now - last) / 1000), t = ms / 1000;
    last = now;
    const v = visualViewport ?? { width: innerWidth, height: innerHeight, offsetLeft: 0, offsetTop: 0 };
    let tx = px, ty = py;
    if (now - moved > 1500) {
      tx = v.offsetLeft + v.width / 2 + Math.min(v.width * 0.36, 320) * Math.sin(t * 1.1);
      ty = v.offsetTop + v.height * 0.45 + Math.min(v.height * 0.22, 150) * Math.sin(t * 2.2);
    }
    tx = Math.max(v.offsetLeft + s, Math.min(v.offsetLeft + v.width - s, tx));
    ty = Math.max(v.offsetTop + s, Math.min(v.offsetTop + v.height - s, ty));
    const lead = path[0], k = 1 - Math.exp(-dt * 6);
    const next = { x: lead.x + (tx - lead.x) * k, y: lead.y + (ty - lead.y) * k };
    if (Math.hypot(next.x - lead.x, next.y - lead.y) > 0.5) path.unshift(next);
    let run = 0; // forget footsteps no one will tread
    for (let j = 1; j < path.length; j++) {
      run += Math.hypot(path[j].x - path[j - 1].x, path[j].y - path[j - 1].y);
      if (run > gap * tiles.length) { path.length = j + 1; break; }
    }
    tiles.forEach((tile, i) => { Object.assign(tile, along(i * gap)); place(tile, i, t); });
  });
  // Back to their squares, leader first.
  await done(tiles.map(({ el }, i) => {
    const { x, y } = centre(squares[i]);
    return el.animate([
      { transform: el.style.transform, boxShadow: getComputedStyle(el).boxShadow },
      { transform: `translate(${x - s / 2}px, ${y - s / 2}px)`, boxShadow: 'none' },
    ], { duration: 800, delay: i * 70, easing: spring(), fill: 'forwards' });
  }));
}
