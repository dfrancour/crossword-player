// @ts-nocheck: from before these were typed (docs/wordmark.md)
// CHRISTMAS: night falls and the wordmark glides down to be a branch of a tree.
// The tile lays the rest of its squares, winding up from side to side and
// leaving lights where the lines cross, and at the top it's the star. Presents
// drop, it snows; and in the morning the page is back, with the night's snow on it.

import { clamp, mix, rand, smooth } from './motion.mjs';
import { colors, selector, settled, visible } from './page.mjs';

const BRANCHES = [3, 5, 7, 5, 7, 9, 7, 9, 11]; // squares across, from the top

const OWN = 7; // the wordmark's

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, letters, calm }) {
  await settled();
  const W = document.documentElement.clientWidth, H = innerHeight;
  const seen = visualViewport ?? { height: H, offsetTop: 0 }; // over a phone's keyboard
  const springy = (v) => (v <= 0 ? 0 : 1 - Math.exp(-6 * v) * Math.cos(9 * v)); // settled by 1

  const color = colors();
  const paint = (a, b = a, v = 0) => `rgb(${a.map((n, i) => Math.round(mix(n, b[i], v))).join(' ')})`;
  const WORD = color('--word'), INK = color('--ink'), LINE = color('--grid-line'), FRAME = color('--edge'), TILE = color('--sel'), ON_TILE = color('--sel-ink'), NUM = color('--num');
  const TRIM = color('oklch(19% 0.045 168)'), SNOW = color('oklch(98% 0.008 240)'), SHADE = color('oklch(80% 0.045 250)'), GOLD = color('oklch(82% 0.15 80)');
  // By day, on a page as white as snow is, it's the blue of its shadows.
  const DAY = color('--bg')[0] > 128 ? [color('oklch(93.5% 0.032 238)'), color('oklch(76% 0.075 246)')] : [SNOW, SHADE];
  // The players' eight, as bright as they are in the dark.
  const LIGHTS = ['75.5% 0.126 246', '77% 0.155 55', '76% 0.185 151', '71% 0.19 355', '85% 0.13 205', '84% 0.08 8', '88% 0.2 125', '72% 0.15 290'].map((c) => color(`oklch(${c})`));

  // The wordmark as it is, and the tree, on a mound.
  const look = getComputedStyle(mark), box = mark.getBoundingClientRect(), edge = parseFloat(look.borderTopWidth);
  const pitch = squares[1].offsetLeft - squares[0].offsetLeft;
  const home = { x: box.left + edge, y: box.top + edge + scrollY, c: pitch };
  const c = Math.floor(Math.min(44, (W - 28) / 11, (seen.height * 0.84) / 12.6));
  const cx = Math.round(W / 2);
  const foot = Math.round(seen.offsetTop + Math.min(seen.height * 0.86, seen.height / 2 + c * 6.6)); // the trunk's
  const topY = foot - Math.round(c * 11.35);
  const rowX = (n) => cx - (n * c) / 2;
  const cells = BRANCHES.flatMap((n, r) => Array.from({ length: n }, (_, i) => ({
    r, i, x: rowX(n) + i * c, y: topY + (r + 1) * c, born: Infinity,
    // Darker under the branches above, and no two quite alike.
    green: color(`oklch(${35 + (r % 3) * 4 + rand(-2.4, 2.4)}% ${0.078 + (r % 3) * 0.008} ${rand(156, 164)})`),
  })));
  const own = cells.filter(({ r }) => r === OWN);

  // The tile's way up: along the bottom branch, back along the next, and so on.
  const way = BRANCHES.map((_, r) => r).reverse().flatMap((r, k) => { const row = cells.filter((q) => q.r === r); return k % 2 ? row.reverse() : row; });
  const top = { x: cx - c / 2, y: topY };
  const stops = [...way, top];
  const runs = [0];
  for (let k = 1; k < stops.length; k++) runs.push(runs[k - 1] + Math.hypot(stops[k].x - stops[k - 1].x, stops[k].y - stops[k - 1].y));

  // Lights where the tree's lines cross, in garlands that slant across it.
  const bulbs = [];
  BRANCHES.forEach((n, r) => {
    const below = BRANCHES[r + 1] ?? 0, reach = n / 2;
    for (let i = 0; i <= n; i++) {
      const col = i - reach; // from the middle
      const tip = (i === 0 || i === n) && below < n; // the end of a branch
      if (tip || (Math.abs(col) < reach && Math.abs(col) < Math.max(below, 1) / 2 && (((Math.round(col + 5.5) + r * 2) % 3) + 3) % 3 === 0)) {
        bulbs.push({ x: cx + col * c, y: topY + (r + 2) * c, r, color: LIGHTS[bulbs.length * 3 % 8], phase: rand(0, 6), near: cells.find((q) => q.r === r && q.i === Math.min(i, n - 1)) });
      }
    }
  });
  const glow = (rgb) => {
    const el = Object.assign(document.createElement('canvas'), { width: 64, height: 64 }), p = el.getContext('2d');
    const fade = p.createRadialGradient(32, 32, 0, 32, 32, 32);
    [[0, 0.9], [0.15, 0.5], [0.4, 0.16], [0.7, 0.04], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, `rgb(${rgb.join(' ')} / ${a})`));
    p.fillStyle = fade;
    p.fillRect(0, 0, 64, 64);
    return el;
  };
  const glows = new Map(LIGHTS.map((l) => [l, glow(l)]));
  const warm = glow(color('oklch(86% 0.13 85)')), soft = glow(SNOW);

  // Snow lying along something: how deep, every few pixels.
  const drift = (x, y, w, deep) => {
    const a = rand(0, 6), b = rand(0, 6), n = Math.max(6, Math.round(w / 4));
    return { x, y, w, deep: Array.from({ length: n + 1 }, (_, i) => {
      const at = (i / n) * w, end = Math.min(1, Math.min(at, w - at) / (deep * 1.1));
      return deep * Math.sqrt(1 - (1 - end) ** 2) * (0.82 + 0.13 * Math.sin(at / 21 + a) + 0.08 * Math.sin(at / 8 + b));
    }) };
  };
  const onTree = BRANCHES.flatMap((n, r) => {
    const over = r ? BRANCHES[r - 1] : 1, bare = ((n - over) / 2) * c, y = topY + (r + 1) * c - 1;
    return bare > 0 ? [rowX(n) - 3, cx + (over / 2) * c].map((x) => ({ ...drift(x, y, bare + 3, c * 0.24), r })) : [];
  });
  const filled = (el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)';
  const onPage = [
    [visible('.home > .shelf'), 7], [visible('.thumb'), 10], [visible('.lead .row-state, .home .btn').filter(filled), 9],
  ].flatMap(([els, deep]) => els.map((el) => { const r = el.getBoundingClientRect(); return drift(r.left - 1, r.top + scrollY + 1, r.width + 2, deep); }));

  const onMark = drift(-edge - 1, -edge + 1, box.width + 2, 9); // from its first square

  // The ground, hills behind it, and small trees on them.
  const far = (x) => foot - c * (1.5 + 0.7 * Math.sin(x / 210 + 1) + 0.3 * Math.sin(x / 90));
  const near = (x) => foot - c * (0.42 * Math.exp(-(((x - cx) / (c * 6)) ** 2)) + 0.1 * Math.sin(x / 130)) + c * 0.25;
  const land = (of) => {
    const p = new Path2D();
    p.moveTo(0, H + 1);
    for (let x = 0; x <= W + 8; x += 8) p.lineTo(x, of(x));
    p.lineTo(W + 8, H + 1);
    return p;
  };
  const hills = land(far), field = land(near), woods = new Path2D();
  for (let x = rand(0, 30); x < W; x += rand(26, 74)) {
    if (Math.abs(x - cx) < c * 4) continue; // the tree stands clear
    const s = rand(2.4, 4.6), y = far(x) + 3;
    [1, 3, 5, 3, 5, 7, 5, 7, 9].forEach((n, r) => woods.rect(x - (n * s) / 2, y - (10 - r) * s, n * s, s + 0.5));
    woods.rect(x - s / 2, y - s, s, s + 2);
  }
  const gifts = [[-3.5, 1.05, 3, 1], [-2.25, 0.8, 1, 6], [1.5, 0.95, 0, 5], [2.7, 1.12, 7, 4]].map(([at, size, wrap, bow], i) => ({ x: cx + at * c, s: size * c, wrap: LIGHTS[wrap], bow: LIGHTS[bow], at: 250 + i * 150, tilt: rand(-0.05, 0.05) }));
  const stars = Array.from({ length: Math.round(W / 14) }, () => ({ x: rand(0, W), y: rand(0, 1) ** 1.4 * foot * 0.8, r: rand(0.4, 1.1), phase: rand(0, 6) }));
  const flakes = Array.from({ length: Math.round(Math.max(90, Math.min(300, (W * H) / 4600))) }, () => { const z = Math.random() ** 1.6; return { x: rand(0, W), y: rand(0, H), z, r: 0.7 + 1.9 * z, fall: 26 + 80 * z, sway: rand(5, 18), turn: rand(0.4, 1.1), phase: rand(0, 6) }; });
  const behind = flakes.filter((f) => f.z < 0.35), before = flakes.filter((f) => f.z >= 0.35);
  const flurry = Array.from({ length: Math.round(W / 110) }, () => ({ x: rand(0, W), y: rand(0, H), z: 2, r: rand(7, 13), fall: rand(130, 190), sway: 26, turn: 0.7, phase: rand(0, 6) })); // close by, out of focus

  const night = document.createElement('div');
  Object.assign(night.style, { position: 'fixed', inset: '0', zIndex: '60', pointerEvents: 'none', opacity: '0', background: `linear-gradient(oklch(14% 0.04 272), oklch(24% 0.065 266) ${foot * 0.55}px, oklch(41% 0.085 262) ${foot}px)` });
  const canvas = document.createElement('canvas');
  const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(9e6 / (W * H)));
  Object.assign(canvas, { width: Math.round(W * dpr), height: Math.round(H * dpr) });
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '61', pointerEvents: 'none' });
  const g = canvas.getContext('2d');
  g.textAlign = 'center';
  const snowfield = g.createLinearGradient(0, foot - c, 0, H);
  snowfield.addColorStop(0, 'oklch(88% 0.03 252)');
  snowfield.addColorStop(1, 'oklch(56% 0.075 262)');

  // A letter as the wordmark sets it, in a square this size.
  const font = (size) => `${look.fontWeight} ${size}px ${look.fontFamily}`;
  g.font = font(100);
  const m = g.measureText('H'), rise = (100 - m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 200 + m.fontBoundingBoxAscent / 100;
  const letter = (ch, x, y, size) => {
    const s = size - 1, f = s * 0.56;
    g.font = font(f);
    g.fillText(ch, x + s / 2, y + s * 0.12 + (s * 0.88 - f) / 2 + f * rise);
  };
  const spread = (sprite, x, y, r, a) => { g.globalAlpha = clamp(a); g.drawImage(sprite, x - r, y - r, 2 * r, 2 * r); };
  const lie = (d, x, y, much, [top, under] = [SNOW, SHADE]) => {
    if (much <= 0.02) return;
    const n = d.deep.length - 1, at = (i) => x + (i / n) * d.w;
    const shape = (from, to) => {
      g.beginPath();
      for (let i = 0; i <= n; i++) g.lineTo(at(i), y - d.deep[i] * to * much);
      for (let i = n; i >= 0; i--) g.lineTo(at(i), y - d.deep[i] * from * much);
      g.fill();
    };
    g.fillStyle = paint(under);
    shape(-0.12, 1.06);
    g.fillStyle = paint(top);
    shape(0.28, 0.94);
  };

  const GLIDE = 1050, SET = 950, CLIMB = 2900, STAR = SET + CLIMB, DAWN = STAR + 3500, WOKE = DAWN + 1250, MELT = WOKE + 500, OVER = MELT + 900;
  let last = 0;
  // Everything, this long in.
  const draw = (t) => {
    const dt = Math.min(50, t - last) / 1000, clock = t / 1000;
    last = t;
    const dark = smooth(t / 800) * (1 - smooth((t - DAWN) / 1100)), leaving = t - DAWN;
    const place = smooth(t / GLIDE) * (1 - smooth((leaving - 150) / 950)); // 0, the wordmark's; 1, the tree's
    night.style.opacity = String(dark);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    const fall = (list, sprite) => {
      for (const f of list) {
        f.y += f.fall * dt;
        if (f.y > H + f.r) { f.y = -f.r; f.x = rand(0, W); }
        const x = f.x + Math.sin(clock * f.turn + f.phase) * f.sway;
        if (sprite) spread(sprite, x, f.y, f.r, 0.5 * dark);
        else { g.globalAlpha = dark * (0.45 + 0.55 * f.z); g.beginPath(); g.arc(x, f.y, f.r, 0, 2 * Math.PI); g.fill(); }
      }
    };
    g.fillStyle = paint(SNOW);
    for (const s of stars) { g.globalAlpha = dark * (0.45 + 0.35 * Math.sin(clock * 1.6 + s.phase)); g.fillRect(s.x - s.r, s.y - s.r, 2 * s.r, 2 * s.r); }
    g.globalAlpha = dark;
    g.fillStyle = 'oklch(33% 0.07 264)';
    g.fill(hills);
    g.fillStyle = 'oklch(24% 0.055 262)';
    g.fill(woods);
    g.fillStyle = paint(SNOW);
    fall(behind);
    g.globalAlpha = dark;
    g.fillStyle = snowfield;
    g.fill(field);

    // The tile: on the wordmark's first square, then up the tree, then home.
    const run = calm ? Infinity : t - SET;
    const gone = runs.at(-1) * mix(clamp(run / CLIMB), smooth(run / CLIMB), 0.6);
    const lift = springy((t - STAR) / 900) * (1 - smooth(leaving / 350)); // as the star
    const mine = (k) => ({ x: mix(home.x + k * home.c, own[0].x + k * c, place), y: mix(home.y - scrollY, own[0].y, place), s: mix(home.c, c, place) });
    let tile;
    if (run < 0) {
      const from = mine(8 * (1 - smooth(t / 450))), v = smooth((run + 280) / 280);
      tile = { x: mix(from.x, way[0].x, v), y: mix(from.y, way[0].y, v), s: from.s };
    } else {
      let k = 1;
      while (k < runs.length - 1 && runs[k] < gone) k++;
      const v = clamp((gone - runs[k - 1]) / (runs[k] - runs[k - 1]));
      tile = { x: mix(stops[k - 1].x, stops[k].x, v), y: mix(stops[k - 1].y, stops[k].y, v), s: c };
      way.forEach((q, j) => { if (q.born === Infinity && runs[j] <= gone + 1) q.born = calm ? -1e4 : t; });
    }
    if (leaving > 0) {
      const to = mine(0), v = smooth((leaving - 100) / 950);
      tile = { x: mix(top.x, to.x, v), y: mix(top.y, to.y, v) - Math.sin(v * Math.PI) * c * 0.6, s: mix(c, to.s, v) };
    }

    // Its light on the snow, and the trunk.
    const lit = clamp((t - SET) / CLIMB) * dark;
    g.globalCompositeOperation = 'lighter';
    g.globalAlpha = 0.3 * lit;
    g.drawImage(warm, cx - c * 9, foot - c * 1.6, c * 18, c * 4);
    g.globalCompositeOperation = 'source-over';
    const stand = clamp((t - SET) / 400) * (1 - smooth(leaving / 300));
    g.globalAlpha = stand;
    g.fillStyle = 'oklch(27% 0.045 50)';
    g.fillRect(cx - c / 2 - 2, foot - c * 1.4, c + 3, c * 1.38);
    g.fillStyle = 'oklch(37% 0.06 52)';
    g.fillRect(cx - c / 2, foot - c * 1.4, c - 1, c * 1.34);

    // The squares: their lines, then themselves.
    const shown = cells.map((q) => {
      const isOwn = own.includes(q), age = t - q.born;
      const out = isOwn ? 1 : 1 - smooth((leaving - q.r * 40) / 260);
      const size = isOwn ? 1 : age < 0 ? 0 : (0.55 + 0.45 * springy(age / 480)) * out * clamp(age / 60);
      const turned = isOwn ? smooth(age / 300) * (1 - smooth((leaving - 250) / 600)) : 1;
      const at = isOwn ? mine(q.i) : { x: q.x, y: q.y, s: c };
      const inset = ((at.s - 1) * (1 - size)) / 2;
      return { q, at, inset, size, turned, isOwn };
    }).filter(({ size }) => size > 0.02);
    g.globalAlpha = 1;
    for (const { at, inset, turned, isOwn } of shown) {
      if (isOwn && place < 1) continue;
      g.fillStyle = paint(FRAME, TRIM, isOwn ? turned : 1);
      g.fillRect(at.x + inset - 2, at.y + inset - 2, at.s + 3 - 2 * inset, at.s + 3 - 2 * inset);
    }
    if (place < 1) {
      const a = mine(0), turned = shown.find((v) => v.isOwn).turned;
      g.fillStyle = paint(FRAME, TRIM, turned);
      g.fillRect(a.x - edge, a.y - edge, a.s * 9 - 1 + 2 * edge, a.s - 1 + 2 * edge);
      g.fillStyle = paint(LINE, TRIM, turned);
      g.fillRect(a.x, a.y, a.s * 9 - 1, a.s - 1);
    }
    for (const { q, at, inset, turned } of shown) {
      g.fillStyle = paint(WORD, q.green, turned);
      g.fillRect(at.x + inset, at.y + inset, at.s - 1 - 2 * inset, at.s - 1 - 2 * inset);
    }
    for (const d of onTree) {
      const since = Math.max(...cells.filter((q) => q.r === d.r).map((q) => q.born));
      g.globalAlpha = 1 - smooth(leaving / 250);
      if (g.globalAlpha) lie(d, d.x, d.y, calm ? 1 : smooth((t - since - 200) / 2600));
    }

    // The star: the tile, and another behind it turned an eighth.
    const sx = tile.x + (tile.s - 1) / 2, sy = tile.y + (tile.s - 1) / 2, w = (tile.s - 1) * 0.86;
    const slab = (angle, size) => {
      g.save();
      g.translate(sx, sy);
      g.rotate(angle);
      g.beginPath();
      g.roundRect((-w / 2) * size, (-w / 2) * size, w * size, w * size, (tile.s - 1) * 0.16 * mix(1, 0.12, clamp(lift)));
      g.fill();
      g.restore();
    };
    if (lift > 0.01) {
      g.globalCompositeOperation = 'lighter';
      const beat = 1 + 0.07 * Math.sin(clock * 2.6);
      spread(warm, sx, sy, c * 4.6 * lift * beat, 0.75 * dark);
      // Rays, long and thin.
      for (const [rw, rh] of [[c * 0.32, c * 4.4], [c * 4.4, c * 0.32]]) g.drawImage(warm, sx - (rw * lift) / 2, sy - (rh * lift * beat) / 2, rw * lift, rh * lift * beat);
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = 1;
      g.fillStyle = paint(GOLD);
      slab((Math.PI / 4) * lift, mix(1, 1.18, lift));
    }
    g.globalAlpha = 1;
    g.fillStyle = paint(TILE);
    slab(0, mix(1, 1.06, lift));
    // The word that was typed.
    for (const { q, at, turned } of shown.filter((v) => v.isOwn)) {
      const under = Math.hypot(at.x - tile.x, at.y - tile.y) < at.s * 0.55;
      g.globalAlpha = 1;
      g.fillStyle = under ? paint(ON_TILE) : paint(INK, SNOW, turned);
      letter(letters[q.i].textContent, at.x, at.y, at.s);
      if (!q.i && turned < 1) {
        const s = at.s - 1;
        g.globalAlpha = 1 - turned;
        g.fillStyle = paint(under ? ON_TILE : NUM);
        g.font = font(s * 0.24);
        g.textAlign = 'left';
        g.fillText('1', at.x + s * 0.14, at.y + s * 0.1 + s * 0.24 * rise);
        g.textAlign = 'center';
      }
    }

    // The lights come on behind the tile, and flare down the tree from the star.
    const wave = (t - STAR) / 90;
    for (const b of bulbs) {
      const age = t - b.near.born - 120;
      if (age < 0) continue;
      const flare = calm ? 0 : Math.exp(-(((wave - b.r) / 1.6) ** 2));
      const on = clamp(age / 200) * (1 - smooth(leaving / 250)), beat = calm ? 0.8 : 0.72 + 0.28 * Math.sin(clock * 2.4 + b.phase);
      g.globalCompositeOperation = 'lighter';
      spread(glows.get(b.color), b.x - 0.5, b.y - 0.5, c * (0.95 + 0.7 * flare), on * (0.75 * beat + 0.5 * flare));
      g.globalCompositeOperation = 'source-over';
      g.globalAlpha = on;
      g.fillStyle = paint(b.color, SNOW, 0.25 + 0.4 * beat + 0.3 * flare);
      g.beginPath();
      g.arc(b.x - 0.5, b.y - 0.5, c * 0.095 * (1 + 0.5 * flare), 0, 2 * Math.PI);
      g.fill();
    }

    // Presents: a puzzle's squares, tied up with ribbon.
    for (const p of gifts) {
      const v = (t - STAR - p.at) / 520;
      if (v <= 0) continue;
      const u = clamp(v), high = u < 0.6 ? 1 - (u / 0.6) ** 2 : 0.09 * Math.sin(((u - 0.6) / 0.4) * Math.PI);
      const squash = u > 0.6 ? 1 - 0.14 * Math.sin(clamp((u - 0.6) / 0.25) * Math.PI) : 1;
      const base = near(p.x + p.s / 2) + c * 0.22;
      g.save();
      g.globalAlpha = 1 - smooth(leaving / 300);
      g.translate(p.x + p.s / 2, base - high * (base + p.s));
      g.rotate(p.tilt);
      g.scale(2 - squash, squash);
      g.fillStyle = paint(TRIM);
      g.fillRect(-p.s / 2 - 1.5, -p.s - 1.5, p.s + 3, p.s + 3);
      g.fillStyle = paint(p.wrap, TRIM, 0.12);
      g.fillRect(-p.s / 2, -p.s, p.s, p.s);
      g.fillStyle = paint(p.bow, SNOW, 0.35);
      g.fillRect(-p.s * 0.08, -p.s, p.s * 0.16, p.s);
      g.fillRect(-p.s / 2, -p.s * 0.62, p.s, p.s * 0.16);
      for (const side of [-1, 1]) { // the bow
        g.beginPath();
        g.moveTo(0, -p.s);
        g.lineTo(side * p.s * 0.3, -p.s * 1.26);
        g.lineTo(side * p.s * 0.34, -p.s * 1.02);
        g.fill();
      }
      g.restore();
    }

    g.fillStyle = paint(SNOW);
    fall(before);
    fall(flurry, soft);
    // What fell in the night, there when it's light.
    if (leaving > 0) {
      g.globalAlpha = smooth(leaving / 700);
      const much = 1 - smooth((t - MELT) / 850), a = mine(0);
      for (const d of onPage) lie(d, d.x, d.y - scrollY, much, DAY);
      lie(onMark, a.x + onMark.x, a.y + onMark.y, much, DAY);
    }
    g.globalAlpha = 1;
  };

  stage.add([night, canvas]);
  if (calm) {
    // One picture, finished, that comes and goes.
    stage.dress(mark, { transition: 'opacity 500ms', opacity: '0' });
    draw(DAWN - 1);
    night.style.opacity = '1';
    await stage.still([night, canvas], { leaving: () => { mark.style.opacity = ''; } });
    return;
  }
  await stage.run(OVER, (t) => {
    draw(t);
    if (!mark.style.opacity) { stage.dress(mark, { opacity: '0' }); selector(squares)(0); } // the canvas has it now
  });
}
