// @ts-nocheck: not typed yet (tsconfig.client.json)
// Draws the board's big moments on one canvas over it: the squares growing in
// after Start, turning face down and up again, the ripples between, the wave
// that ends a solve and its replay. It runs in a worker (fx-worker.mjs) where
// the browser can, so nothing the page does holds it up, and on the page where
// it can't. It knows only what it's sent (fx.mjs) and what time it is.
//
// Each square's face is drawn once, ahead of time, into a sheet of them, and
// again only when it changes, so a frame is a copy or two a square.
//
// A square is washed in its player's tint, and is the solid only in the wave
// that ends a solve (docs/player-colors.md).

const bezier = (x1, y1, x2, y2) => {
  const at = (a, b, t) => ((1 - 3 * b + 3 * a) * t + (3 * b - 6 * a)) * t * t + 3 * a * t;
  const table = new Float32Array(257);
  let t = 0;
  for (let i = 0; i <= 256; i++) {
    const x = i / 256;
    while (t < 1 && at(x1, x2, t) < x) t += 1 / 1024;
    table[i] = at(y1, y2, Math.min(1, t));
  }
  return (x) => table[Math.max(0, Math.min(256, Math.round(x * 256)))];
};
const play = typeof Path2D === 'undefined' ? null : new Path2D('m8 5 11 7-11 7z');
const easeIn = bezier(0.42, 0, 1, 1), easeOut = bezier(0, 0, 0.58, 1), easeInOut = bezier(0.42, 0, 0.58, 1);
const SPRING = [0, 0.09, 0.3, 0.549, 0.782, 0.965, 1.087, 1.149, 1.163, 1.144, 1.109, 1.068, 1.031, 1.002, 0.984, 0.975, 0.974, 0.977, 0.983, 0.99, 0.996, 1, 1.003, 1.004, 1];
const spring = (x) => {
  const i = Math.max(0, Math.min(1, x)) * (SPRING.length - 1), k = Math.min(SPRING.length - 2, Math.floor(i));
  return SPRING[k] + (SPRING[k + 1] - SPRING[k]) * (i - k);
};
const lerp = (a, b, k) => a + (b - a) * k;
// Through [offset, value] stops, each stretch eased by ease.
const stops = (list, p, ease = (x) => x) => {
  if (p <= 0) return list[0][1];
  for (let i = 1; i < list.length; i++) if (p <= list[i][0]) return lerp(list[i - 1][1], list[i][1], ease((p - list[i - 1][0]) / (list[i][0] - list[i - 1][0])));
  return list.at(-1)[1];
};

const THIN = 72; // degrees
const AWAY = 170, IN = 200; // ms: one square's turn, as pause.mjs's TURN
const FONT = '"Schibsted Grotesk", ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif';

// surface(w, h): a new canvas to draw on ahead of time.
export function createPainter(canvas, surface, frame) {
  const ctx = canvas.getContext('2d');
  let g = null;            // the grid: w, h, sq1 and where each square is, in device pixels
  let look = null;         // colors
  let cells = [];          // each square's face: { block, void, signs, n, v, bg, ... }
  let faces = null, fx = null; // the sheet, and its context
  let stale = new Set();   // faces to draw again
  let backs = null;        // the few backs there are: plain, the message's letters, and play
  let scene = null, ripples = [], running = false;
  const now = () => performance.timeOrigin + performance.now();

  // ---------- faces ----------

  const PAD = 2;
  // Squares are whole pixels, so some are one wider than others: cw and ch are
  // those of the square being drawn.
  const sized = (x, y) => { g.cw = g.ws[x]; g.ch = g.hs[y]; };
  const step = () => g.most + 2 * g.d + PAD;
  const slot = (i) => [(i % g.w) * step(), Math.floor(i / g.w) * step()];
  const text = (c, ch, size, weight, color, x, y, align = 'center', spacing = 0) => {
    c.font = `${weight} ${size}px ${FONT}`;
    if ('letterSpacing' in c) c.letterSpacing = `${spacing * size}px`;
    c.textAlign = align;
    c.fillStyle = color;
    c.fillText(ch, x, y);
  };
  // Where a line of text sits in a box this tall, its line as tall as its type.
  const metrics = new Map();
  const baseline = (c, size, weight, top, height) => {
    const key = `${weight} ${size}`;
    let m = metrics.get(key);
    if (!m) {
      c.font = `${weight} ${size}px ${FONT}`;
      const t = c.measureText('H');
      metrics.set(key, m = { a: t.fontBoundingBoxAscent ?? size * 0.95, b: t.fontBoundingBoxDescent ?? size * 0.25 });
    }
    return top + (height - size) / 2 + (size - m.a - m.b) / 2 + m.a;
  };
  // How much lower a letter is, and smaller, in a small square (style.css).
  const lowIn = (q) => Math.max(0, Math.min(g.sq1 * (q.lettered ? 0.03 : 0.02), (30 * g.dpr - g.sq1) * 100));
  const letter = (c, q, w, h, color = q.ink) => {
    if (!q.v) return;
    const s = g.sq1, low = lowIn(q);
    const size = q.v.length > 1 ? s * 0.3 : s * 0.6 - 2 * low, top = s * 0.14 + (q.lettered ? 4 : 3) * low;
    text(c, q.v, size, 500, color, w / 2 + (q.lettered ? 2 * low : 0), baseline(c, size, 500, top, h - top), 'center', q.v.length > 1 ? -0.02 : 0);
  };
  // An acrostic's punctuation, on the letters' line in a black square.
  const signs = (c, q, w, h) => {
    if (!q.signs) return;
    const s = g.sq1, low = lowIn({ lettered: true }), size = s * 0.6 - 2 * low, top = s * 0.14 + 4 * low, y = baseline(c, size, 500, top, h - top);
    const { after, middle, before, fit } = q.signs;
    const put = (ch, x, align) => { if (ch) text(c, ch, s * 0.64 * fit, 600, look.onBlock, x, y, align, 0.03); };
    put(after, s * 0.07, 'left');
    put(middle, w / 2, 'center');
    put(before, w - s * 0.07, 'right');
  };
  // An acrostic's squares each have a letter for one (lettered), quieter but in
  // the player's word (soft).
  const numInk = (q) => (q.soft ? look.numSoft : q.solved ? look.ink : look.num);
  const number = (c, q, sel, color = sel ? look.selInk : numInk(q)) => {
    if (!q.n) return;
    const s = g.sq1, size = Math.max(s * 0.25, q.lettered ? Math.min(9 * g.dpr, s * 0.4) : Math.min(7 * g.dpr, s * 0.32));
    const inset = sel || q.here, top = s * (inset ? 0.1 : 0.05) - (q.lettered ? lowIn(q) : 0);
    text(c, q.n, size, q.lettered ? 600 : 500, color, s * (inset ? 0.13 : 0.07), baseline(c, size, 500, top, size), 'left', -0.02);
  };
  // What's drawn on a square besides its letter and number.
  const marks = (c, q, w, h) => {
    const s = g.sq1, d = g.d;
    if (q.circle) {
      c.strokeStyle = look.circle;
      c.lineWidth = d;
      c.beginPath();
      c.ellipse(w / 2, h / 2, w / 2 - 1.5 * d, h / 2 - 1.5 * d, 0, 0, 7);
      c.stroke();
    }
    c.fillStyle = look.wall;
    if (q.wallR) c.fillRect(w - s * 0.06, 0, s * 0.06, h);
    if (q.wallB) c.fillRect(0, h - s * 0.06, w, s * 0.06);
    if (q.mark === 'wrong') {
      const box = s * 0.56, low = lowIn(q);
      const x = (w - box) * 0.5 + s * 0.06 + (q.lettered ? 2 * low : 0), y = (h - box) * 0.5 + s * 0.1 + 1.5 * low;
      c.save();
      c.beginPath();
      c.rect(x, y, box, box);
      c.clip();
      c.strokeStyle = look.wrong;
      c.lineWidth = s * 0.055;
      c.beginPath();
      c.moveTo(x - 9, y + box + 9);
      c.lineTo(x + box + 9, y - 9);
      c.stroke();
      c.restore();
    } else if (q.mark) {
      c.fillStyle = look.mark;
      c.beginPath();
      if (q.mark === 'right') { c.moveTo(w - s * 0.18, 0); c.lineTo(w, 0); c.lineTo(w, s * 0.18); }
      else c.arc(w - s * 0.13, s * 0.13, s * 0.06, 0, 7);
      c.fill();
    }
  };
  const ink = (q) => (q.mark === 'wrong' ? look.wrong : q.mark === 'revealed' ? look.right : look.ink);
  // A square as it lies, with its hairline round it, its corner at 0, 0.
  const face = (c, q, { plain = false, letters = true, numbers = true } = {}) => {
    const { cw, ch, d } = g;
    c.fillStyle = q.void ? look.bg : q.block ? look.block : look.line;
    c.fillRect(-d, -d, cw + 2 * d, ch + 2 * d);
    if (q.block && letters) signs(c, q, cw, ch);
    if (q.block || q.void) return;
    c.fillStyle = plain ? q.base : q.bg;
    c.fillRect(0, 0, cw, ch);
    marks(c, q, cw, ch);
    if (numbers) number(c, q, q.sel && !plain);
    if (letters) letter(c, q, cw, ch, ink(q));
  };
  const refresh = () => {
    if (!stale.size) return;
    for (const i of stale) {
      const [x, y] = slot(i);
      sized(i % g.w, Math.floor(i / g.w));
      fx.setTransform(1, 0, 0, 1, x + g.d, y + g.d);
      fx.clearRect(-g.d, -g.d, g.cw + 2 * g.d, g.ch + 2 * g.d);
      face(fx, cells[i]);
    }
    stale.clear();
  };

  const round = (c, x, y, w, h, r) => { c.beginPath(); c.roundRect(x, y, w, h, r); };
  const back = (c, ch) => {
    const { cw, ch: h, d, sq1: s } = g;
    c.fillStyle = look.pauseLine;
    c.fillRect(-d, -d, cw + 2 * d, h + 2 * d);
    c.fillStyle = look.pauseBack;
    c.fillRect(0, 0, cw, h);
    if (!ch) {
      const i = cw * 0.14, e = Math.max(1, Math.floor(g.dpr)); // as a border is, rounded down
      c.strokeStyle = look.backLine;
      c.lineWidth = e;
      round(c, i + e / 2, i + e / 2, cw - 2 * i - e, h - 2 * i - e, (cw - 2 * i) * 0.12);
      c.stroke();
    } else if (ch !== '▶') {
      text(c, ch, s * 0.6, 700, look.ink, cw / 2, baseline(c, s * 0.6, 700, s * 0.14, h - s * 0.14));
    }
  };
  const go = (c) => {
    // The yellow square that resumes. The button itself is the page's, over this.
    const { cw, ch: h } = g, i = cw * 0.07, b = cw - 2 * i, k = (b * 0.56) / 24;
    c.save();
    c.shadowColor = look.shadow;
    c.shadowBlur = 2 * g.dpr;
    c.shadowOffsetY = g.dpr;
    c.fillStyle = look.sel;
    round(c, i, i, b, h - 2 * i, b * 0.18);
    c.fill();
    c.shadowColor = 'transparent';
    c.translate(cw / 2 - 12 * k, h / 2 - 12 * k);
    c.scale(k, k);
    c.fillStyle = c.strokeStyle = look.selInk;
    c.lineWidth = 2;
    c.lineCap = c.lineJoin = 'round';
    c.fill(play);
    c.stroke(play);
    c.restore();
  };
  const buildBacks = () => {
    const kinds = ['', ...new Set('PAUSED'), '▶'], sizes = [];
    for (const w of new Set(g.ws)) for (const h of new Set(g.hs)) sizes.push([w, h]);
    const sheet = surface(kinds.length * step(), sizes.length * step()), c = sheet.getContext('2d');
    backs = { sheet, x: new Map(kinds.map((k, i) => [k, i * step()])), y: new Map(sizes.map(([w, h], i) => [w * 4096 + h, i * step()])) };
    for (const [w, h] of sizes) for (const [k, x] of backs.x) {
      g.cw = w; g.ch = h;
      c.setTransform(1, 0, 0, 1, x + g.d, backs.y.get(w * 4096 + h) + g.d);
      back(c, k);
    }
  };

  // ---------- frames ----------

  const CUT = () => [g.cw + 2 * g.d, g.ch + 2 * g.d];
  // Sets the origin to a square's corner, scaled about its middle.
  const put = (x, y, k = 1) => {
    sized(x, y);
    const { xs, ys, cw, ch } = g;
    ctx.setTransform(k, 0, 0, k, xs[x] + (cw * (1 - k)) / 2, ys[y] + (ch * (1 - k)) / 2);
  };
  // Tipped some degrees about an axis through its middle.
  const tip = (x, y, ax, ay, deg) => {
    sized(x, y);
    const { xs, ys, cw, ch } = g, cos = Math.cos((deg * Math.PI) / 180), k = 1 - cos;
    const a = cos + k * ax * ax, b = k * ax * ay, e = cos + k * ay * ay;
    ctx.setTransform(a, b, b, e, xs[x] + cw / 2 - (a * cw + b * ch) / 2, ys[y] + ch / 2 - (b * cw + e * ch) / 2);
  };
  const stampFace = (i) => { const [w, h] = CUT(), [x, y] = slot(i); ctx.drawImage(faces, x, y, w, h, -g.d, -g.d, w, h); };
  const said = (ch) => text(ctx, ch, g.sq1 * 0.6, 700, look.ink, g.cw / 2, baseline(ctx, g.sq1 * 0.6, 700, g.sq1 * 0.14, g.ch - g.sq1 * 0.14));
  const stampBack = (ch) => { const [w, h] = CUT(); ctx.drawImage(backs.sheet, backs.x.get(ch), backs.y.get(g.cw * 4096 + g.ch), w, h, -g.d, -g.d, w, h); };
  const flat = (line, fill) => { const [w, h] = CUT(); ctx.fillStyle = line; ctx.fillRect(-g.d, -g.d, w, h); ctx.fillStyle = fill; ctx.fillRect(0, 0, g.cw, g.ch); };
  // A square's face or back, shaded, and as two plain shapes where it's too
  // near edge on to read.
  const showFace = (i, shade, thin) => {
    const q = cells[i];
    if (thin) flat(q.block ? look.block : look.line, q.block ? look.block : q.bg);
    else if (shade) face(ctx, q, { letters: false, numbers: false });
    else return stampFace(i);
    // The shade is on the square, not on its letter.
    wash(look.pauseShade, shade);
    if (q.block) signs(ctx, q, g.cw, g.ch);
    if (q.block || q.void) return;
    number(ctx, q, q.sel);
    letter(ctx, q, g.cw, g.ch, ink(q));
  };
  const showBack = (ch, shade, thin) => {
    const lit = ch && ch !== '▶';
    if (thin || (lit && shade)) flat(look.pauseLine, look.pauseBack);
    else stampBack(ch);
    wash(look.pauseShade, shade);
    if (ch === '▶') go(ctx);
    else if (lit && (shade || thin)) said(ch);
  };
  const wash = (color, alpha, pad = 0) => {
    if (alpha <= 0) return;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = color;
    ctx.fillRect(-pad, -pad, g.cw + 2 * pad, g.ch + 2 * pad);
    ctx.globalAlpha = 1;
  };
  const tile = (x, y, alpha = 1, k = 1) => {
    if (alpha <= 0 || k <= 0) return;
    put(x, y, k);
    if (g.cur.ring) {
      const line = 3 * g.dpr, w = g.cw + 4 * g.dpr, h = g.ch + 4 * g.dpr;
      ctx.globalAlpha = alpha;
      ctx.strokeStyle = look.sel;
      ctx.lineWidth = line;
      round(ctx, line / 2 - 2 * g.dpr, line / 2 - 2 * g.dpr, w - line, h - line, w * 0.18 - line / 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      return;
    }
    const i = g.cw * 0.07, w = g.cw - 2 * i, h = g.ch - 2 * i;
    ctx.globalAlpha = alpha;
    ctx.fillStyle = look.sel;
    ctx.shadowColor = look.shadow;
    ctx.shadowBlur = 2 * g.dpr;
    ctx.shadowOffsetY = g.dpr;
    round(ctx, i, i, w, h, w * 0.18);
    ctx.fill();
    ctx.shadowColor = 'transparent';
    ctx.globalAlpha = 1;
  };
  const ground = (color) => {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  };
  const each = (f) => { for (let y = 0, i = 0; y < g.h; y++) for (let x = 0; x < g.w; x++, i++) f(cells[i], x, y, i); };

  // The black squares, under the hairlines of the rest.
  const dark = () => each((q, x, y, i) => { if (q.block || q.void) { put(x, y); stampFace(i); } });

  // The player's own square as it lies: the tile under its number and letter.
  const own = (alpha = 1) => {
    const { x, y } = g.cur, q = cells[y * g.w + x];
    if (!q || q.block) return;
    tile(x, y, alpha);
    put(x, y);
    number(ctx, q, !g.cur.ring);
    letter(ctx, q, g.cw, g.ch, ink(q));
  };

  const scenes = {
    // Each square turns away as the wave reaches it, and its back comes round.
    down(t, s) {
      ground(look.pauseGround);
      turn(t, s, (i, shade, thin) => showFace(i, shade, thin), (i, shade, thin) => showBack(s.said[i] ?? '', shade, thin), () => tile(g.cur.x, g.cur.y, t < 100 ? 1 - ease(t / 100) : 0));
      return t < s.ms;
    },
    up(t, s) {
      ground(look.pauseGround);
      turn(t, s, (i, shade, thin) => showBack(s.said[i] ?? '', shade, thin), (i, shade, thin) => showFace(i, shade, thin), null, (x, y) => { if (x === g.cur.x && y === g.cur.y) own(); });
      return t < s.ms;
    },
    // Face down, with whatever ripples are running.
    paused(t, s, at) {
      ground(look.pauseGround);
      ripples = ripples.filter((r) => at - r.at < r.reach * 58 + 620);
      each((q, x, y, i) => {
        if (q.void) return;
        const ch = s.said[i] ?? '';
        put(x, y);
        const washes = [];
        if (ch !== '▶') for (const r of ripples) {
          const dx = x - r.x, dy = y - r.y, d = Math.hypot(dx, dy), p = (at - r.at - d * 58) / 620;
          if (d >= r.reach || p <= 0 || p >= 1) continue;
          const f = 1 - d / r.reach;
          if (!r.calm) tip(x, y, d ? -dy / d : 1, d ? dx / d : 0, stops([[0, 0], [0.35, 52], [0.72, -15], [1, 0]], easeInOut(p)) * f);
          // The whole tint till near its reach: part of one is brown over purple.
          washes.push([r.color, Math.min(1, 2.5 * f) * stops([[0, 0], [0.15, 1], [0.4, 1], [0.75, 0]], p)]);
        }
        if (ch && washes.length) flat(look.pauseLine, look.pauseBack);
        else stampBack(ch);
        if (ch === '▶') go(ctx);
        for (const [c, a] of washes) wash(c, a);
        if (washes.length && ch) said(ch);
      });
      return ripples.length > 0;
    },
    // The squares grow from where the names land. The player's own square and
    // word come after, on the page, with the clues (game.js, dealt).
    deal(t, s) {
      ground(look.bg);
      each((q, x, y, i) => {
        const p = (t - s.at[i]) / (q.block ? 180 : 300);
        if (q.void || p <= 0) return;
        if (q.block) {
          const k = easeOut(Math.min(1, p));
          put(x, y, lerp(1.15, 1, k));
          ctx.globalAlpha = k;
          ctx.fillStyle = look.block;
          ctx.fillRect(0, 0, g.cw, g.ch);
          signs(ctx, q, g.cw, g.ch);
          ctx.globalAlpha = 1;
          return;
        }
        put(x, y, p >= 1 ? 1 : stops([[0, 0], [0.7, 1.08], [1, 1]], easeOut(p)));
        face(ctx, q, { plain: true, letters: false, numbers: false });
        // The last to come have less time to drain, or they'd be cut short.
        const gp = (t - s.at[i]) / Math.min(700, s.ms + 100 - s.at[i]);
        if (gp < 1) wash(s.colors[i], stops([[0, 1], [0.3, 1], [1, 0]], gp));
        number(ctx, q);
        letter(ctx, q, g.cw, g.ch, ink(q));
      });
      return t < s.ms + 100;
    },
    // Solved: every letter lifts off in a wave from the last one in, and its
    // square is a tile in its solver's color as it goes. It comes and goes by
    // way of the color's tint. s.again: the squares are in their tints already.
    wave(t, s) {
      const line = (q, x, y, i) => (t - s.d[i] * s.step);
      ground(look.block);
      dark();
      each((q, x, y, i) => {
        if (q.block || q.void) return;
        put(x, y);
        face(ctx, q, { plain: true, letters: false, numbers: false });
        if (!s.again && t < 90 && q.was && q.was !== q.base) wash(q.was, 1 - t / 90);
        const p = line(q, x, y, i) / 520;
        if (s.again && p < 0.18 && q.bg !== q.base) wash(q.bg, 1);
        if (p > 0 && p < 1) {
          if (q.own) {
            wash(q.tint ?? q.own, stops([[0, 0], [0.18, 1], [0.7, 1], [1, 0]], p));
            wash(q.own, stops([[0, 0], [0.18, 1], [0.45, 1], [0.75, 0]], p));
          } else wash(look.muted, 0.36 * stops([[0, 0], [0.35, 1], [1, 0]], p, easeOut));
        }
        number(ctx, q, false, q.own && p > 0.1 && p < 0.6 ? look.playerInk : q.soft ? look.numSoft : look.ink);
      });
      each((q, x, y, i) => {
        if (q.block || q.void || !q.v) return;
        const e = line(q, x, y, i), p = q.given ? 0 : e / 420;
        if (p >= 1) return;
        const up = p <= 0 ? 0 : p < 0.45 ? lerp(0, 0.26, easeOut(p / 0.45)) : lerp(0.26, 0.8, easeIn((p - 0.45) / 0.55));
        put(x, y);
        ctx.translate(0, -up * g.ch);
        ctx.globalAlpha = p < 0.45 ? 1 : 1 - easeIn((p - 0.45) / 0.55);
        letter(ctx, q, g.cw, g.ch, q.own && e > 52 && (!q.given || e < 312) ? look.playerInk : ink(q));
        ctx.globalAlpha = 1;
      });
      return t < s.ms;
    },
    // And is solved again, each square when it was, its letter landing in its
    // solver's color as a partner's does. What was wrong on the way there comes
    // and goes in red, on a plain square. s.turns: when each square changes, and
    // to what (replay.mjs); none for one that was given.
    replay(t, s) {
      ground(look.block);
      dark();
      each((q, x, y, i) => {
        if (q.block || q.void) return;
        put(x, y);
        const turns = s.turns[i];
        let j = turns ? turns.length - 1 : -1;
        while (j >= 0 && turns[j][0] >= t) j--;
        const e = j < 0 ? (turns ? -1 : 1e4) : t - turns[j][0], v = j < 0 ? null : turns[j][1];
        if (e >= 420 && v === null) return stampFace(i);
        face(ctx, q, { plain: true, letters: false, numbers: false });
        if (v !== null) {
          number(ctx, q);
          if (e < 220) put(x, y, lerp(0.3, 1, easeOut(e / 220)));
          if (v) letter(ctx, { ...q, v }, g.cw, g.ch, look.wrong);
          return;
        }
        if (q.bg !== q.base && e > 0) wash(q.bg, Math.min(1, ease(e / 240)));
        if (e > 0) marks(ctx, q, g.cw, g.ch);
        number(ctx, q);
        if (e > 0 || q.given) {
          if (e > 0 && e < 220 && !q.given) put(x, y, lerp(0.3, 1, easeOut(e / 220)));
          letter(ctx, q, g.cw, g.ch, e < 300 && q.own && !q.given && q.mark !== 'revealed' ? q.own : ink(q));
        }
      });
      // The last square pops as the score starts counting.
      const p = (t - s.full) / 520;
      if (s.last && p > 0 && p < 1) {
        const q = cells[s.last.y * g.w + s.last.x];
        put(s.last.x, s.last.y);
        ctx.fillStyle = q.bg;
        ctx.fillRect(0, 0, g.cw, g.ch);
        marks(ctx, q, g.cw, g.ch);
        number(ctx, q);
        ctx.save();
        ctx.beginPath();
        ctx.rect(0, 0, g.cw, g.ch);
        ctx.clip();
        put(s.last.x, s.last.y, p < 0.35 ? lerp(1, 1.9, spring(p / 0.35)) : lerp(1.9, 1, spring((p - 0.35) / 0.65)));
        letter(ctx, q, g.cw, g.ch, ink(q));
        ctx.restore();
      }
      return t < s.ms;
    },
  };
  const ease = bezier(0.25, 0.1, 0.25, 1);

  // from: what's there before the wave, to: after it. under: drawn between.
  function turn(t, s, from, to, under, settled) {
    each((q, x, y, i) => {
      if (q.void) { put(x, y); stampFace(i); return; }
      const dx = x - s.x, dy = y - s.y, d = Math.hypot(dx, dy), e = t - d * s.step;
      const ax = d ? -dy / d : 1, ay = d ? dx / d : 0;
      if (e <= 0) { put(x, y); from(i, 0, false); return; }
      if (e < AWAY) {
        const k = easeIn(e / AWAY);
        tip(x, y, ax, ay, 90 * k);
        from(i, k, 90 * k > THIN);
        return;
      }
      if (e < AWAY + IN) {
        const k = 1 - easeOut((e - AWAY) / IN);
        tip(x, y, ax, ay, -90 * k);
        to(i, k, 90 * k > THIN);
        return;
      }
      put(x, y);
      to(i, 0, false);
      settled?.(x, y);
    });
    under?.();
  }

  const draw = () => {
    if (!scene || !g) return false;
    const at = now();
    return scenes[scene.k](Math.max(0, at - scene.t0), scene, at);
  };
  const loop = () => {
    running = draw();
    if (running) return frame(loop);
    if (scene?.then) { scene = { ...scene, k: scene.then, then: null }; if (draw()) { running = true; frame(loop); } }
  };
  const wake = () => { if (!running) { running = true; loop(); } };

  // The type has come, or come late (its first use can be in another): again.
  const fresh = () => {
    metrics.clear();
    if (!g || cells.length !== g.w * g.h) return;
    stale = new Set(cells.keys());
    refresh();
    buildBacks();
    if (scene && !running) draw();
  };

  return {
    // m: what the page sends (fx.mjs). Grid and faces first, then a scene.
    take(m) {
      if (m.grid) {
        g = m.grid;
        look = m.look;
        if (canvas.width !== g.W || canvas.height !== g.H) { canvas.width = g.W; canvas.height = g.H; }
        faces = surface(g.w * step(), g.h * step());
        fx = faces.getContext('2d');
        metrics.clear();
        backs = null;
        stale = new Set(cells.keys());
      }
      if (m.cur && g) g.cur = m.cur;
      for (const [i, q] of m.cells ?? []) { cells[i] = q; stale.add(i); }
      if (g && cells.length === g.w * g.h) {
        refresh();
        if (!backs) buildBacks();
      }
      if (m.ripple) ripples.push(m.ripple);
      if (m.scene) {
        if (m.scene.k !== 'paused') ripples = [];
        scene = m.scene;
      }
      if (m.t0 !== undefined && scene) scene = { ...scene, t0: m.t0 };
      if (m.clear) {
        scene = null;
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.clearRect(0, 0, canvas.width, canvas.height);
      }
      if (scene) wake();
    },
    fresh,
  };
}
