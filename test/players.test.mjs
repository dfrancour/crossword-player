// The players' colors (docs/player-colors.md): that each reads where it's used,
// that no two in a room look alike, that a player's own word and square show in
// any of them, and that the board keeps to the shades each player has.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { createPainter } from '../client/fx-paint.mjs';
import { COLORS, MAX_PLAYERS } from '../core/players.mjs';

const css = await readFile(new URL('../client/base.css', import.meta.url), 'utf8');

// The tokens each theme's block sets: light, then dark by the system's choice
// and by the page's.
const [light, system, dark] = [/^:root \{([^}]*)\}/m, /^  :root:not\(\[data-theme="light"\]\) \{([^}]*)\}/m, /^:root\[data-theme="dark"\] \{([^}]*)\}/m]
  .map((re) => Object.fromEntries([...css.match(re)[1].matchAll(/--([\w-]+):\s*([^;]+);/g)].map(([, k, v]) => [k, v])));
// What a theme ends up with: dark sets only what it changes, and a token may be another.
const inForce = (t) => Object.fromEntries(Object.keys(t).map((k) => { let v = t[k]; while (v.startsWith('var(')) v = t[v.slice(6, -1)]; return [k, v]; }));

// A token as OKLab, and how light it is (WCAG's relative luminance).
function lab(v) {
  if (Array.isArray(v)) return v;
  if (v === '#ffffff') return [1, 0, 0];
  const [, l, c, h] = v.match(/^oklch\(([\d.]+)% ([\d.]+) ([\d.]+)\)$/);
  return [l / 100, c * Math.cos((h * Math.PI) / 180), c * Math.sin((h * Math.PI) / 180)];
}
function linear(v) {
  const [L, a, b] = lab(v);
  const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s].map((c) => Math.min(1, Math.max(0, c)));
}
const luminance = (v) => { const rgb = linear(v); return [0.2126, 0.7152, 0.0722].reduce((sum, k, i) => sum + k * rgb[i], 0); };
const contrast = (a, b) => {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};
// How well white reads on a color, by APCA: WCAG's ratio prefers black letters
// on a purple where anyone can see that white reads better.
const white = (v) => {
  const y = linear(v).reduce((sum, c, i) => sum + [0.2126729, 0.7151522, 0.072175][i] * (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055) ** 2.4, 0);
  return ((1 - y ** 0.65) * 1.14 - 0.027) * 100;
};
// Two mixed as color-mix() does in srgb, as OKLab.
function mixed(a, part, b) {
  const [x, y] = [a, b].map((v) => linear(v).map((c) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055)));
  const [r, g, u] = x.map((c, i) => c * part + y[i] * (1 - part)).map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * u), m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * u), s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * u);
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s];
}
const apart = (a, b) => 100 * Math.hypot(...lab(a).map((v, i) => v - lab(b)[i]));
const all = Array.from({ length: MAX_PLAYERS }, (_, i) => i);

for (const [name, t] of [['light', inForce(light)], ['dark', inForce({ ...light, ...dark })]]) {
  test(`${name}: names read on the page, initials on a badge, letters on a tint`, () => {
    for (const i of all) {
      for (const on of ['bg', 'surface']) assert.ok(contrast(t[`p${i}-line`], t[on]) >= 4.5, `p${i}-line on ${on}: ${contrast(t[`p${i}-line`], t[on])}`);
      assert.ok(t['player-ink'] === '#ffffff' && white(t[`p${i}`]) >= 70, `white on p${i}: ${white(t[`p${i}`])}`);
      assert.ok(contrast(t.ink, t[`p${i}-tint`]) >= 4.5, `ink on p${i}-tint`);
    }
  });
  test(`${name}: no two players look alike, nor like what isn't a player`, () => {
    assert.equal(t.fill, t.p0); // what's pressed is the first player's: the site has one purple
    for (const i of all) {
      for (const j of all.slice(0, i)) {
        assert.ok(apart(t[`p${i}`], t[`p${j}`]) >= 10, `p${i} and p${j}`);
        assert.ok(apart(t[`p${i}-line`], t[`p${j}-line`]) >= 10, `p${i}-line and p${j}-line`);
        assert.ok(apart(t[`p${i}-tint`], t[`p${j}-tint`]) >= 6, `p${i}-tint and p${j}-tint`);
      }
      // A revealed letter is nobody's.
      assert.ok(apart(t[`p${i}-line`], t.right) >= 8, `p${i}-line and a revealed letter`);
      // The first player's is the site's own purple.
      for (const k of ['sel', 'nobody', ...(i ? ['accent'] : [])]) assert.ok(apart(t[`p${i}`], t[k]) >= 10, `p${i} and ${k}`);
      assert.ok(white(t.nobody) >= 70, 'white on a square nobody solved');
      // A solved word's outline shows on any square, and on the page.
      for (const on of ['bg', ...all.map((j) => `p${j}`)]) assert.ok(apart(t[`p${i}-rim`], t[on]) >= 10, `p${i}'s outline on ${on}`);
    }
  });
}

for (const [name, t] of [['light', inForce(light)], ['dark', inForce({ ...light, ...dark })]]) {
  test(`${name}: a player's own word shows in any color, their square in it, and the words that go with it`, () => {
    const part = css.match(/--linked: color-mix\(in srgb, var\(--word\) (\d+)%, var\(--cell\)\)/)[1] / 100;
    for (const i of all) {
      const word = t[`p${i}-tint`], linked = mixed(word, part, t.cell);
      for (const [k, v] of [['cell', t.cell], ['the word', word]]) assert.ok(apart(linked, v) >= 4.5, `p${i}'s linked and ${k}: ${apart(linked, v)}`);
      for (const k of ['cell', 'sel']) assert.ok(apart(word, t[k]) >= 8, `p${i}-tint and ${k}: ${apart(word, t[k])}`);
      for (const k of ['wrong', 'right']) assert.ok(contrast(word, t[k]) >= 3, `${k} on p${i}-tint: ${contrast(word, t[k])}`);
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

// Shades mixed where they're used are how there came to be a dozen a player.
test('no shade of a player’s color is mixed on the spot', async () => {
  const dir = new URL('../client/', import.meta.url);
  for (const file of (await readdir(dir)).filter((f) => /\.(css|m?js|html)$/.test(f))) {
    const text = await readFile(new URL(file, dir), 'utf8');
    for (const [i, line] of text.split('\n').entries()) {
      const mixed = line.includes('color-mix(') && /var\(--(p\d|pc|me|own)(-\w+)?\b/.test(line.slice(line.indexOf('color-mix(')));
      assert.ok(!mixed && !line.includes('oklch(from'), `${file}:${i + 1}: ${line.trim()}`);
    }
  }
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
  const look = Object.fromEntries(['bg', 'line', 'block', 'cell', 'word', 'sel', 'selInk', 'ink', 'num', 'wrong', 'muted', 'playerInk', 'pauseGround'].map((k) => [k, k]));
  const grid = { w: 3, h: 1, dpr: 1, d: 1, sq1: 40, ws: [40, 40, 40], hs: [40], most: 40, xs: [0, 41, 82], ys: [0], W: 124, H: 42 };
  const cells = [0, 1, 2].map((i) => [i, { v: 'ABC'[i], base: 'cell', bg: `solid${i}`, tint: `tint${i}`, own: `solid${i}`, solved: true }]);
  painter.take({ grid, look, cur: { x: 0, y: 0 }, cells });
  fills.length = letters.length = 0;
  painter.take({ scene: { ms: 5000, t0: performance.timeOrigin + performance.now() - ms, ...scene } });
  return { fills, letters };
}
const solid = (q) => /^solid/.test(q.color);

test('a solved board is replayed in the colors it stays in, its letters white throughout', () => {
  const turns = [0, 1, 2].map(() => [[0, null]]);
  for (const ms of [150, 360]) {
    const { fills, letters } = painted({ k: 'replay', turns, full: 5000 }, ms);
    assert.equal(fills.filter(solid).length, 3);
    assert.ok(letters.length === 3 && letters.every((q) => q.color === 'playerInk'));
  }
});

test('a wrong letter is replayed in red on a plain square, till it goes', () => {
  const turns = [[[0, 'X'], [1000, ''], [2000, null]], null, [[3000, null]]];
  const at = (ms) => { const { fills, letters } = painted({ k: 'replay', turns, full: 5000 }, ms); return [letters.map((q) => q.text + q.color), fills.some((q) => q.color === 'solid0')]; };
  assert.deepEqual(at(500), [['Xwrong'], false]);
  assert.deepEqual(at(1500), [[], false]);
  assert.deepEqual(at(2280), [['AplayerInk'], true]);
});

test('the finale is yellow in the tile’s ink, then the colors the board stays in, in white', () => {
  const f = { k: 'finale', from: { x: 0, y: 0 }, lit: [0, 0, 0], full: 200, burst: 600, ring: 300, far: 2, still: 1300, ms: 2000 };
  // Squares are drawn ahead of time but for the last one, which swells.
  const at = (ms) => { const { fills, letters } = painted(f, ms); return [fills.at(-1).color, fills.filter(solid).length, letters.map((q) => q.color)]; };
  assert.deepEqual(at(500), ['sel', 0, ['selInk']]);
  assert.deepEqual(at(1200), ['solid0', 1, ['playerInk']]);
});

test('for Replay the board stays as it is till the wave sets off', () => {
  const at = (ms) => painted({ k: 'wave', d: [0, 0, 0], step: 0, wait: 260, again: true }, ms);
  assert.deepEqual(at(100).letters.map((q) => q.color), ['playerInk', 'playerInk', 'playerInk']);
  assert.ok(at(100).fills.at(-1).alpha < 1, 'coming in over the squares');
  assert.equal(at(420).fills.at(-1).alpha, 1);
});

test('the wave that ends a solve is the solid at full strength, its letters in the ink for it', () => {
  const { fills, letters } = painted({ k: 'wave', d: [0, 0, 0], step: 0 }, 160);
  assert.equal(fills.filter((q) => solid(q) && q.alpha === 1).length, 3);
  assert.ok(letters.length === 3 && letters.every((q) => q.color === 'playerInk'));
});
