// The players' colors (docs/player-colors.md): that each reads where it's used,
// that no two in a room look alike, and that the board keeps to the two each
// player has, the solid and the tint.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createPainter } from '../client/fx-paint.mjs';
import { COLORS, MAX_PLAYERS } from '../core/room.mjs';

const css = await readFile(new URL('../client/style.css', import.meta.url), 'utf8');

// The tokens each theme's block sets: light, then dark by the system's choice
// and by the page's.
const [light, system, dark] = [/^:root \{([^}]*)\}/m, /^  :root:not\(\[data-theme="light"\]\) \{([^}]*)\}/m, /^:root\[data-theme="dark"\] \{([^}]*)\}/m]
  .map((re) => Object.fromEntries([...css.match(re)[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v])));

// A token as OKLab, and how light it is (WCAG's relative luminance).
function lab(v) {
  if (v === '#ffffff') return [1, 0, 0];
  const [, l, c, h] = v.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/);
  return [l / 100, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
}
function luminance(v) {
  const [L, a, b] = lab(v);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  const rgb = [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s];
  return [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * Math.min(1, Math.max(0, rgb[i])), 0);
}
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
const apart = (a, b) => 100 * Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
const all = Array.from({ length: MAX_PLAYERS }, (_, i) => i);

for (const [name, t] of [['light', light], ['dark', dark]]) {
  test(`${name}: names read on the page, initials on a badge, letters on a tint`, () => {
    for (const i of all) {
      for (const on of ['bg', 'surface', 'player-ink']) assert.ok(contrast(t[`p${i}`], t[on]) >= 4.5, `p${i} on ${on}: ${contrast(t[`p${i}`], t[on])}`);
      assert.ok(contrast(t.ink, t[`p${i}-tint`]) >= 4.5, `ink on p${i}-tint`);
    }
  });
  test(`${name}: no two players look alike, nor like the player's own word`, () => {
    for (const i of all) {
      for (const j of all.slice(0, i)) {
        assert.ok(apart(t[`p${i}`], t[`p${j}`]) >= 10, `p${i} and p${j}`);
        assert.ok(apart(t[`p${i}-tint`], t[`p${j}-tint`]) >= 6, `p${i}-tint and p${j}-tint`);
      }
      assert.ok(apart(t[`p${i}-tint`], t.word) >= 5, `p${i}-tint and word`);
    }
  });
}

test('dark is the same whether the system or the page chose it', () => assert.deepEqual(system, dark));

// They're in every saved room and every browser's list of rooms: one that
// changes leaves whoever had it without a tint, in a color that isn't drawn
// for dark mode.
test('the colors players are saved as stay as they are', () => {
  assert.deepEqual(COLORS, ['#0267c7', '#d05500', '#00713e', '#b72164', '#007f8a', '#713f11', '#769400', '#1d377b']);
});

// A third shade, mixed where it's used, is how there came to be a dozen a
// player. Only the outline of a partner's word is mixed, by --peer-line.
test('no shade of a player’s color is mixed on the spot', async () => {
  const dir = new URL('../client/', import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => /\.(css|m?js|html)$/.test(f))) {
    const text = await readFile(new URL(file, dir), 'utf8');
    for (const [i, line] of text.split('\n').entries()) {
      const mixed = line.includes('color-mix(') && /var\(--(p\d|pc|me|own)(-tint)?\b/.test(line.slice(line.indexOf('color-mix(')));
      assert.ok(!mixed || line.includes('var(--peer-line)'), `${file}:${i + 1}: ${line.trim()}`);
    }
  }
});

test('a wash is the tint', () => {
  assert.match(css, /^\.glow \{[^}]*background: var\(--pc-tint\);/m);
  assert.match(css, /@keyframes sweep \{[^}]*--wash: var\(--pc-tint\);/);
});

// What the painter puts down this long into a scene: fills and letters, each
// { color, alpha }. One row of three squares, each a player's, solved.
function painted(scene, ms) {
  const fills = [], letters = [];
  const context = (note) => new Proxy({ globalAlpha: 1 }, {
    get: (c, k) => (k in c ? c[k]
      : k === 'measureText' ? () => ({ fontBoundingBoxAscent: 8, fontBoundingBoxDescent: 2 })
        : k === 'fillRect' ? () => { if (note) fills.push({ color: c.fillStyle, alpha: c.globalAlpha }); }
          : k === 'fillText' ? (text) => { if (note) letters.push({ text, color: c.fillStyle, alpha: c.globalAlpha }); }
            : () => {}),
    set: (c, k, v) => { c[k] = v; return true; },
  });
  const canvas = (note) => { const c = context(note); return { getContext: () => c }; };
  const painter = createPainter(canvas(true), () => canvas(false), () => {});
  const look = Object.fromEntries(['bg', 'line', 'block', 'cell', 'word', 'sel', 'selInk', 'ink', 'num', 'wrong', 'muted', 'playerInk', 'pauseGround', 'pauseLine'].map((k) => [k, k]));
  const grid = { w: 3, h: 1, dpr: 1, d: 1, sq1: 40, ws: [40, 40, 40], hs: [40], most: 40, xs: [0, 41, 82], ys: [0], W: 124, H: 42 };
  const cells = [0, 1, 2].map((i) => [i, { v: 'ABC'[i], base: 'cell', bg: `tint${i}`, tint: `tint${i}`, own: `solid${i}`, solved: true }]);
  painter.take({ grid, look, cur: { x: 0, y: 0 }, cells });
  fills.length = letters.length = 0;
  painter.take({ scene: { ms: 5000, t0: performance.timeOrigin + performance.now() - ms, ...scene } });
  return { fills, letters };
}
const solid = (q) => /^solid/.test(q.color);

test('a solved board is replayed in tints, its letters landing in the solid', () => {
  const turns = [0, 1, 2].map(() => [[0, null]]), { fills, letters } = painted({ k: 'replay', turns, full: 5000 }, 150);
  assert.ok(!fills.some(solid), 'a square filled with the solid');
  assert.ok(fills.some((q) => /^tint/.test(q.color)));
  assert.ok(letters.length === 3 && letters.every(solid));
  assert.ok(painted({ k: 'replay', turns, full: 5000 }, 360).letters.every((q) => q.color === 'ink'), 'letters settle to ink');
});

test('a wrong letter is replayed in red on a plain square, till it goes', () => {
  const turns = [[[0, 'X'], [1000, ''], [2000, null]], null, [[3000, null]]];
  const at = (ms) => { const { fills, letters } = painted({ k: 'replay', turns, full: 5000 }, ms); return [letters.map((q) => q.text + q.color), fills.some((q) => q.color === 'tint0')]; };
  assert.deepEqual(at(500), [['Xwrong'], false]);
  assert.deepEqual(at(1500), [[], false]);
  assert.deepEqual(at(2280), [['Asolid0'], true]);
});

test('the wave that ends a solve is the solid at full strength, its letters in the ink for it', () => {
  const { fills, letters } = painted({ k: 'wave', d: [0, 0, 0], step: 0 }, 160);
  assert.equal(fills.filter((q) => solid(q) && q.alpha === 1).length, 3);
  assert.ok(letters.length === 3 && letters.every((q) => q.color === 'playerInk'));
});
