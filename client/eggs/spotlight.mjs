// SPOTLIGHT: the lights go down, and a pool of light follows the pointer (or a
// finger) around the page. But the wordmark's tile gets out of it as they do, and
// goes off into the dark, over the page's squares, edge over edge. Found and held
// in the light for a moment, it takes a bow, one to each side, and is lit all the
// way home. If it isn't found, the lights come up on it, and it hurries back.

import { clamp, mix, pick, smooth } from './motion.mjs';
import { selector } from './page.mjs';

export const covers = true;

/** @typedef {[x: number, y: number]} XY */

// One square over: the corner it turns on, from its middle in halves of a square,
// and which way round.
/** @type {Record<string, { by: XY, on: XY, turn: number }>} */
const STEPS = {
  right: { by: [1, 0], on: [1, 1], turn: 1 },
  left: { by: [-1, 0], on: [-1, 1], turn: -1 },
  up: { by: [0, -1], on: [1, -1], turn: 1 },
  down: { by: [0, 1], on: [1, 1], turn: -1 },
};

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, squares, calm }) {
  const W = document.documentElement.clientWidth, H = innerHeight, R = Math.min(140, W * 0.28);
  const from = Math.max(0, squares.findIndex((s) => s.matches('.sel')));
  const box = squares[from].getBoundingClientRect(), c = squares[1].getBoundingClientRect().left - squares[0].getBoundingClientRect().left;
  /** @type {XY} */
  const home = [box.left + box.width / 2, box.top + box.height / 2];

  // Somewhere on the page's squares, well out of the light.
  /** @type {{ at: XY, i: number, k: number, far: number }[]} */
  const places = [];
  for (let k = 2; home[1] + k * c < H - c; k++) for (let i = -Math.floor((home[0] - c) / c); home[0] + i * c < W - c; i++) {
    places.push({ at: [home[0] + i * c, home[1] + k * c], i, k, far: Math.hypot(i, k) * c });
  }
  const far = Math.max(...places.map((p) => p.far)), hidden = pick(places.filter((p) => p.far >= Math.min(R * 2.4, far)));
  if (!hidden) return; // a screen with no room for any of this
  /** @type {string[]} */
  const out = [...Array(hidden.k).fill('down'), ...Array(Math.abs(hidden.i)).fill(hidden.i < 0 ? 'left' : 'right')];
  /** @type {Record<string, string>} */
  const back = { left: 'right', right: 'left', down: 'up' };
  const homeward = out.map((s) => back[s]).reverse();

  // The tile, as the wordmark has it.
  selector(squares)(from);
  const look = getComputedStyle(squares[from], '::before'), size = parseFloat(look.width);
  const tile = document.createElement('div');
  Object.assign(tile.style, {
    position: 'fixed', left: `${-size / 2}px`, top: `${-size / 2}px`, width: `${size}px`, height: `${size}px`, zIndex: '61', pointerEvents: 'none',
    background: look.backgroundColor, borderRadius: look.borderRadius, boxShadow: look.boxShadow,
  });
  /** @type {XY} */
  let at = home;
  // Turned this much on a point, given from its middle.
  const pose = (/** @type {XY} */ middle, /** @type {XY} */ on, /** @type {number} */ turned) => {
    const [px, py] = on, cos = Math.cos(turned), sin = Math.sin(turned);
    at = [middle[0] + px - px * cos + py * sin, middle[1] + py - px * sin - py * cos];
    tile.style.transform = `translate(${at[0]}px, ${at[1]}px) rotate(${turned}rad)`;
  };
  pose(home, [0, 0], 0);

  // The light, which is heavy, and takes a moment to get where it's pointed.
  const dark = document.createElement('div');
  Object.assign(dark.style, { position: 'fixed', inset: '0', zIndex: '60', pointerEvents: 'none' });
  const light = { x: home[0], y: home[1], r: R };
  let to = home, night = 0, hiding = false, found = false, held = 0, before = performance.now(), drawn = '';
  const lit = () => 1 - smooth((Math.hypot(light.x - at[0], light.y - at[1]) / light.r - 0.55) / 0.4);
  stage.follow((x, y) => { if (!found) to = [x, y]; });
  const shine = (/** @type {number} */ now) => {
    const dt = Math.min(0.05, (now - before) / 1000), k = calm ? 1 : 1 - Math.exp(-dt * 16);
    before = now;
    light.x += (to[0] - light.x) * k;
    light.y += (to[1] - light.y) * k;
    const css = `radial-gradient(circle at ${light.x.toFixed(1)}px ${light.y.toFixed(1)}px, transparent ${(light.r * 0.6).toFixed(1)}px, oklch(8% 0.01 250 / 0.92) ${light.r.toFixed(1)}px)`;
    if (css !== drawn) dark.style.background = drawn = css;
    dark.style.opacity = String(night);
    tile.style.opacity = String(mix(1, mix(0.13, 1, lit()), night)); // in the dark, only just there
    held = hiding && lit() > 0.9 ? held + dt : 0;
    found ||= held > 0.22; // not only passed over
  };
  // It's the wordmark's own till it goes, and once it's back.
  const loose = (/** @type {boolean} */ on) => { selector(squares)(on ? -1 : from); tile.style.visibility = on ? '' : 'hidden'; };
  loose(false);
  shine(before);
  stage.add([dark, tile]);
  stage.frames(shine);

  // Along these squares, off quickly and slower to a stop.
  /** @param {string[]} way @param {number} each  ms a square */
  const roll = async (way, each) => {
    const middles = [at];
    for (const s of way) { const [x, y] = middles[middles.length - 1]; middles.push([x + STEPS[s].by[0] * c, y + STEPS[s].by[1] * c]); }
    if (!calm) await stage.run(way.length * each, (t) => {
      const v = way.length * smooth(t / (way.length * each)), n = Math.min(way.length - 1, Math.floor(v)), { on, turn } = STEPS[way[n]];
      pose(middles[n], [on[0] * c / 2, on[1] * c / 2], turn * (v - n) * Math.PI / 2);
    });
    pose(middles[middles.length - 1], [0, 0], 0);
  };
  const hop = async () => {
    const start = at;
    if (!calm) await stage.run(300, (t) => pose([start[0], start[1] - Math.sin((t / 300) * Math.PI) * c * 0.45], [0, 0], 0));
  };
  // Over on one corner, down for a moment, and up.
  const bow = async (/** @type {number} */ side) => {
    const start = at, DOWN = 340, STAY = 420, UP = 300;
    await stage.run(DOWN + STAY + UP, (t) => {
      const v = smooth(t / DOWN) * (1 - smooth((t - DOWN - STAY) / UP));
      pose(start, [side * size / 2, size / 2], side * v * 0.62);
    });
  };
  const lights = async (/** @type {number} */ on, /** @type {number} */ ms) => {
    const r = light.r;
    await stage.run(ms, (t) => {
      const v = smooth(t / ms);
      if (on && !calm) light.r = mix(r, Math.hypot(W, H) * 1.8, v ** 2); // the pool opens over everything
      night = on ? 1 - (calm ? v : clamp((v - 0.6) / 0.4)) : v;
    });
  };

  const down = lights(0, 600);
  await stage.wait(420);
  loose(true);
  await Promise.all([down, roll(out, 62)]);
  tile.dataset.x = String(at[0]); tile.dataset.y = String(at[1]); // where it is, for test/eggs.mjs
  hiding = true;
  await stage.linger(5000, 3000, 20000, () => found);
  hiding = false;
  if (found) {
    to = at;
    await hop();
    await stage.wait(260);
    if (calm) await stage.wait(900);
    else { await bow(1); await stage.wait(120); await bow(-1); }
    await stage.wait(300);
    stage.frames(() => { to = at; }); // it's lit all the way
    await roll(homeward, 80);
    loose(false);
    await stage.wait(250);
    await lights(1, 1000);
  } else {
    await lights(1, 1000);
    await hop();
    await roll(homeward, 48);
    loose(false);
  }
}
