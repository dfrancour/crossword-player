// SHATTERED: the page cracks like glass from the wordmark, falls out in
// shards, and flies back together. Each shard is a copy of the page cut to
// its shape; the page itself hides behind them until they're back.

import { done, rand } from './motion.mjs';
import { stylesheet } from './page.mjs';

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, page, calm }) {
  await stylesheet('shattered');
  const W = innerWidth, H = innerHeight;
  const hit = mark.getBoundingClientRect();
  const P = { x: hit.left + hit.width / 2, y: hit.top + hit.height / 2 };
  const reach = Math.hypot(W, H) * 1.5;
  const rays = 7, start = rand(0, 2 * Math.PI);
  const angles = Array.from({ length: rays }, (_, i) => start + ((i + rand(-0.3, 0.3)) * 2 * Math.PI) / rays);
  const rings = [0, rand(70, 110), Math.hypot(W, H) * rand(0.25, 0.35), reach];
  const pts = angles.map((a) => rings.map((r, k) => {
    const len = k === 0 || k === rings.length - 1 ? r : r * rand(0.8, 1.2);
    return { x: P.x + len * Math.cos(a), y: P.y + len * Math.sin(a) };
  }));
  const ink = getComputedStyle(document.body).color;
  const svgNS = 'http://www.w3.org/2000/svg';
  const cracks = document.createElementNS(svgNS, 'svg');
  cracks.setAttribute('width', String(W));
  cracks.setAttribute('height', String(H));
  Object.assign(cracks.style, { position: 'fixed', left: '0', top: '0', zIndex: '71', pointerEvents: 'none', overflow: 'visible' });
  /** @type {SVGElement[]} */
  const lines = [];
  /** @param {{ x: number, y: number }[]} points */
  const crack = (points) => {
    const l = document.createElementNS(svgNS, 'polyline');
    l.setAttribute('points', points.map(({ x, y }) => `${x},${y}`).join(' '));
    l.setAttribute('pathLength', '1');
    Object.assign(l.style, { fill: 'none', stroke: `color-mix(in srgb, ${ink} 55%, transparent)`, strokeWidth: '1.25', strokeDasharray: '1', strokeDashoffset: calm ? '0' : '1' });
    cracks.append(l);
    lines.push(l);
  };
  pts.forEach((ray) => crack(ray));
  for (let k = 1; k < rings.length - 1; k++) crack([...pts.map((ray) => ray[k]), pts[0][k]]);
  stage.add(cracks);
  const draw = () => done(lines.map((l, i) => l.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: i < rays ? 260 : 200, delay: i < rays ? 0 : 160, easing: 'ease-out', fill: 'forwards' })));
  if (calm) {
    await cracks.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }).finished;
    await stage.wait(1400);
    await cracks.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished;
    return;
  }
  const r = page.getBoundingClientRect();
  const pane = document.createElement('div');
  pane.inert = true;
  pane.setAttribute('aria-hidden', 'true');
  Object.assign(pane.style, { position: 'fixed', inset: '0', zIndex: '70', pointerEvents: 'none' });
  // Where the shards were: the dark behind the glass.
  const hole = document.createElement('div');
  Object.assign(hole.style, { position: 'absolute', inset: '0', background: 'oklch(10% 0.01 250 / 0.3)', opacity: '0' });
  pane.append(hole);
  const bg = getComputedStyle(document.body).backgroundColor;
  const shards = [];
  for (let i = 0; i < rays; i++) {
    const a = pts[i], b = pts[(i + 1) % rays];
    for (let k = 0; k < rings.length - 1; k++) {
      const poly = [a[k], a[k + 1], b[k + 1], b[k]];
      const c = { x: poly.reduce((s, p) => s + p.x, 0) / 4, y: poly.reduce((s, p) => s + p.y, 0) / 4 };
      const el = /** @type {HTMLElement} */ (page.cloneNode(true));
      el.classList.add('shard');
      Object.assign(el.style, {
        position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
        margin: '0', background: bg, minHeight: '0',
        clipPath: `polygon(${poly.map((p) => `${p.x - r.left}px ${p.y - r.top}px`).join(', ')})`,
        transformOrigin: `${c.x - r.left}px ${c.y - r.top}px`,
      });
      pane.append(el);
      // Only what shows on screen falls; the rest of the page waits hidden.
      shards.push({ el, c: { x: Math.max(0, Math.min(W, c.x)), y: Math.max(0, Math.min(H, c.y)) } });
    }
  }
  stage.add(pane);
  // All but the field that takes the keys: hidden, it would lose focus.
  stage.dress(/** @type {HTMLElement} */ (mark.querySelector('.wordmark-keys')), { visibility: 'visible' });
  stage.dress(page, { visibility: 'hidden' });
  await draw();
  await stage.wait(350);
  hole.animate([{ opacity: 0 }, { opacity: 1, offset: 0.15 }, { opacity: 1, offset: 0.75 }, { opacity: 0 }], { duration: 3000 });
  cracks.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, fill: 'forwards' });
  await done(shards.map(({ el, c }) => {
    const out = Math.atan2(c.y - P.y, c.x - P.x);
    const fallen = `translate(${Math.cos(out) * rand(20, 80)}px, ${H - c.y + rand(120, 300)}px) rotate(${rand(-50, 50)}deg)`;
    return el.animate([
      { transform: 'none', easing: 'cubic-bezier(0.55, 0, 1, 0.45)' },
      { transform: fallen, offset: 0.4 },
      { transform: fallen, offset: 0.58, easing: 'cubic-bezier(0.15, 0.85, 0.3, 1)' },
      { transform: 'none' },
    ], { duration: 2600, delay: Math.hypot(c.x - P.x, c.y - P.y) * 0.25 + rand(0, 120) });
  }));
}
