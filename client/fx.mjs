// @ts-nocheck: not typed yet (tsconfig.client.json)
// The page's side of the canvas over the board (fx-paint.mjs): what its
// squares look like now, sent as they change so their faces are drawn before
// they're wanted, and which moment to play. It plays in a worker, so nothing
// the page does holds it up; in a browser that can't, or before the worker is
// up, the same drawing runs here.

import { COLORS } from '../core/room.mjs';
import { createPainter } from './fx-paint.mjs';

const TOKENS = {
  bg: 'bg', line: 'grid-line', block: 'block', onBlock: 'on-block', cell: 'cell', wall: 'wall', word: 'word', linked: 'linked', sel: 'sel', selInk: 'sel-ink',
  ink: 'ink', num: 'num', numSoft: 'num-soft', wrong: 'wrong', right: 'right', circle: 'circle', accent: 'accent', muted: 'muted',
  playerInk: 'player-ink', pauseBack: 'pause-back', pauseGround: 'pause-ground', pauseLine: 'pause-line',
};
const MAX_SIDE = 4096; // device pixels a side: past it, drawn smaller

// signal: aborts once the page is left.
export function createFx(board, signal) {
  const sheet = () => {
    const c = Object.assign(document.createElement('canvas'), { className: 'fx' });
    c.setAttribute('aria-hidden', 'true');
    board.append(c);
    return c;
  };
  const canvas = sheet();

  let post = null;            // how to reach whoever draws
  let standin = null;         // a canvas drawn on here till the worker's is
  let last = null;            // the scene that's up
  let grid = null, look = null, colors = null, lookDue = true;
  let sent = [], resend = true;
  const now = () => performance.timeOrigin + performance.now();

  // Drawn here, if a moment comes before there's a worker to draw it.
  const here = (on) => {
    const painter = createPainter(on, (width, height) => Object.assign(document.createElement('canvas'), { width, height }), (f) => requestAnimationFrame(f));
    post = (m) => painter.take(m);
    place();
    document.fonts.ready.then(() => painter.fresh());
  };
  const starting = () => { if (!post) here(worker ? standin = sheet() : canvas); };
  let worker = null;
  if (canvas.transferControlToOffscreen && window.Worker) {
    try {
      worker = new Worker('/static/fx-worker.mjs', { type: 'module' });
      let up = false;
      // One that never comes up is done without. One that's up draws on.
      worker.onerror = (e) => { if (!up) { e.preventDefault(); worker = null; } };
      // It says when it's up, and takes over from here, with the same picture.
      worker.onmessage = () => {
        up = true;
        const off = canvas.transferControlToOffscreen(), was = standin;
        worker.postMessage({ canvas: off }, [off]);
        post = (m) => worker.postMessage(m);
        resend = true;
        flush();
        if (last) post({ scene: last });
        standin = null;
        if (was) setTimeout(() => was.remove(), 200);
      };
    } catch { worker = null; }
  }
  const send = (m) => { if (!post) { starting(); flush(); } post(m); };

  const mix = (a, part, b, space = 'oklab') => `color-mix(in ${space}, ${a} ${part}, ${b})`;
  function readLook() {
    lookDue = false;
    const s = getComputedStyle(document.documentElement), of = (k) => s.getPropertyValue(`--${k}`).trim();
    look = Object.fromEntries(Object.entries(TOKENS).map(([k, v]) => [k, of(v)]));
    look.pauseShade = of('pause-shade');
    look.shadow = 'oklch(18% 0.008 220 / 0.3)';
    look.backLine = mix(look.accent, '12%', 'transparent');
    look.mark = mix(look.right, '55%', 'transparent');
    colors = new Map(COLORS.map((c, i) => [c, { c: of(`p${i}`), t: of(`p${i}-tint`) }]));
    resend = true;
  }
  matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { lookDue = true; due(); }, { signal });
  signal.addEventListener('abort', () => worker?.terminate());
  const color = (c) => (c ? colors.get(c)?.c ?? c : look.muted);
  // What a square is washed with: a color's tint.
  const tint = (c) => { if (!colors) readLook(); return colors.get(c)?.t ?? color(c); };

  // On whole device pixels, so it isn't drawn between them.
  let off = [0, 0];
  const place = () => {
    if (grid) for (const c of [canvas, standin]) if (c) Object.assign(c.style, { left: `${off[0] - 2}px`, top: `${off[1] - 2}px`, width: `${grid.W / grid.dpr}px`, height: `${grid.H / grid.dpr}px` });
  };

  // Where every square is, in device pixels as the browser draws them.
  function measure() {
    const w = +document.documentElement.style.getPropertyValue('--w'), h = +document.documentElement.style.getPropertyValue('--h');
    // As it's laid out: it can be on its way in, and smaller.
    const seen = board.getBoundingClientRect(), s = getComputedStyle(board), width = parseFloat(s.width), height = parseFloat(s.height);
    if (!width || !w || !h) return;
    const r = { width, height, left: seen.left + (seen.width - width) / 2, top: seen.top + (seen.height - height) / 2 };
    const dpr = Math.min(devicePixelRatio, MAX_SIDE / Math.max(r.width, r.height)), X = r.left * dpr, Y = r.top * dpr;
    const sq = (r.width - 4 - (w - 1)) / w, at = (o, i) => Math.round(o + (2 + i * (sq + 1)) * dpr) - Math.round(o);
    if (sq * dpr < 1) return; // no room yet
    const side = (o, i) => Math.round(o + (2 + i * (sq + 1) + sq) * dpr) - Math.round(o) - at(o, i);
    const ws = Array.from({ length: w }, (_, i) => side(X, i)), hs = Array.from({ length: h }, (_, i) => side(Y, i));
    const next = {
      w, h, dpr, d: Math.max(1, Math.round(dpr)), sq1: ((r.width - 4) / w) * dpr, pitch: sq + 1,
      ws, hs, most: Math.max(...ws, ...hs),
      xs: Array.from({ length: w }, (_, i) => at(X, i)), ys: Array.from({ length: h }, (_, i) => at(Y, i)),
      W: Math.round(X + r.width * dpr) - Math.round(X), H: Math.round(Y + r.height * dpr) - Math.round(Y),
    };
    if (JSON.stringify(next) === JSON.stringify(grid)) return;
    grid = next;
    off = [(Math.round(X) - X) / dpr, (Math.round(Y) - Y) / dpr];
    place();
    resend = true;
  }
  new ResizeObserver(() => { measure(); due(); }).observe(board);

  // What the squares look like now: source() gives a description of each.
  let source = null, waiting = 0;
  const due = () => { waiting ||= (window.requestIdleCallback ?? setTimeout)(() => { waiting = 0; flush(); }, { timeout: 500 }); };
  function flush() {
    if (!source || !grid || !post) return;
    if (lookDue) readLook();
    const { cur, cells } = source({ look, color, colors, mix });
    const all = resend, out = [];
    cells.forEach((q, i) => {
      const key = JSON.stringify(q);
      if (all || sent[i] !== key) { sent[i] = key; out.push([i, q]); }
    });
    resend = false;
    post({ ...(all ? { grid, look } : null), cur, cells: out });
  }
  const play = (scene) => {
    measure(); // it can have moved since, if not changed size
    starting();
    flush();
    send({ scene: last = { t0: now(), ...scene } });
  };

  return {
    faces(f) { source = f; due(); },
    // The squares have changed: at once if they're being drawn, or when there's time.
    changed: () => (board.classList.contains('dealing') ? flush() : due()),
    theme() { lookDue = true; due(); },
    tint,
    play,
    retime: (t0) => { if (last) last = { ...last, t0 }; send({ t0 }); },
    ripple: (x, y, c, reach, calm) => send({ ripple: { x, y, color: tint(c), reach, calm, at: now() } }),
    clear: () => { last = null; send({ clear: true }); },
  };
}
