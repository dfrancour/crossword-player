// The page's side of the canvas over the board (fx-paint.mjs): what its
// squares look like now, sent as they change so their faces are drawn before
// they're wanted, and which moment to play. It plays in a worker, so nothing
// the page does holds it up; in a browser that can't, or before the worker is
// up, the same drawing runs here. The finale is on a canvas of its own, over the
// whole page (over).

import { COLORS } from '../core/players.mjs';
import { createPainter } from './fx-paint.mjs';

/**
 * @import { Look } from './board.mjs'
 * @import { Cur, Face, Grid, Message, Moments, Playing } from './fx-paint.mjs'
 * One to play: from now, unless it says when.
 * @typedef {{ [K in keyof Moments]: { k: K, t0?: number } & Moments[K] }[keyof Moments]} Scene
 * What the squares look like, in those colors (board.mjs, faces).
 * @typedef {(colors: Look) => { cur: Cur, cells: Face[] }} Source
 */

/** @type {Record<string, string>} */
const TOKENS = {
  bg: 'bg', line: 'grid-line', block: 'block', onBlock: 'on-block', cell: 'cell', wall: 'wall', word: 'word', linked: 'linked', sel: 'sel', selInk: 'sel-ink',
  ink: 'ink', num: 'num', numSoft: 'num-soft', wrong: 'wrong', right: 'right', circle: 'circle', muted: 'muted',
  playerInk: 'player-ink', edge: 'edge', nobody: 'nobody', pauseBack: 'pause-back', pauseGround: 'pause-ground', pauserTint: 'pauser-tint',
};
const MAX_SIDE = 4096; // device pixels a side: past it, drawn smaller
const MAX_PAGE = 9e6;  // and for a canvas over the whole page, in all

// signal: aborts once the page is left.
/** @param {HTMLElement} board @param {AbortSignal} signal */
export function createFx(board, signal) {
  const sheet = () => {
    const c = Object.assign(document.createElement('canvas'), { className: 'fx' });
    c.setAttribute('aria-hidden', 'true');
    board.append(c);
    return c;
  };
  const canvas = sheet();

  /** @type {((m: Message) => void) | null} */
  let post = null;            // how to reach whoever draws
  /** @type {HTMLCanvasElement | null} */
  let standin = null;         // a canvas drawn on here till the worker's is
  /** @type {Playing | null} */
  let last = null;            // the scene that's up
  /** @type {Grid | null} */
  let grid = null;
  /** @type {Record<string, string>} */
  let look = {};
  /** @type {Look['colors']} */
  let colors = new Map();     // both empty till they're read
  let lookDue = true;
  /** @type {string[]} */
  let sent = [];
  let resend = true;
  const now = () => performance.timeOrigin + performance.now();

  const onPage = (/** @type {HTMLCanvasElement} */ on) => createPainter(on, (width, height) => Object.assign(document.createElement('canvas'), { width, height }), (f) => requestAnimationFrame(f));
  // Drawn here, if a moment comes before there's a worker to draw it.
  const here = (/** @type {HTMLCanvasElement} */ on) => {
    const painter = onPage(on);
    post = (m) => painter.take(m);
    place();
    document.fonts.ready.then(() => painter.fresh());
  };
  const starting = () => { if (!post) here(worker ? standin = sheet() : canvas); };
  /** @type {Worker | null} */
  let worker = null;
  let up = false;             // whether it is
  if ('transferControlToOffscreen' in canvas && 'Worker' in window) {
    try {
      const it = worker = new Worker('/static/fx-worker.mjs', { type: 'module' });
      // One that never comes up is done without. One that's up draws on.
      it.onerror = (e) => { if (!up) { e.preventDefault(); worker = null; } };
      // It says when it's up, and takes over from here, with the same picture.
      it.onmessage = () => {
        up = true;
        const off = canvas.transferControlToOffscreen(), was = standin;
        it.postMessage({ canvas: off }, [off]);
        const reach = post = (/** @type {Message} */ m) => it.postMessage(m);
        resend = true;
        flush();
        if (last) reach({ scene: last });
        standin = null;
        if (was) setTimeout(() => was.remove(), 200);
      };
    } catch { worker = null; }
  }
  const send = (/** @type {Message} */ m) => { if (!post) { starting(); flush(); } post?.(m); };

  /** @type {Look['mix']} */
  const mix = (a, part, b, space = 'oklab') => `color-mix(in ${space}, ${a} ${part}, ${b})`;
  function readLook() {
    lookDue = false;
    const s = getComputedStyle(document.body), of = (/** @type {string} */ k) => s.getPropertyValue(`--${k}`).trim();
    look = Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, of(v)]));
    look.pauseShade = of('pause-shade');
    look.shadow = 'oklch(18% 0.008 220 / 0.3)';
    look.rim = look.edge === look.block ? look.bg : mix(look.wall, '85%', look.cell); // round a black square off the board: on a dark page it's all there is to see
    look.mark = mix(look.right, '55%', 'transparent');
    colors = new Map(COLORS.map((c, i) => [c, { c: of(`p${i}`), t: of(`p${i}-tint`) }]));
    resend = true;
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { lookDue = true; due(); }, { signal });
  signal.addEventListener('abort', () => worker?.terminate());
  const color = (/** @type {string | null | undefined} */ c) => (c ? colors.get(c)?.c ?? c : look.muted);
  // What a square is washed with: a color's tint.
  const tint = (/** @type {string | null | undefined} */ c) => { if (!colors.size) readLook(); return colors.get(c ?? '')?.t ?? color(c); };

  // On whole device pixels, so it isn't drawn between them.
  let off = [0, 0];
  const place = () => {
    if (grid) for (const c of [canvas, standin]) if (c) Object.assign(c.style, { left: `${off[0] - 2}px`, top: `${off[1] - 2}px`, width: `${grid.W / grid.dpr}px`, height: `${grid.H / grid.dpr}px` });
  };

  // Where every square is, in device pixels as the browser draws them, on a
  // canvas of the board's size, and where that is on the page. most: device
  // pixels to a pixel, at most.
  function layOut(most = Infinity) {
    const w = +document.documentElement.style.getPropertyValue('--w'), h = +document.documentElement.style.getPropertyValue('--h');
    // As it's laid out: it can be on its way in, and smaller.
    const seen = board.getBoundingClientRect(), s = getComputedStyle(board), width = parseFloat(s.width), height = parseFloat(s.height);
    if (!width || !w || !h) return null;
    const r = { width, height, left: seen.left + (seen.width - width) / 2, top: seen.top + (seen.height - height) / 2 };
    const dpr = Math.min(most, devicePixelRatio, MAX_SIDE / Math.max(r.width, r.height)), X = r.left * dpr, Y = r.top * dpr;
    const sq = (r.width - 4 - (w - 1)) / w, at = (/** @type {number} */ o, /** @type {number} */ i) => Math.round(o + (2 + i * (sq + 1)) * dpr) - Math.round(o);
    if (sq * dpr < 1) return null; // no room yet
    const side = (/** @type {number} */ o, /** @type {number} */ i) => Math.round(o + (2 + i * (sq + 1) + sq) * dpr) - Math.round(o) - at(o, i);
    const ws = Array.from({ length: w }, (_, i) => side(X, i)), hs = Array.from({ length: h }, (_, i) => side(Y, i));
    const next = {
      w, h, dpr, d: Math.max(1, Math.round(dpr)), sq1: ((r.width - 4) / w) * dpr, pitch: sq + 1,
      ws, hs, most: Math.max(...ws, ...hs),
      xs: Array.from({ length: w }, (_, i) => at(X, i)), ys: Array.from({ length: h }, (_, i) => at(Y, i)),
      W: Math.round(X + r.width * dpr) - Math.round(X), H: Math.round(Y + r.height * dpr) - Math.round(Y),
    };
    return { next, X, Y };
  }
  function measure() {
    const laid = layOut();
    if (!laid || JSON.stringify(laid.next) === JSON.stringify(grid)) return;
    const { next, X, Y } = laid, { dpr } = next;
    grid = next;
    off = [(Math.round(X) - X) / dpr, (Math.round(Y) - Y) / dpr];
    place();
    resend = true;
  }
  new ResizeObserver(() => { measure(); due(); }).observe(board);

  // What the squares look like now: source() gives a description of each.
  /** @type {Source | null} */
  let source = null;
  let waiting = 0;
  const due = () => { waiting ||= (window.requestIdleCallback ?? setTimeout)(() => { waiting = 0; flush(); }, { timeout: 500 }); };
  function flush() {
    if (!source || !grid || !post) return;
    if (lookDue) readLook();
    const { cur, cells } = source({ look, color, colors, mix });
    const all = resend;
    /** @type {[i: number, face: Face][]} */
    const out = [];
    cells.forEach((q, i) => {
      const key = JSON.stringify(q);
      if (all || sent[i] !== key) { sent[i] = key; out.push([i, q]); }
    });
    resend = false;
    post({ ...(all ? { grid, look } : null), cur, cells: out });
  }
  /** @type {Animation[]} */
  let fading = [];
  const shown = () => { for (const a of fading) a.cancel(); fading = []; };
  const clear = () => { last = null; send({ clear: true }); };
  const play = (/** @type {Scene} */ scene) => {
    shown();
    measure(); // it can have moved since, if not changed size
    starting();
    flush();
    send({ scene: last = { t0: now(), ...scene } });
  };

  // A scene over the whole page, on a canvas in host. Returns what takes it away,
  // slowly unless it's over; null if there's no board to see.
  /** @param {HTMLElement} host @param {Omit<Playing<'finale'>, 'k' | 't0'>} scene */
  function over(host, scene) {
    const { innerWidth: w, innerHeight: h } = window;
    const laid = source && layOut(Math.min(Math.sqrt(MAX_PAGE / (w * h)), MAX_SIDE / Math.max(w, h)));
    if (!laid || !source) return null;
    if (lookDue) readLook();
    const x = Math.round(laid.X), y = Math.round(laid.Y), { dpr, xs, ys, W, H } = laid.next;
    const on = document.createElement('canvas');
    host.replaceChildren(on);
    /** @type {(m: Message) => void} */
    let tell;
    if (worker && up) {
      const it = worker, page = on.transferControlToOffscreen();
      it.postMessage({ page }, [page]);
      tell = (m) => it.postMessage({ over: m });
    } else {
      const painter = onPage(on);
      tell = (m) => painter.take(m);
    }
    const { cur, cells } = source({ look, color, colors, mix });
    tell({
      grid: { ...laid.next, xs: xs.map((v) => v + x), ys: ys.map((v) => v + y), W: Math.round(w * dpr), H: Math.round(h * dpr), board: { x, y, w: W, h: H } },
      look, cur, cells: cells.map((q, i) => [i, q]), scene: { k: 'finale', t0: now(), ...scene },
    });
    const gone = () => { tell({ clear: true }); on.remove(); };
    return (/** @type {boolean} */ done) => { if (done) gone(); else on.animate({ opacity: [1, 0] }, { duration: 160, fill: 'forwards' }).finished.then(gone, gone); };
  }

  return {
    over,
    /** @param {Source} f */
    faces(f) { source = f; due(); },
    // The squares have changed: at once if they're being drawn, or when there's time.
    changed: () => (board.classList.contains('dealing') ? flush() : due()),
    theme() { lookDue = true; due(); },
    tint,
    play,
    retime: (/** @type {number} */ t0) => { if (last) last = { ...last, t0 }; send({ t0 }); },
    /** @type {(x: number, y: number, c: string | null, reach: number, calm: boolean) => void} */
    // The backs can be the tint of whoever paused: their own press is what's between them.
    ripple: (x, y, c, reach, calm) => { const t = tint(c); send({ ripple: { x, y, color: t === look.pauserTint ? look.pauseGround : t, reach, calm, at: now() } }); },
    clear() { shown(); clear(); },
    // What's drawn goes off the squares under it, all as one picture, which is far
    // less work than each square's own. It stays unseen till there's more to play,
    // as it's cleared a little after it's asked to be.
    /** @param {number} ms */
    fade(ms) {
      shown();
      fading = [canvas, standin].flatMap((c) => (c ? [c.animate({ opacity: [1, 0] }, { duration: ms, easing: 'ease', fill: 'forwards' })] : []));
      fading[0].finished.then(clear, () => {}); // cut short by another moment, which draws over it
    },
  };
}
