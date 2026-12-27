// @ts-nocheck: from before these were typed (docs/wordmark.md)
// CATAMARAN: from the Tamil kattumaram, "tied wood": a raft of logs. Before dawn
// the tide comes in over the page. The wordmark is lashed into a raft of three
// logs, CAT, AMA and RAN, and its wake draws a kolam, of the kind called sikku: a
// line round every dot, back to where it began. In Tamil Nadu it's mostly women
// who draw them, at the door before dawn, by custom in rice flour; one drawn on
// the sea is made up here. When it's done the sun comes up, it has its border of
// kaavi, a red earth, and the tide takes it away.

import { clamp, mix, smooth } from './motion.mjs';
import { eachLetter, selector, settled, visible } from './page.mjs';
import { NOISE, printer } from './webgl.mjs';

const BAY = `${NOISE}
uniform float t, D, late, edge, ebb, dawn, bloom, since;
uniform vec2 heart, cells;
uniform sampler2D field, under, powder, drawn;
float two(vec2 p) { return n(p) * 0.65 + n(p * 2.03 + 17.0) * 0.35; }
float surf(float y, float at) { return at + sin(y * 0.006 + 1.3) * 26.0 + sin(y * 0.017 - t * 0.7) * 12.0 + (n(vec2(y * 0.021, t * 0.5)) - 0.5) * 46.0 + (n(vec2(y * 0.075, t * 0.8 + 9.0)) - 0.5) * 15.0; }
float lace(vec2 p, float w) { float a = n(p), b = n(p * 1.9 + 31.0); return 1.0 - smoothstep(w, w + 0.055, abs(a - b)); } // foam: the seams between bubbles
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  // The water's to the right of its edge as it comes in, and as it goes.
  float x = edge > ebb ? surf(p.y, edge) : ebb > -400.0 ? surf(p.y + 300.0, ebb) : -500.0, into = p.x - x;
  float wet = smoothstep(-1.5, 1.5, into);
  float damp = smoothstep(-90.0, 0.0, into) * 0.13; // the page ahead of it, and where it has just been
  if (wet == 0.0) { gl_FragColor = vec4(vec3(0.05, 0.16, 0.24) * damp, damp); return; }
  vec4 f = texture2D(field, uv);
  float far = f.r * D, ago = t - texture2D(field, (floor(uv * cells) + 0.5) / cells).g * late;
  // Ripples off the line: they keep its shape, and go out from it.
  float front = 74.0 * (1.0 - exp(-max(0.0, ago) * 0.95));
  float ring = far / 13.0 - ago * 0.55;
  float on = step(0.0, ago) * (1.0 - smoothstep(front - 16.0, front, far)) * smoothstep(3.0, 11.0, far) * exp(-far / 62.0) * 1.35;
  float crest = pow(0.5 + 0.5 * cos(ring * 6.2832), 5.0);
  float calm = 0.36 + 0.64 * exp(-max(0.0, ago) * 0.8);
  // The swell, long and slow, lit along its backs.
  vec2 q = p * 0.0042 + vec2(-t * 0.09, t * 0.03);
  float swell = fbm(q + n(q * 1.7 + 4.0) * 0.8), fine = fbm(vec2(p.x * 0.011 - t * 0.33, p.y * 0.032 + t * 0.05));
  float right = uv.x + (swell - 0.5) * 0.5 + (0.5 - abs(uv.y - 0.62)) * 0.25;
  float sun = dawn * smoothstep(1.35 - 1.65 * dawn, 1.6 - 0.72 * dawn, right);
  vec3 night = mix(vec3(0.020, 0.052, 0.125), vec3(0.030, 0.120, 0.215), smoothstep(0.25, 0.75, swell));
  vec3 day = mix(vec3(0.020, 0.205, 0.300), vec3(0.055, 0.370, 0.430), smoothstep(0.25, 0.75, swell));
  vec3 c = mix(night, day, dawn * 0.85);
  c = mix(c, mix(vec3(0.150, 0.130, 0.270), vec3(0.330, 0.170, 0.310), swell), sun * 0.85);
  c = mix(c, mix(vec3(0.86, 0.38, 0.36), vec3(1.0, 0.74, 0.44), smoothstep(0.48, 0.78, fine)), sun * smoothstep(0.34, 0.74, fine) * 0.85);
  c += vec3(0.30, 0.42, 0.52) * smoothstep(0.60, 0.80, fine) * (0.13 + 0.12 * dawn);
  // The page, gone under.
  vec2 bend = vec2(fine - 0.5, swell - 0.5) * 13.0 + vec2(crest - 0.3) * on * 2.6;
  float sunk = texture2D(under, uv + bend * vec2(1.0, -1.0) / size).r;
  c = mix(c, c * 1.5 + vec3(0.10, 0.17, 0.22), sunk * 0.42 * exp(-since * 0.85));
  c += vec3(0.42, 0.62, 0.72) * crest * on * calm * 0.34;
  // Its border, out from where the line closed.
  vec4 dust = texture2D(powder, uv);
  float reach = bloom - distance(p, heart), grain = texture2D(noise, p / 256.0 * 0.9).g;
  float fall = smoothstep(0.0, 1.0, reach / 130.0 + (grain - 0.75) * 0.9) * smoothstep(3.0, 9.0, far);
  vec3 tone = dust.a > 0.01 ? dust.rgb / dust.a : vec3(0.0);
  c = mix(c, tone * (0.86 + 0.22 * grain) * (0.9 + 0.2 * swell), dust.a * fall * 0.9);
  c += vec3(1.0, 0.86, 0.6) * exp(-abs(reach) / 34.0) * step(0.5, bloom) * 0.34 * smoothstep(0.0, 60.0, far + 30.0);
  // The line and its dots, afloat, and shivering a little.
  vec4 l = texture2D(drawn, uv + vec2(fine - 0.5, swell - 0.5) * vec2(5.0, -4.0) * (0.35 + 0.65 * dawn) / size);
  c = c * (1.0 - l.a) + l.rgb;
  // Foam at the edge, in rows.
  if (into < 420.0) {
    float near = into + (n(p * 0.03) - 0.5) * 26.0;
    float foam = max(1.0 - smoothstep(1.0, 9.0, into), lace(p * 0.05 + vec2(t * 0.3, 0.0), 0.20 * exp(-max(near, 0.0) / 22.0) + 0.045 * exp(-max(near, 0.0) / 80.0)) * exp(-max(near, 0.0) / 62.0));
    foam = max(foam, 0.4 * lace(p * 0.03 - vec2(t * 0.2, 4.0), 0.035) * smoothstep(60.0, 110.0, near) * exp(-max(near - 100.0, 0.0) / 60.0));
    c = mix(c, mix(vec3(0.80, 0.90, 0.95), vec3(1.0, 0.95, 0.89), dawn), clamp(foam, 0.0, 1.0) * 0.95);
  }
  c += (grain - 0.5) * 0.014;
  gl_FragColor = mix(vec4(vec3(0.05, 0.16, 0.24) * damp, damp), vec4(c, 1.0), wet);
}`;

// The line, in rice flour: where.x across it, where.y along.
const FLOUR = `precision highp float;
varying vec2 where; varying vec4 color; uniform sampler2D all;
void main() {
  float g = texture2D(all, gl_FragCoord.xy / 256.0 * 0.7).r * 0.6 + texture2D(all, gl_FragCoord.xy / 256.0 * 0.31 + 0.4).g * 0.4;
  float k = abs(where.x), a = color.a < 0.5 ? exp(-k * k * 4.0) * color.a : 1.0 - smoothstep(0.62, 0.98, k + (g - 0.5) * 0.62);
  gl_FragColor = vec4(color.rgb * (color.a < 0.5 ? 1.0 : 0.9 + 0.14 * g), 1.0) * a * (color.a < 0.5 ? 1.0 : color.a);
}`;

// The kolam, by the page's shape: so many dots by so many. The line
// goes round every dot, and crosses itself halfway between two, but where there's
// a wall between them: to the right of a dot (0) or under it (1). Each wall is
// mirrored both ways. These each make a single line; most others would make a few.
const KOLAMS = {
  wide: { m: 5, n: 3, walls: [[1, 0, 0], [1, 0, 1]] },
  tall: { m: 3, n: 7, walls: [[0, 0, 0], [0, 2, 0], [0, 1, 1]] },
  square: { m: 3, n: 5, walls: [] },
};

const SIDES = [[1, 0], [0, 1], [-1, 0], [0, -1]]; // right, down, left, up

const wallsOf = ({ m, n, walls }) => new Set(walls.flatMap(([x, y, d]) => [x, m - 2 + d - x].flatMap((a) => [y, n - 1 - d - y].map((b) => `${a},${b},${d}`))));

// The line, as the arcs it's made of: round which dot, from which side, which way
// and how far, in quarters.
function kolamLine({ m, n, walls }) {
  const shut = wallsOf({ m, n, walls });
  const open = (x, y, s) => {
    const [a, b] = [x - (s === 2), y - (s === 3)];
    return a >= 0 && b >= 0 && (s % 2 ? b < n - 1 : a < m - 1) && !shut.has(`${a},${b},${s % 2}`);
  };
  let x = 0, y = 0, s = open(0, 0, 0) ? 0 : 1, way = 1;
  const arcs = [], start = `${x},${y},${s},${way}`;
  do {
    let q = 1;
    while (!open(x, y, (s + way * q + 8) % 4)) q++;
    arcs.push({ x, y, s, way, q });
    const out = (s + way * q + 8) % 4;
    x += SIDES[out][0]; y += SIDES[out][1]; s = (out + 2) % 4; way = -way;
  } while (`${x},${y},${s},${way}` !== start);
  return arcs;
}

// Points along it, about so far apart, with the dots d apart.
function kolamPoints(arcs, d, step) {
  const pts = [], h = d / 2;
  for (const { x, y, s, way, q } of arcs) {
    const sweep = q * Math.PI / 2, k = Math.ceil(sweep * h * 0.8 / step);
    for (let i = 0; i < k; i++) {
      const u = sweep * i / k, near = Math.min(u, sweep - u), r = h * Math.SQRT1_2 / Math.cos(Math.max(0, Math.PI / 4 - near));
      const a = s * Math.PI / 2 + way * u;
      pts.push([x * d + Math.cos(a) * r, y * d + Math.sin(a) * r]);
    }
  }
  return pts;
}

// The raft, bow to the right, a square to 100, after a three-log one in T. R.
// Menon's survey (FAO, BOBP/WP/2, 1980), but as wide as its letters need: the
// middle log longer aft, all of them drawn in to one slim prow, ropes fore and
// aft, the paddle it's steered by, and a lateen sail between two bamboos.
function kattumaram() {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = (html) => { const el = document.createElementNS(NS, 'svg'); el.setAttribute('viewBox', '-400 -400 800 800'); Object.assign(el.style, { position: 'absolute', left: '0', top: '0', overflow: 'visible' }); el.innerHTML = html; return el; };
  const log = (path, k) => `<path d="${path}" fill="url(#wood${k})" stroke="#3b2214" stroke-width="3" stroke-linejoin="round"/>`;
  const outer = (s) => `M-200 ${-147 * s}Q-216 ${-100 * s} -200 ${-54 * s}L130 ${-54 * s}Q226 ${-50 * s} 300 ${-20 * s}L300 ${-60 * s}Q236 ${-138 * s} 130 ${-147 * s}Z`;
  const grain = (list) => list.map((d) => `<path d="${d}" fill="none" stroke="#4a2a17" stroke-opacity=".38" stroke-width="2.4"/>`).join('');
  const rope = (x, h) => [-15, -5, 5, 15].map((d, i) => `<path d="M${x + d} ${-h}Q${x + d + 6} 0 ${x + d} ${h}" fill="none" stroke="${i % 2 ? '#c9a562' : '#ecd49c'}" stroke-width="8" stroke-linecap="round"/>`).join('') + Array.from({ length: Math.floor(h / 10) }, (_, i) => `<path d="M${x - 17} ${-h + 10 + i * 20}l38 -8" stroke="#7d5a2a" stroke-width="2" stroke-opacity=".6"/>`).join('');
  const bamboo = (path, w) => `<path d="${path}" fill="none" stroke="#3b2214" stroke-width="${w + 5}" stroke-linecap="round"/><path d="${path}" fill="none" stroke="#dcb872" stroke-width="${w}" stroke-linecap="round" stroke-dasharray="46 5"/>`;
  const hull = 'M-200 -147L130 -147Q236 -138 300 -60Q384 -26 420 0Q384 26 300 60Q236 138 130 147L-200 147L-200 50L-262 46L-262 -46L-200 -50Z';
  const wake = (s) => `<path d="M424 0Q372 ${60 * s} 306 ${98 * s}Q226 ${176 * s} 90 ${196 * s}Q-20 ${212 * s} -150 ${216 * s}" stroke-width="11" opacity=".8"/><path d="M300 ${140 * s}Q190 ${224 * s} -40 ${250 * s}" stroke-width="6" opacity=".4"/>`;
  const low = svg(`<defs>${[['#85563a', '#b98559', '#74482c'], ['#8f5f3b', '#c79660', '#7f5030'], ['#80522f', '#b17d4d', '#6b4225']].map((c, k) => `<linearGradient id="wood${k}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${c[0]}"/><stop offset=".42" stop-color="${c[1]}"/><stop offset="1" stop-color="${c[2]}"/></linearGradient>`).join('')}</defs>
    <g class="wake" fill="none" stroke="#eaf6fa" stroke-linecap="round">${wake(1)}${wake(-1)}</g>
    <g class="shade"><path d="${hull}" fill="#010a14" opacity=".42"/></g>
    <g class="wood">${log(outer(1), 0)}${log(outer(-1), 2)}${log('M-262 -46Q-278 0 -262 46L130 46Q226 40 300 18L300 -18Q226 -40 130 -46Z', 1)}
      ${grain([1, -1].flatMap((s) => [`M-190 ${-128 * s}Q0 ${-134 * s} 140 ${-128 * s}Q220 ${-118 * s} 286 ${-56 * s}`, `M-186 ${-72 * s}Q0 ${-66 * s} 140 ${-74 * s}Q220 ${-70 * s} 290 ${-34 * s}`]).concat(['M-250 -24Q0 -30 140 -22Q230 -16 290 -8', 'M-252 20Q0 26 140 20Q230 16 290 8']))}
      ${log('M284 -62Q304 -70 318 -48Q384 -24 420 0Q384 24 318 48Q304 70 284 62L296 0Z', 1)}${grain(['M320 -30Q372 -14 396 0Q372 14 320 30', 'M322 -12Q350 -5 362 0Q350 5 322 12'])}</g>`);
  const high = svg(`<g class="ropes">${rope(-174, 150)}${rope(276, 84)}</g>
    <g class="oar"><path d="M-150 -108L-398 -152Q-416 -128 -406 -98L-150 -96Z" fill="#c99a5e" stroke="#3b2214" stroke-width="4" stroke-linejoin="round"/><path d="M-176 -104L-392 -128" stroke="#7d5a2a" stroke-width="2.4" stroke-opacity=".6"/></g>
    <g class="sail"><path d="M250 0Q130 -260 -80 -372Q-176 -270 -184 -150Q20 -190 250 0Z" fill="#010a14" opacity=".28"/>
      ${bamboo('M92 0L112 -196', 9)}
      <path d="M262 0Q140 -252 -84 -362Q-196 -262 -190 -138Q30 -160 262 0Z" fill="url(#cloth)" stroke="#3f190f" stroke-width="4" stroke-linejoin="round"/>
      <path d="M186 -122Q60 -182 -186 -196M100 -232Q-20 -266 -178 -254M226 -60Q100 -142 -110 -148" fill="none" stroke="#3f190f" stroke-opacity=".5" stroke-width="3.4"/>
      ${bamboo('M284 14Q148 -262 -102 -374', 8)}${bamboo('M268 6Q34 -152 -204 -136', 6)}
      <path d="M-196 -136L-168 40" stroke="#ecd49c" stroke-width="3.4"/></g>
    <defs><linearGradient id="cloth" x1="0.8" y1="0" x2="0.1" y2="1"><stop offset="0" stop-color="#5a2518"/><stop offset=".45" stop-color="#a0502f"/><stop offset=".72" stop-color="#8a4027"/><stop offset="1" stop-color="#552216"/></linearGradient></defs>`);
  return { low, high };
}

export const covers = true;

/** @type {import('./stage.mjs').Play} */
export async function play({ stage, mark, squares, letters, calm }) {
  await settled();
  // The water's soft; the raft isn't in it.
  const { canvas, W, H, dpr, program, texture, draw, bits, sheet, noise } = printer(stage, { finest: 1.5, most: 5e6 });
  const raft = document.createElement('div');
  Object.assign(raft.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', zIndex: '62', pointerEvents: 'none' });
  stage.undo(() => { mark.style.opacity = ''; });
  selector(squares)(0);
  const bay = program(BAY), flour = program(FLOUR, true), blank = program('void main() { gl_FragColor = vec4(0.0); }'), lines = sheet();
  const FULL = 2.9, LASH = 2.35, CAST = 3.45, ON = 4.4, SHUT = 10.1, NEAR = 12.1, EBB = 12.2, HOME = 13.2, END = 15.2;
  const tide = (v) => clamp(v) - 0.07 * Math.sin(clamp(v) * 6.2832 * 3) * (1 - clamp(v) ** 4); // up a little, back less, and up again

  // ---------- the kolam ----------
  const kolam = KOLAMS[W >= H * 0.95 ? 'wide' : W > H * 0.62 ? 'square' : 'tall'], { m, n } = kolam;
  const d = Math.min((W * 0.94) / (m - 1 + 0.76), (H * 0.95) / (n - 1 + 0.76)); // from dot to dot
  const X = (W - (m - 1) * d) / 2, Y = (H - (n - 1) * d) / 2;
  const loop = kolamPoints(kolamLine(kolam), d, 5).map(([x, y]) => [x + X, y + Y]);
  const spots = mark.getBoundingClientRect(), slots = squares.map((s) => s.getBoundingClientRect()), w = slots[1].left - slots[0].left;
  const G = [Math.max(spots.left + w * 2.6, spots.left + spots.width * 0.4), slots[0].top + w * 1.72]; // where it's lashed

  // Where it joins the line and where it leaves it, both near the wordmark.
  const N = loop.length, dir = (P, i) => { const a = P[(i + N - 2) % N], b = P[(i + 2) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / l, (b[1] - a[1]) / l]; };
  let best = { cost: Infinity };
  for (const P of [loop, [...loop].reverse()]) {
    for (let i = 0; i < N; i += 5) {
      const go = (j, s) => { const [x, y] = P[j % N], v = dir(P, j % N), l = Math.hypot(x - G[0], y - G[1]) || 1; return Math.abs(l - d * 0.8) - s * 0.9 * d * (v[0] * (x - G[0]) + v[1] * (y - G[1])) / l; };
      const a = go(i, 1);
      if (a > best.cost) continue;
      for (let s = 0.36; s < 0.52; s += 0.02) { const cost = a + go(i + Math.round(s * N), -1); if (cost < best.cost) best = { cost, P, i, s }; }
    }
  }
  const P = Array.from({ length: N + 1 }, (_, j) => best.P[(best.i + j) % N]), S = best.s; // it lays the line as far as S; the rest runs to meet it
  const at = (s) => { const v = clamp(s) * N, j = Math.min(N - 1, Math.floor(v)), f = v - j; return [mix(P[j][0], P[j + 1][0], f), mix(P[j][1], P[j + 1][1], f)]; };
  const gone = (t) => { const v = clamp((t - ON) / (SHUT - ON)); return S * mix(v, smooth(v), 0.25); };
  const rest = (t) => 1 - (1 - S) * clamp((t - ON - 0.15) / (SHUT - ON - 0.15)) ** 1.45;
  const passed = new Float32Array(N + 1).fill(99);
  for (let t = ON; t <= SHUT + 0.01; t += 0.01) {
    const a = Math.floor(gone(t) * N), b = Math.ceil(rest(t) * N);
    for (let j = a; j >= 0 && passed[j] > 90; j--) passed[j] = t;
    for (let j = b; j <= N && passed[j] > 90; j++) passed[j] = t;
  }

  // How far each place is from the line, and when it goes by: some rows a frame,
  // as it isn't needed till the raft's on its way.
  const fw = Math.ceil(W / 4), fh = Math.ceil(H / 4), D = d * 0.6, data = new Uint8Array(fw * fh * 4), some = P.map((q, j) => [q[0], q[1], passed[j]]).filter((_, j) => j % 2 === 0);
  let field = texture({ w: 1, h: 1, data: new Uint8Array([255, 255, 0, 255]) }), measured = 0;
  const measure = (rows) => {
    const to = Math.min(fh, measured + rows);
    for (; measured < to; measured++) for (let x = 0; x < fw; x++) {
      const px = (x + 0.5) * W / fw, py = (measured + 0.5) * H / fh;
      let near = 1e9, when = 0;
      for (const q of some) { const v = (q[0] - px) ** 2 + (q[1] - py) ** 2; if (v < near) { near = v; when = q[2]; } }
      data.set([Math.min(255, Math.sqrt(near) / D * 255), when / END * 255, 0, 255], ((fh - 1 - measured) * fw + x) * 4);
    }
    if (measured === fh) field = texture({ w: fw, h: fh, data });
  };
  const paper = (scale) => { const el = Object.assign(document.createElement('canvas'), { width: Math.round(W * scale), height: Math.round(H * scale) }), g = el.getContext('2d'); g.scale(scale, scale); return [el, g]; };
  // Its border, of kaavi: round the outside of it all, so not in the gaps between
  // four dots with no wall between any of them.
  const [dyes, dye] = paper(1);
  const outline = new Path2D(); loop.forEach(([x, y], i) => (i ? outline.lineTo(x, y) : outline.moveTo(x, y))); outline.closePath();
  dye.strokeStyle = '#9c3f27'; dye.lineWidth = d * 0.2; dye.lineJoin = 'round';
  dye.stroke(outline);
  dye.globalCompositeOperation = 'destination-out';
  dye.fill(outline, 'evenodd');
  const shut = wallsOf(kolam);
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < m - 1; x++) {
    if (![[x, y, 0], [x, y + 1, 0], [x, y, 1], [x + 1, y, 1]].some((q) => shut.has(q.join()))) dye.fillRect(X + x * d, Y + y * d, d, d);
  }
  // The page, as it's seen from over the water.
  const [seen, ink] = paper(dpr);
  ink.fillStyle = '#000'; ink.fillRect(0, 0, W, H);
  ink.fillStyle = ink.strokeStyle = '#fff';
  for (const el of visible('.home .thumb')) for (const sq of el.querySelectorAll('rect[class]')) { const r = sq.getBoundingClientRect(); ink.globalAlpha = sq.matches('.b') ? 1 : 0.4; ink.fillRect(r.left, r.top, r.width, r.height); }
  ink.globalAlpha = 1;
  eachLetter(({ ch, look, r }) => { ink.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`; ink.fillText(ch, r.left, r.top + ink.measureText('H').fontBoundingBoxAscent); });
  const under = texture(seen), powder = texture(dyes);

  // The line as a ribbon, whole; as much of it is drawn as has been laid.
  const LINE = Math.max(4, Math.min(7.5, d * 0.034));
  const ribbon = (half, [r, g, b, a]) => {
    const out = new Float32Array(N * 48);
    let o = 0;
    const side = (j, s) => { const a = P[(j + N - 1) % N], b = P[(j + 1) % N], l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; return [P[j][0] - ((b[1] - a[1]) / l) * half * s, P[j][1] + ((b[0] - a[0]) / l) * half * s]; };
    for (let j = 0; j < N; j++) for (const [i, s] of [[j, -1], [j, 1], [j + 1, -1], [j + 1, -1], [j, 1], [j + 1, 1]]) {
      const [x, y] = side(i, s);
      out.set([x / W * 2 - 1, 1 - y / H * 2, s, i / N, r, g, b, a], o); o += 8;
    }
    return out;
  };
  const white = ribbon(LINE / 2 + 0.6, [1, 0.985, 0.95, 1]), glow = ribbon(LINE * 2.1, [0.55, 0.8, 0.92, 0.3]);
  const laid = (t) => { const a = t >= SHUT ? N : Math.floor(gone(t) * N), b = Math.ceil(rest(t) * N); for (const line of [glow, white]) { if (t > ON && a) bits(flour, noise, line, a); if (b < N && a < N) bits(flour, noise, line.subarray(b * 48), N - b); } };
  // The dots, let fall ahead of the raft.
  const dots = []; for (let y = 0; y < n; y++) for (let x = 0; x < m; x++) { const c = [X + x * d, Y + y * d]; dots.push([...c, CAST - 0.6 + Math.hypot(c[0] - G[0], c[1] - G[1]) / Math.hypot(W, H) * 1.5]); }
  const pulli = new Float32Array((dots.length + 1) * 48 * 11);

  // ---------- the raft ----------
  const { low, high } = kattumaram(), px = w / 100;
  for (const el of [low, high]) Object.assign(el.style, { width: `${800 * px}px`, height: `${800 * px}px`, left: `${-400 * px}px`, top: `${-400 * px}px` });
  const look = getComputedStyle(mark), tint = getComputedStyle(squares[1]).backgroundColor, sel = getComputedStyle(squares[0], '::before');
  const tiles = letters.map((b, i) => {
    const el = document.createElement('div'), r = slots[i], own = getComputedStyle(squares[i]);
    el.textContent = b.textContent;
    Object.assign(el.style, { position: 'absolute', left: `${-r.width / 2}px`, top: `${-r.height / 2}px`, width: `${r.width}px`, height: `${r.height}px`, display: 'grid', placeItems: 'center', boxSizing: 'border-box', paddingTop: own.paddingTop, font: look.font, color: own.color, background: i ? tint : 'none', isolation: 'isolate' });
    return el;
  });
  // The first is the yellow tile, with the number on it till it's tied.
  const yellow = document.createElement('div'), number = document.createElement('div'), one = squares[0].querySelector('i'), its = getComputedStyle(one);
  Object.assign(yellow.style, { position: 'absolute', zIndex: '-1', background: sel.backgroundColor, boxShadow: sel.boxShadow });
  Object.assign(number.style, { position: 'absolute', left: its.left, top: its.top, font: its.font, color: its.color });
  number.textContent = one.textContent;
  tiles[0].append(yellow, number);
  raft.append(low, ...tiles, high);
  const [wake, shade, wood, ropes, oar, sail] = ['.wake', '.shade', '.wood', '.ropes', '.oar', '.sail'].map((q) => raft.querySelector(q));
  const SCALE = Math.min(1, (d * 0.5) / (5.4 * w));
  const curve = (a, va, b, vb, T) => (t) => { const v = clamp(t / T), v2 = v * v, v3 = v2 * v; return [0, 1].map((i) => (2 * v3 - 3 * v2 + 1) * a[i] + (v3 - 2 * v2 + v) * T * va[i] + (3 * v2 - 2 * v3) * b[i] + (v3 - v2) * T * vb[i]); };
  const speed = (t) => { const a = at(gone(t - 0.02)), b = at(gone(t + 0.02)); return [(b[0] - a[0]) / 0.04, (b[1] - a[1]) / 0.04]; };
  const v0 = speed(ON + 0.03), v1 = speed(SHUT - 0.03);
  const out = curve(G, [60, 0], at(0), v0, ON - CAST), back = curve(at(S), v1, G, [70, 0], NEAR - SHUT);
  const where = (t) => (t < CAST ? [G[0] + (t - CAST) * 60, G[1]] : t < ON ? out(t - CAST) : t < SHUT ? at(gone(t)) : t < NEAR ? back(t - SHUT) : [G[0] + (t - NEAR) * 70, G[1]]);
  const facing = (t) => { const e = 0.07, a = where(t - e), b = where(t + e); return Math.atan2(b[1] - a[1], b[0] - a[0]); };
  const near = (a) => Math.atan2(Math.sin(a), Math.cos(a));

  const place = (t) => {
    const tied = smooth((t - LASH) / 0.75) * (1 - smooth((t - HOME) / 0.8)), afloat = smooth((t - CAST) / 0.8) * (1 - smooth((t - NEAR + 0.75) / 0.75));
    const [x, y] = t < CAST ? G : t > NEAR ? G : where(t), a = t < CAST || t > NEAR ? 0 : facing(t), turning = t < CAST || t > NEAR ? 0 : near(facing(t + 0.12) - facing(t - 0.12));
    const scale = mix(1, SCALE, afloat), roll = Math.sin(t * 5.1) * 0.025 * afloat;
    const calmly = near(a) * Math.min(1, afloat * 6); // level as it's tied and untied
    raft.style.transform = `translate(${x}px,${y}px) rotate(${calmly + roll}rad) scale(${scale})`;
    const built = smooth((t - LASH - 0.45) / 0.45) * (1 - smooth((t - HOME) / 0.35)), roped = smooth((t - LASH - 0.8) / 0.35) * (1 - smooth((t - HOME + 0.15) / 0.3));
    wood.style.opacity = built; wood.style.transform = `scale(${mix(0.5, 1, built)},${mix(0.8, 1, built)})`;
    ropes.style.opacity = roped; ropes.style.transform = `scale(1,${mix(0.2, 1, roped)})`;
    oar.style.opacity = roped; oar.style.transform = `translate(-150px,-102px) rotate(${-turning * 0.85 + Math.sin(t * 7) * 0.05}rad) translate(150px,102px)`;
    const sx = Math.sin(calmly + roll) * -8 + Math.cos(calmly) * 5, sy = Math.cos(calmly + roll) * 14;
    shade.style.opacity = built ** 3; shade.style.transform = `translate(${sx + 4}px,${sy + 6}px)`;
    wake.style.opacity = afloat * smooth((t - CAST) / 0.5) * 0.9;
    // The wind's off the land. The sail goes over as the raft turns across it.
    const lee = Math.sin(calmly) >= 0 ? 1 : -1, full = lee * smooth(Math.abs(Math.sin(calmly)) * 2.4 + 0.16), up = smooth((t - CAST + 0.1) / 0.6) * (1 - smooth((t - NEAR + 0.5) / 0.28));
    sail.style.opacity = Math.min(1, up * 2); sail.style.transform = `scale(${mix(0.55, 1, up)},${(-full || 0.05) * up * (0.92 + 0.05 * Math.sin(t * 8.3))})`;
    const inset = mix(1, 0.84, tied);
    tiles.forEach((el, i) => {
      const col = i % 3, row = Math.floor(i / 3), r = slots[i], lift = Math.sin(Math.PI * tied) * -w * 0.35 * (row === 0 ? 1 : 0.5);
      const from = [r.left + r.width / 2 - x, r.top + r.height / 2 - y], to = [(col - 1) * w, (row - 1) * w];
      el.style.transform = `translate(${mix(from[0], to[0], tied)}px,${mix(from[1], to[1], tied) + lift}px) scale(${inset})`;
      el.style.borderRadius = `${w * 0.16 * tied}px`;
    });
    yellow.style.inset = `${w * 0.07 * (1 - tied)}px`; yellow.style.borderRadius = `${w * 0.16}px`;
    number.style.opacity = 1 - tied;
    // The wordmark itself goes under with the page, and is back once they're home.
    if (!calm) mark.style.opacity = t < LASH ? '' : smooth((t - HOME - 0.8) / 0.4);
  };

  const frame = (t) => {
    if (measured < fh) measure(t < ON - 0.3 ? Math.ceil(fh / 70) : fh);
    const spread = clamp((t - SHUT) / 1.5);
    draw(blank, {}, lines);
    let dabs = 0, o = 0;
    const dab = (x, y, r, a) => { // round, in slices
      for (let i = 0; i < 11; i++) {
        const y0 = -1 + (2 * i) / 11, y1 = y0 + 2 / 11, h0 = Math.sqrt(Math.max(0, 1 - y0 * y0)), h1 = Math.sqrt(Math.max(0, 1 - y1 * y1));
        for (const [h, yy, s] of [[h0, y0, -1], [h0, y0, 1], [h1, y1, -1], [h1, y1, -1], [h0, y0, 1], [h1, y1, 1]]) { pulli.set([(x + h * s * r) / W * 2 - 1, 1 - (y + yy * r) / H * 2, 0, 0, 1, 0.985, 0.95, a], o); o += 8; }
        dabs++;
      }
    };
    for (const [x, y, when] of dots) { const v = clamp((t - when) / 0.35); if (v) dab(x, y, LINE * mix(2.6, 1.15, smooth(v)), mix(0.5, 1, v)); }
    if (t > ON && t < SHUT) dab(...at(rest(t)), LINE * 0.62, 1);
    if (dabs) bits(flour, noise, pulli, dabs);
    if (t > ON) laid(t);
    draw(bay, {
      t, D, late: END, field, cells: [fw, fh], under, powder, drawn: lines.face, heart: at(S),
      edge: mix(W + 110, -560, tide(t / FULL)), ebb: t <= EBB ? -500 : mix(-430, W + 150, tide((t - EBB) / (END - 0.2 - EBB))), since: Math.max(0, t - 1),
      dawn: 0.16 * smooth((t - ON) / 4) + 0.84 * smooth((t - SHUT + 0.8) / 2), bloom: t > SHUT ? (1 - (1 - spread) ** 2) * Math.hypot(W, H) * 1.12 : 0,
    });
    place(t);
  };
  if (calm) {
    // One picture, of it done and the raft beside it, that comes and goes.
    frame(EBB);
    stage.add([canvas, raft]);
    await stage.still([canvas, raft]);
    return;
  }
  frame(0);
  stage.add([canvas, raft]);
  await stage.run(END * 1000, (t) => frame(t / 1000));
}
