// FIREFLIES: dusk. The lights go down and fireflies drift about the page,
// each lighting what's around it when it glows, in its own yellow-green.

import { done, rand } from './motion.mjs';

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, calm }) {
  const W = innerWidth, H = innerHeight;
  const dark = document.createElement('div');
  Object.assign(dark.style, { position: 'fixed', inset: '0', zIndex: '60', pointerEvents: 'none', background: 'oklch(10% 0.02 250 / 0.88)' });
  dark.style.maskComposite = 'intersect';
  dark.style.webkitMaskComposite = 'source-in';
  const swarm = document.createElement('div');
  Object.assign(swarm.style, { position: 'fixed', inset: '0', zIndex: '61', pointerEvents: 'none' });
  const n = Math.round(Math.max(8, Math.min(16, (W * H) / 60000)));
  const flies = Array.from({ length: n }, () => {
    const el = document.createElement('div');
    Object.assign(el.style, {
      position: 'absolute', left: '0', top: '0', width: '6px', height: '6px', margin: '-3px', borderRadius: '50%', opacity: '0',
      background: 'oklch(95% 0.17 112)',
      boxShadow: '0 0 6px 2px oklch(90% 0.2 115 / 0.9), 0 0 20px 7px oklch(86% 0.2 118 / 0.4)',
    });
    return { el, halo: document.createElement('div'), x: rand(0.08, 0.92) * W, y: rand(0.15, 0.95) * H, a: rand(0, 2 * Math.PI), speed: calm ? 0 : rand(14, 34), period: rand(1.8, 3.4), phase: rand(0, 2 * Math.PI) };
  });
  // The light each one throws. The dark opens around it too, but on its own that
  // only shows the page, gray.
  const R = 170;
  for (const f of flies) {
    Object.assign(f.halo.style, {
      position: 'absolute', left: '0', top: '0', width: `${2 * R}px`, height: `${2 * R}px`, margin: `${-R}px`, opacity: '0', willChange: 'transform, opacity',
      background: 'radial-gradient(closest-side, oklch(88% 0.2 115 / 0.3), oklch(86% 0.2 116 / 0.18) 30%, oklch(84% 0.19 118 / 0.06) 62%, oklch(84% 0.19 118 / 0))',
    });
  }
  swarm.append(...flies.map((f) => f.halo), ...flies.map((f) => f.el));
  stage.add([dark, swarm]);
  const show = (/** @type {boolean} */ on, /** @type {number} */ ms) => done([dark, swarm].map((el) => el.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: ms, fill: 'forwards' })));
  const start = performance.now();
  let last = start;
  stage.frames((now) => {
    const dt = Math.min(0.05, (now - last) / 1000), t = (now - start) / 1000;
    last = now;
    const holes = flies.map((f) => {
      f.a += rand(-1, 1) * dt * 3;
      f.x += Math.cos(f.a) * f.speed * dt;
      f.y += Math.sin(f.a) * f.speed * dt - (f.speed ? 5 * dt : 0); // drifting up, a little
      if (f.x < 16 || f.x > W - 16) f.a = Math.PI - f.a;
      if (f.y < 16 || f.y > H - 16) f.a = -f.a;
      f.x = Math.max(16, Math.min(W - 16, f.x));
      f.y = Math.max(16, Math.min(H - 16, f.y));
      const glow = Math.max(0, Math.sin((t * 2 * Math.PI) / f.period + f.phase)) ** 2;
      f.el.style.transform = `translate(${f.x}px, ${f.y}px) scale(${0.6 + 0.5 * glow})`;
      f.el.style.opacity = String(0.08 + 0.92 * glow);
      f.halo.style.transform = `translate(${f.x}px, ${f.y}px) scale(${0.7 + 0.3 * glow})`;
      f.halo.style.opacity = String(glow);
      return `radial-gradient(circle ${70 + 50 * glow}px at ${f.x}px ${f.y}px, rgb(0 0 0 / ${1 - 0.8 * glow}), #000)`;
    });
    dark.style.maskImage = dark.style.webkitMaskImage = holes.join(', ');
  });
  await show(true, 900);
  await stage.wait(5200);
  await show(false, 1000);
}
