// @ts-nocheck: not typed (tsconfig.client.json)
// The wordmark's other words (client/home.js plays them). Each one does its
// thing to the page and resolves when it's over; home.js then types
// PALAVERED back. With reduced motion each still does something, but nothing
// moves.

import * as nav from './nav.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v) => Math.max(0, Math.min(1, v));
const smooth = (v) => { const x = clamp(v); return x * x * (3 - 2 * x); };
const smoothest = (v) => { const x = clamp(v); return mix(x, smooth(x), 0.55); }; // it's off at once, and only then eases
const mix = (a, b, v) => a + (b - a) * v;
const done = (anims) => Promise.all(anims.map((a) => a.finished.catch(() => {})));

// A frame at a time for this long: `frame` is given how far in it is, up to the end.
const run = (ms, frame) => new Promise((resolve, reject) => {
  const start = performance.now();
  const step = (now) => {
    const t = Math.min(ms, Math.max(0, now - start));
    try { frame(t); } catch (e) { reject(e); return; }
    if (t < ms) requestAnimationFrame(step); else resolve();
  };
  requestAnimationFrame(step);
});

// Colors as numbers, to run one into another: a style's, or a token's by name.
function colors() {
  const swatch = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const css = getComputedStyle(document.documentElement);
  return (c) => {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = c.startsWith('--') ? css.getPropertyValue(c).trim() : c;
    swatch.fillRect(0, 0, 1, 1);
    return [...swatch.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
}

// Each letter of the page's text on screen, but the wordmark's: what it is, how
// it's set, whose it is and where.
function eachLetter(each) {
  const walk = document.createTreeWalker(document.querySelector('.home'), NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walk.nextNode(); node; node = walk.nextNode()) {
    const el = node.parentElement;
    if (!node.data.trim() || el.closest('.wordmark, script, style, [hidden]')) continue;
    const look = getComputedStyle(el);
    for (let i = 0; i < node.data.length; i++) {
      if (!node.data[i].trim()) continue;
      range.setStart(node, i); range.setEnd(node, i + 1);
      const r = range.getBoundingClientRect();
      if (r.width && r.bottom > 0 && r.top < innerHeight) each({ ch: node.data[i], look, el, r });
    }
  }
}

// The board's spring, where the browser can run it.
function spring() {
  const s = getComputedStyle(document.documentElement).getPropertyValue('--spring').trim();
  return s && CSS.supports('animation-timing-function', s) ? s : 'cubic-bezier(0.2, 0.8, 0.2, 1.2)';
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

// While things lean or turn past the page's edges, no scrolling that way.
async function clipped(promise, prop = 'overflowX') {
  const html = document.documentElement;
  html.style[prop] = 'clip';
  try { return await promise; } finally { html.style[prop] = ''; }
}

// Only what's on screen, so nothing moves out of sight.
function visible(selector) {
  return [...document.querySelectorAll(selector)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width && r.bottom > 0 && r.top < innerHeight;
  });
}

// CROSSWIND: a gust crosses the page left to right. The wordmark's letters
// blow along their squares and spring back; everything else leans with it.
async function crosswind({ mark, letters, calm }) {
  if (calm) {
    await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 900, easing: 'ease-in-out' })));
    return;
  }
  const back = spring();
  const front = (el) => (el.getBoundingClientRect().left / innerWidth) * 260; // the gust reaches it
  const size = mark.querySelector('span').offsetWidth;
  const anims = [];
  for (const b of letters) {
    const out = `translate(${rand(0.45, 0.9) * size}px, ${rand(-0.12, 0.12) * size}px) rotate(${rand(8, 24)}deg)`;
    anims.push(b.animate([
      { transform: 'none', easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)' },
      { transform: out, offset: 0.22, easing: back },
      { transform: 'none' },
    ], { duration: 1500, delay: front(b) }));
  }
  for (const el of visible('.mark-clue, .lead, .shelf h2, .rows .row, .shelf-more, .upload, .foot a')) {
    anims.push(el.animate([
      { transform: 'none', easing: 'cubic-bezier(0.3, 0.6, 0.4, 1)' },
      { transform: `translateX(${rand(6, 14)}px) skewX(-3deg)`, offset: 0.25, easing: back },
      { transform: 'none' },
    ], { duration: 1300, delay: front(el) + 40 }));
  }
  // Streaks, so the gust is seen as well as felt.
  const ink = getComputedStyle(document.body).color;
  for (let i = 0; i < 9; i++) {
    const s = document.createElement('div');
    Object.assign(s.style, {
      position: 'fixed', left: '0', top: `${rand(6, 94)}vh`, width: `${rand(18, 34)}vw`, height: '1.5px',
      background: `linear-gradient(90deg, transparent, color-mix(in srgb, ${ink} 22%, transparent), transparent)`,
      pointerEvents: 'none', zIndex: '50', borderRadius: '1px',
    });
    document.body.append(s);
    const a = s.animate([{ transform: 'translateX(-40vw)' }, { transform: 'translateX(110vw)' }],
      { duration: rand(520, 800), delay: rand(0, 260), easing: 'cubic-bezier(0.4, 0, 0.6, 1)', fill: 'backwards' });
    a.finished.finally(() => s.remove()).catch(() => {});
    anims.push(a);
  }
  await clipped(done(anims));
}

// SCRAMBLED: the page's words shuffle, then sort themselves out, left to
// right; the wordmark's land on its own.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const anyLetter = () => ABC[Math.floor(Math.random() * 26)];
async function scrambled({ letters, word, calm }) {
  if (calm) {
    await wait(500);
    letters.forEach((b, i) => { b.textContent = word[i]; });
    return;
  }
  // Text on its own in its element only, and put back only if nothing else
  // has changed it meanwhile (a button that says Opening…, a row redrawn).
  const texts = visible('#open-label, .shelf h2, .row-title, .shelf-more span')
    .filter((el) => el.childNodes.length === 1 && el.firstChild.nodeType === Node.TEXT_NODE)
    .map((el) => ({ node: el.firstChild, text: el.firstChild.data, shown: el.firstChild.data }));
  const start = performance.now();
  const span = 1100;
  await new Promise((resolve) => {
    const tick = () => {
      const t = performance.now() - start;
      letters.forEach((b, i) => { b.textContent = t > 250 + i * 95 ? word[i] : anyLetter(); });
      for (const x of texts) {
        if (x.node.data !== x.shown) continue; // someone else's now
        const settled = Math.floor((t / span) * x.text.length);
        x.shown = [...x.text].map((ch, i) => {
          if (i < settled || !/\p{L}/u.test(ch)) return ch;
          const r = anyLetter();
          return ch === ch.toLowerCase() ? r.toLowerCase() : r;
        }).join('');
        x.node.data = x.shown;
      }
      if (t < span + 50) setTimeout(tick, 55);
      else {
        for (const x of texts) if (x.node.data === x.shown) x.node.data = x.text;
        resolve();
      }
    };
    tick();
  });
}

// BACKWARDS: the page turns over like a card, shows its back for a moment,
// and comes round again.
async function backwards({ calm }) {
  const page = document.querySelector('.home');
  page.style.transformOrigin = `50% ${innerHeight / 2 - page.getBoundingClientRect().top}px`; // the screen's middle
  const turn = 'cubic-bezier(0.6, 0, 0.25, 1)';
  const anim = calm
    ? page.animate([{ transform: 'scaleX(-1)' }, { transform: 'scaleX(-1)' }], { duration: 2200 })
    : page.animate([
      { transform: 'perspective(1400px) rotateY(0deg)', easing: turn },
      { transform: 'perspective(1400px) rotateY(180deg)', offset: 0.22 },
      { transform: 'perspective(1400px) rotateY(180deg)', offset: 0.75, easing: turn },
      { transform: 'perspective(1400px) rotateY(360deg)' },
    ], { duration: 3400 });
  try {
    await clipped(anim.finished);
  } finally {
    page.style.transformOrigin = '';
  }
}

// The wordmark's squares, which the page is laid out on (style.css), for the
// eggs that draw them (GRIDLINES, BLUEPRINT): a square and its line, and the
// first one's corner on the page.
function squaresOf(mark) {
  const [a, b] = [...mark.querySelectorAll('span')].map((s) => s.getBoundingClientRect());
  return { cell: b.left - a.left, X: a.left - 1, Y: a.top + scrollY - 1 };
}
// The sections in place: they rise into it as the page opens.
const settled = () => done([...document.querySelectorAll('.home > .shelf')].flatMap((el) => el.getAnimations()));

// NEWSPAPER: the page as a Sunday paper (eggs.css).
let sheet = null;
function stylesheet() {
  sheet ??= new Promise((resolve, reject) => {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: '/static/eggs.css' });
    link.onload = resolve;
    link.onerror = () => { sheet = null; link.remove(); reject(new Error('no eggs.css')); };
    document.head.append(link);
  });
  return sheet;
}
// The page in another style (eggs.css, by name), printed over the screen,
// and a few seconds later the page as it was printed back over it. `fit` lays
// out what the style alone can't, and returns what undoes that.
async function restyled(name, calm, fit) {
  await stylesheet();
  const html = document.documentElement;
  let undo = null;
  const print = async (on) => {
    const change = () => {
      if (on) {
        html.dataset.egg = name;
        undo = fit?.();
      } else {
        delete html.dataset.egg;
        undo?.();
      }
    };
    if (calm || !document.startViewTransition) return change();
    html.classList.add('printing');
    try {
      await document.startViewTransition(change).finished;
    } finally {
      html.classList.remove('printing');
    }
  };
  try {
    await print(true);
    await wait(3000);
  } finally {
    await print(false);
  }
}
const newspaper = ({ calm }) => restyled('newspaper', calm);

// BLUEPRINT: the page drawn up as a blueprint, white lines on blue grid
// paper ruled in the wordmark's squares, which the page's parts are on.
async function blueprint({ mark, calm }) {
  await settled();
  await restyled('blueprint', calm, () => {
    const { cell, X, Y } = squaresOf(mark);
    const { style } = document.documentElement;
    const set = Object.entries({ '--square': cell, '--paper-x': X, '--paper-y': Y });
    for (const [name, v] of set) style.setProperty(name, `${v}px`);
    return () => { for (const [name] of set) style.removeProperty(name); };
  });
}

// THEMELESS: a puzzle without a theme, and a page without one: every
// stylesheet off for a moment, the bare page underneath. An unsized svg
// fills the page's width once nothing sizes it, so each keeps the size it
// had, as an image with width and height would.
async function themeless() {
  const sheets = [...document.styleSheets].filter((sh) => !sh.disabled);
  const svgs = [...document.querySelectorAll('svg:not([width]):not([height])')].map((svg) => {
    const r = svg.getBoundingClientRect();
    return { svg, w: Math.round(r.width), h: Math.round(r.height) };
  });
  const y = scrollY;
  for (const { svg, w, h } of svgs) { svg.setAttribute('width', w); svg.setAttribute('height', h); }
  sheets.forEach((sh) => { sh.disabled = true; });
  try {
    await wait(3000);
  } finally {
    sheets.forEach((sh) => { sh.disabled = false; });
    for (const { svg } of svgs) { svg.removeAttribute('width'); svg.removeAttribute('height'); }
    scrollTo(0, y);
  }
}

// TEAMMATES: company. Three other players turn up on the wordmark, each
// with a word outline and initials as on the board, and type crosswordese
// over each other in their colors until they wander off.
const FILL = ['OREO', 'EPEE', 'ALOE', 'ETUI', 'OLIO', 'ERNE', 'ASEA', 'ARIA', 'EDAM', 'OBOE', 'ERA', 'ONO', 'ESS', 'ENO', 'ALOHA', 'AREA', 'EMU', 'ETNA'];
const INITIALS = ['AL', 'ED', 'OT', 'EN', 'IO', 'AS', 'EL', 'RE'];
async function teammates({ mark, letters, calm }) {
  const squares = letters.map((b) => b.parentElement);
  const n = squares.length, w = squares[0].offsetWidth, h = squares[0].offsetHeight;
  const x = (i) => squares[i].offsetLeft;
  const players = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5).slice(0, 3);
  const names = [...INITIALS].sort(() => Math.random() - 0.5);
  const glide = calm ? 'none' : 'translate 140ms ease-out, width 140ms ease-out';
  const end = performance.now() + 3400;

  const box = (style) => {
    const d = document.createElement('div');
    Object.assign(d.style, { position: 'absolute', left: '0', top: '0', zIndex: '10', pointerEvents: 'none', boxSizing: 'border-box' }, style);
    mark.append(d);
    return d;
  };
  async function player(p, k) {
    await wait(k * 350);
    const color = `var(--p${p})`;
    const outline = box({ height: `${h}px`, border: `2px solid color-mix(in srgb, ${color} var(--peer-line), var(--word))`, borderRadius: '3px' });
    const flag = box({
      width: `${Math.round(w * 0.42)}px`, height: `${Math.round(w * 0.42)}px`, borderRadius: '50%',
      display: 'grid', placeItems: 'center', background: color, color: 'var(--player-ink)',
      font: `700 ${Math.round(w * 0.42 * 0.44)}px/1 var(--font-ui)`, letterSpacing: '-0.02em',
    });
    flag.textContent = names[k];
    // In the square's bottom-right corner, as on the board, but inside the
    // wordmark, which clips anything past its frame.
    const at = (i) => {
      const f = flag.offsetWidth, right = x(n - 1) + w - f - 2;
      flag.style.translate = `${Math.min(x(i) + w - f * 0.55, right)}px ${h - f - 2}px`;
    };
    const word = (start, len) => { outline.style.translate = `${x(start)}px 0`; outline.style.width = `${x(start + len - 1) + w - x(start)}px`; };
    let fill = pick(FILL), start = Math.floor(Math.random() * (n - fill.length + 1));
    word(start, fill.length); at(start);
    if (!calm) await done([outline, flag].map((d) => d.animate([{ scale: 0, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 500, easing: spring() })));
    outline.style.transition = flag.style.transition = glide;
    while (performance.now() < end) {
      for (let i = 0; i < fill.length && performance.now() < end; i++) {
        at(start + i);
        await wait(rand(170, 300));
        letters[start + i].textContent = fill[i];
        letters[start + i].style.color = color;
      }
      await wait(rand(150, 400));
      fill = pick(FILL);
      start = Math.floor(Math.random() * (n - fill.length + 1));
      word(start, fill.length);
      at(start);
      await wait(160);
    }
    if (!calm) await done([outline, flag].map((d) => d.animate([{ opacity: 1 }, { opacity: 0, scale: 0.6 }], { duration: 260, easing: 'ease-in', fill: 'forwards' })));
    outline.remove();
    flag.remove();
  }
  try {
    await Promise.all(players.map(player));
  } finally {
    letters.forEach((b) => { b.style.color = ''; });
  }
}

// SPOTLIGHT: the lights go down, and a pool of light follows the pointer
// (or a finger) around the page for a few seconds.
async function spotlight({ mark }) {
  const tile = (mark.querySelector('span.sel') ?? mark).getBoundingClientRect();
  let x = tile.left + tile.width / 2, y = tile.top + tile.height / 2;
  const r = Math.min(140, innerWidth * 0.28);
  const dark = document.createElement('div');
  Object.assign(dark.style, { position: 'fixed', inset: '0', zIndex: '60', pointerEvents: 'none' });
  const light = () => {
    dark.style.background = `radial-gradient(circle at ${x}px ${y}px, transparent ${r * 0.6}px, oklch(8% 0.01 250 / 0.92) ${r}px)`;
  };
  const follow = (e) => {
    const p = e.touches?.[0] ?? e;
    x = p.clientX; y = p.clientY;
    light();
  };
  light();
  document.body.append(dark);
  addEventListener('pointermove', follow, { passive: true });
  addEventListener('pointerdown', follow, { passive: true });
  addEventListener('touchmove', follow, { passive: true });
  try {
    await dark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: 'ease-out' }).finished;
    await wait(4500);
    await dark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 800, easing: 'ease-in', fill: 'forwards' }).finished;
  } finally {
    removeEventListener('pointermove', follow);
    removeEventListener('pointerdown', follow);
    removeEventListener('touchmove', follow);
    dark.remove();
  }
}

// CLOCKWISE: the wordmark ticks round once like a second hand, a twelfth
// of a turn at a time.
async function clockwise({ mark, letters, calm }) {
  if (calm) {
    await done(letters.map((b, i) => b.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 500, delay: i * 120 })));
    return;
  }
  const tick = spring(), ticks = 12, move = 0.45; // of each tick, the hand moving
  const frames = [];
  for (let k = 0; k < ticks; k++) {
    frames.push({ rotate: `${k * 30}deg`, offset: k / ticks, easing: tick });
    frames.push({ rotate: `${(k + 1) * 30}deg`, offset: (k + move) / ticks });
  }
  frames.push({ rotate: '360deg', offset: 1 });
  mark.style.zIndex = '20';
  try {
    await clipped(mark.animate(frames, { duration: ticks * 190 }).finished);
  } finally {
    mark.style.zIndex = '';
  }
}

// The puzzle rows among these, out of their lists, each a card of its own;
// the empty lists stay behind. Returns what puts them back.
function loosen(els) {
  const lists = [...document.querySelectorAll('.rows')];
  const rows = els.filter((el) => el.matches('.rows > li'));
  lists.forEach((l) => { l.style.overflow = 'visible'; });
  rows.forEach((li) => Object.assign(li.style, { background: 'var(--surface)', borderRadius: '10px', boxShadow: 'var(--shadow)' }));
  return () => {
    lists.forEach((l) => { l.style.overflow = ''; });
    rows.forEach((li) => Object.assign(li.style, { background: '', borderRadius: '', boxShadow: '' }));
  };
}

// The page's pieces on screen, for moving one by one.
const pieces = () => visible('.hero > *, .lead, .shelf h2, .rows > li, .shelf-more, .upload, .foot').filter((el) => !el.hidden && el.offsetHeight);

// AVALANCHE: the page comes loose. Everything on screen slides to the
// bottom in a heap, sits there a moment, and climbs back.
async function avalanche({ calm }) {
  const blocks = pieces()
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .sort((a, b) => b.r.bottom - a.r.bottom); // the lowest lands first, at the bottom of the heap
  if (calm) {
    await done(blocks.map(({ el }) => el.animate([{ opacity: 1 }, { opacity: 0.1, offset: 0.3 }, { opacity: 0.1, offset: 0.7 }, { opacity: 1 }], { duration: 1800 })));
    return;
  }
  const putBack = loosen(blocks.map((b) => b.el));
  const back = spring();
  let heap = 0;
  const anims = blocks.map(({ el, r }, i) => {
    const dy = Math.max(0, innerHeight - 6 - heap - r.bottom);
    heap += r.height * 0.45;
    const turn = rand(-7, 7), dx = rand(-24, 24);
    const fall = Math.min(0.32, 0.12 + Math.sqrt(dy) / 160); // farther, longer
    return el.animate([
      { transform: 'none', easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },
      { transform: `translate(${dx}px, ${dy}px) rotate(${turn}deg)`, offset: fall, easing: 'ease-out' },
      { transform: `translate(${dx}px, ${dy - 10}px) rotate(${turn * 1.2}deg)`, offset: fall + 0.04, easing: 'ease-in' },
      { transform: `translate(${dx}px, ${dy}px) rotate(${turn}deg)`, offset: fall + 0.08 },
      { transform: `translate(${dx}px, ${dy}px) rotate(${turn}deg)`, offset: 0.66, easing: back },
      { transform: 'none' },
    ], { duration: 2800, delay: i * 70 + rand(0, 90) });
  });
  try {
    await clipped(done(anims), 'overflow');
  } finally {
    putBack();
  }
}

// The tile moved to square i, as home.js would.
const selector = (letters) => (i) => letters.forEach((b, j) => b.parentElement.classList.toggle('sel', j === i));

// COUNTDOWN: the squares count down from 9, one a beat, as if typed; at 1
// the wordmark rumbles and lifts off the top of the screen in a cloud of
// smoke, and drops back in, empty, for PALAVERED to be typed into.
async function countdown({ mark, letters, calm }) {
  const select = selector(letters);
  for (let i = 0; i < letters.length; i++) {
    select(i);
    letters[i].textContent = String(letters.length - i);
    if (!calm) letters[i].animate([{ scale: 1.6, opacity: 0.3 }, { scale: 1, opacity: 1 }], { duration: 300, easing: spring() });
    await wait(i === letters.length - 1 ? 500 : 300);
  }
  const blank = () => { letters.forEach((b) => { b.textContent = ''; }); select(0); };
  if (calm) {
    await mark.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 400, fill: 'forwards' }).finished;
    blank();
    await wait(400);
    await mark.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 400 }).finished;
    return;
  }
  const r = mark.getBoundingClientRect();
  const s = letters[0].parentElement.offsetWidth;
  const up = `0 ${-(r.bottom + s)}px`;
  const ink = getComputedStyle(document.body).color;
  const smoke = [];
  const puff = (spread) => {
    const d = s * rand(0.7, 1.3);
    const p = document.createElement('div');
    Object.assign(p.style, {
      position: 'fixed', left: `${rand(r.left + s, r.right - s) - d / 2}px`, top: `${r.bottom - d * 0.6}px`,
      width: `${d}px`, height: `${d}px`, borderRadius: '50%', pointerEvents: 'none', zIndex: '19',
      background: `color-mix(in srgb, ${ink} 16%, transparent)`,
    });
    document.body.append(p);
    const a = p.animate([
      { transform: 'scale(0.3)', opacity: 0.9 },
      { transform: `translate(${rand(-1, 1) * spread * s}px, ${rand(0.2, 0.9) * s}px) scale(${rand(1.4, 2.2)})`, opacity: 0 },
    ], { duration: rand(900, 1400), easing: 'cubic-bezier(0.2, 0.7, 0.3, 1)' });
    a.finished.finally(() => p.remove()).catch(() => {});
    smoke.push(a);
  };
  const billow = async (n, every, spread) => { for (let k = 0; k < n; k++) { puff(spread); await wait(every); } };
  mark.style.zIndex = '20';
  let flight;
  try {
    // Ignition.
    const rumble = [];
    for (let k = 0; k < 12; k++) rumble.push({ translate: `${rand(-1.5, 1.5)}px ${rand(-1, 1)}px` });
    rumble.push({ translate: '0 0' });
    billow(8, 70, 0.8);
    await mark.animate(rumble, { duration: 600 }).finished;
    // Liftoff, leaving the smoke behind.
    billow(14, 45, 2.2);
    flight = mark.animate([{ translate: '0 0' }, { translate: up }], { duration: 1000, easing: 'cubic-bezier(0.6, 0, 0.9, 0.4)', fill: 'forwards' });
    await flight.finished;
    blank();
    await wait(600);
    // Back down, with a bump on landing.
    const land = mark.animate([
      { translate: up, easing: 'cubic-bezier(0.5, 0, 0.9, 0.5)' },
      { translate: '0 0', scale: '1 1', offset: 0.62, easing: 'ease-out' },
      { translate: `0 ${-s * 0.3}px`, scale: '1 1', offset: 0.78, easing: 'ease-in' },
      { translate: '0 0', scale: '1.02 0.96', offset: 0.9 },
      { translate: '0 0', scale: '1 1' },
    ], { duration: 1000 });
    flight.cancel();
    await land.finished;
    await done(smoke);
  } finally {
    flight?.cancel();
    mark.style.zIndex = '';
  }
}

// CONGALINE: the letters step out of their squares as tiles and dance off
// in a line after the pointer (or a finger), each in the steps of the one
// ahead; left alone, the leader takes them round the screen in a figure
// eight. Then they file back into their squares.
async function congaline({ mark, letters, calm }) {
  if (calm) {
    await done(letters.map((b, i) => b.animate([{ opacity: 1 }, { opacity: 0.15 }, { opacity: 1 }], { duration: 700, delay: i * 110, easing: 'ease-in-out' })));
    return;
  }
  const squares = letters.map((b) => b.parentElement);
  const s = squares[0].offsetWidth;
  const gap = squares[1].offsetLeft - squares[0].offsetLeft; // in a line, as in the squares
  const font = getComputedStyle(mark);
  const centre = (el) => { const r = el.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; };
  const tiles = letters.map((b, i) => {
    const el = document.createElement('div');
    el.textContent = b.textContent;
    Object.assign(el.style, {
      position: 'fixed', left: '0', top: '0', width: `${s}px`, height: `${s}px`, boxSizing: 'border-box',
      display: 'grid', placeItems: 'center', paddingTop: `${s * 0.12}px`,
      font: `${font.fontWeight} ${font.fontSize} / 1 ${font.fontFamily}`, color: 'var(--ink)',
      background: 'var(--word)', borderRadius: `${s * 0.16}px`, boxShadow: 'var(--shadow)',
      pointerEvents: 'none', zIndex: String(60 - i), willChange: 'transform',
    });
    return { el, ...centre(squares[i]) };
  });
  // The leader's footsteps, newest first, starting with the squares themselves.
  const path = tiles.map(({ x, y }) => ({ x, y }));
  const along = (d) => {
    for (let k = 1; k < path.length; k++) {
      const a = path[k - 1], b = path[k], len = Math.hypot(b.x - a.x, b.y - a.y);
      if (d <= len) return { x: a.x + ((b.x - a.x) * d) / (len || 1), y: a.y + ((b.y - a.y) * d) / (len || 1) };
      d -= len;
    }
    return path[path.length - 1];
  };
  let px = 0, py = 0, moved = -Infinity;
  const follow = (e) => {
    const p = e.touches?.[0] ?? e;
    px = p.clientX; py = p.clientY; moved = performance.now();
  };
  const place = ({ el, x, y }, i, t) => {
    const beat = t * 2.2 * 2 * Math.PI - i * 0.7; // the line sways in time, back to front
    const shrink = 1 - 0.16 * Math.min(1, t / 0.3);
    el.style.transform = `translate(${x - s / 2}px, ${y - s / 2}px) rotate(${Math.sin(beat) * 9}deg) translateY(${-Math.abs(Math.sin(beat)) * s * 0.1}px) scale(${shrink})`;
  };
  addEventListener('pointermove', follow, { passive: true });
  addEventListener('pointerdown', follow, { passive: true });
  addEventListener('touchmove', follow, { passive: true });
  tiles.forEach((tile, i) => { place(tile, i, 0); document.body.append(tile.el); });
  letters.forEach((b) => { b.style.visibility = 'hidden'; });
  try {
    const start = performance.now();
    let last = start;
    await new Promise((resolve) => {
      const frame = (now) => {
        const dt = Math.min(0.05, (now - last) / 1000), t = (now - start) / 1000;
        last = now;
        const v = visualViewport ?? { width: innerWidth, height: innerHeight, offsetLeft: 0, offsetTop: 0 };
        let tx = px, ty = py;
        if (now - moved > 1500) {
          tx = v.offsetLeft + v.width / 2 + Math.min(v.width * 0.36, 320) * Math.sin(t * 1.1);
          ty = v.offsetTop + v.height * 0.45 + Math.min(v.height * 0.22, 150) * Math.sin(t * 2.2);
        }
        tx = Math.max(v.offsetLeft + s, Math.min(v.offsetLeft + v.width - s, tx));
        ty = Math.max(v.offsetTop + s, Math.min(v.offsetTop + v.height - s, ty));
        const lead = path[0], k = 1 - Math.exp(-dt * 6);
        const next = { x: lead.x + (tx - lead.x) * k, y: lead.y + (ty - lead.y) * k };
        if (Math.hypot(next.x - lead.x, next.y - lead.y) > 0.5) path.unshift(next);
        let run = 0; // forget footsteps no one will tread
        for (let j = 1; j < path.length; j++) {
          run += Math.hypot(path[j].x - path[j - 1].x, path[j].y - path[j - 1].y);
          if (run > gap * tiles.length) { path.length = j + 1; break; }
        }
        tiles.forEach((tile, i) => { Object.assign(tile, along(i * gap)); place(tile, i, t); });
        if (t < 5.5) requestAnimationFrame(frame);
        else resolve();
      };
      requestAnimationFrame(frame);
    });
    // Back to their squares, leader first.
    await done(tiles.map(({ el }, i) => {
      const { x, y } = centre(squares[i]);
      return el.animate([
        { transform: el.style.transform, boxShadow: getComputedStyle(el).boxShadow },
        { transform: `translate(${x - s / 2}px, ${y - s / 2}px)`, boxShadow: 'none' },
      ], { duration: 800, delay: i * 70, easing: spring(), fill: 'forwards' });
    }));
  } finally {
    removeEventListener('pointermove', follow);
    removeEventListener('pointerdown', follow);
    removeEventListener('touchmove', follow);
    tiles.forEach(({ el }) => el.remove());
    letters.forEach((b) => { b.style.visibility = ''; });
  }
}

// The wordmark folded into three by three, with its first row's place, and its
// columns from this one on. The keys' field lies over the first row, and past
// it, so while it's folded a press goes to the squares. In squares, not pixels:
// a phone may be turned meanwhile.
const inSquares = (n) => `calc(${n} * var(--sq))`;
function folding({ mark, letters, calm }, from) {
  const squares = letters.map((b) => b.parentElement), keys = mark.querySelector('.wordmark-keys');
  const look = getComputedStyle(mark);
  const edge = parseFloat(look.borderTopWidth);
  const folded = (k) => `translate(${inSquares(from + (k % 3) - k)}, ${inSquares(Math.floor(k / 3))})`;
  const frame = document.createElement('div');
  const side = `calc(3 * var(--sq) - 1px + ${2 * edge}px)`;
  Object.assign(frame.style, {
    position: 'absolute', zIndex: '0', boxSizing: 'border-box', opacity: '0',
    left: `calc(${from} * var(--sq) - ${edge}px)`, top: `${-edge}px`, width: side, height: side,
    background: look.backgroundColor, border: `${edge}px solid ${look.borderTopColor}`,
  });
  const bare = { backgroundColor: 'transparent', borderColor: 'transparent' };
  const dressed = { backgroundColor: look.backgroundColor, borderColor: look.borderTopColor };
  const ease = { duration: calm ? 0 : 700, easing: spring(), fill: 'forwards' };
  const anims = [];
  const run = (el, frames, opts) => { const a = el.animate(frames, opts); anims.push(a); return a; };

  mark.style.zIndex = '20';
  mark.style.overflow = 'visible';
  mark.append(frame);
  keys.style.pointerEvents = 'none';
  const clue = mark.parentElement.querySelector('.mark-clue'), says = keys.getAttribute('aria-label');
  clue.style.visibility = 'hidden';
  squares.forEach((sq) => { sq.style.cursor = 'pointer'; sq.style.touchAction = 'manipulation'; });
  return {
    squares, keys, frame,
    async fold(on) {
      if (calm) await run(mark, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished;
      const moves = squares.map((sq, k) => {
        const row = Math.floor(k / 3), order = on ? [1, 0, 2][row] : [1, 2, 0][row];
        const [a, b] = on ? ['none', folded(k)] : [folded(k), 'none'];
        return run(sq, [{ transform: a }, { transform: b }], { ...ease, delay: calm ? 0 : order * 110, fill: 'both' });
      });
      run(mark, [on ? dressed : bare, on ? bare : dressed], { duration: calm ? 0 : 250, fill: 'forwards' });
      run(frame, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: calm ? 0 : 300, delay: on && !calm ? 350 : 0, fill: 'forwards' });
      await done(moves);
      if (calm) await run(mark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }).finished;
    },
    // As it was, whether or not it's been unfolded.
    undo() {
      anims.forEach((a) => a.cancel());
      frame.remove();
      keys.style.pointerEvents = clue.style.visibility = '';
      keys.setAttribute('aria-label', says);
      squares.forEach((sq) => { sq.style.cursor = sq.style.touchAction = ''; });
      mark.style.zIndex = mark.style.overflow = '';
    },
  };
}

// TICTACTOE: the wordmark folds into three by three, TIC over TAC over TOE,
// for a game against the page: a tap plays an X, or the arrows and Enter, and
// an O comes back in a player's color. Three in a row light up in the winner's.
// A move made then starts another game; without one, or on Escape or a press
// anywhere else, it clears and unfolds.
const LINES = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
const line = (board) => LINES.find((l) => board[l[0]] && l.every((k) => board[k] === board[l[0]]));
// A fair player, not a perfect one: always takes a win, usually blocks one.
function turn(board, me, them) {
  const free = board.flatMap((v, k) => (v ? [] : [k]));
  const finishing = (who) => free.find((k) => {
    board[k] = who;
    const won = line(board);
    board[k] = '';
    return won;
  });
  const win = finishing(me);
  if (win !== undefined) return win;
  const block = finishing(them);
  if (block !== undefined && Math.random() < 0.7) return block;
  if (!board[4] && Math.random() < 0.5) return 4;
  return pick(free);
}
async function tictactoe({ mark, letters, calm }) {
  const tile = selector(letters);
  const { squares, keys, frame, fold, undo } = folding({ mark, letters, calm }, 3);
  const word = getComputedStyle(mark).getPropertyValue('--word');

  // The player's moves. One made while it isn't their turn waits for it.
  const heard = new AbortController(), { signal } = heard;
  let at = 4, open = false, left = false, asked = null, answer = () => {};
  // What a screen reader says: what has just happened, then the square they're
  // on, and what's there.
  const place = (k) => `row ${Math.floor(k / 3) + 1}, column ${k % 3 + 1}`;
  const name = (news = 'Tic-tac-toe') => keys.setAttribute('aria-label', `${news}. You’re on ${place(at)}, ${board[at] || 'empty'}.`);
  const select = (k) => { at = k; tile(k); name(); };
  const say = (k) => { if (open) { asked = k; answer(); } };
  const leave = () => { left = true; answer(); };
  // The next one's square; null once they've left, or after ms without one.
  async function next(ms) {
    if (asked === null && !left) {
      await new Promise((r) => { answer = r; if (ms) setTimeout(r, ms); });
    }
    const k = left ? null : asked;
    asked = null;
    return k;
  }
  mark.addEventListener('click', (e) => {
    const k = squares.indexOf(e.target.closest('span'));
    if (k >= 0) say(k);
  }, { signal });
  mark.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // the keys stay where they are
  addEventListener('pointerdown', (e) => { if (e.target !== frame && !squares.some((sq) => sq.contains(e.target))) leave(); }, { signal });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const col = at % 3, row = Math.floor(at / 3);
    if (e.key === 'Escape' || e.key === 'Tab') leave();
    else if (!open) return;
    else if (e.key === 'ArrowLeft' && col > 0) select(at - 1);
    else if (e.key === 'ArrowRight' && col < 2) select(at + 1);
    else if (e.key === 'ArrowUp' && row > 0) select(at - 3);
    else if (e.key === 'ArrowDown' && row < 2) select(at + 3);
    else if (/^(x|enter| )$/i.test(e.key) && !e.repeat) say(at);
  }, { signal });
  keys.addEventListener('input', (e) => { if (/[x ]$/i.test(e.data ?? '')) say(at); }, { signal }); // as home.js reads Android's

  // X is theirs, in ink as any letter they type; O is in a player's color.
  const [mine, other] = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5);
  const tints = { X: `var(--p${mine}-tint)`, O: `var(--p${other}-tint)` };
  const board = Array(9).fill('');
  const put = (k, who) => {
    board[k] = who;
    letters[k].textContent = who;
    name(`${who} in ${place(k)}`);
    if (who === 'O') letters[k].style.color = `var(--p${other})`;
    if (calm) return;
    letters[k].animate([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 360, easing: spring() });
    if (who === 'O') squares[k].animate([{ backgroundColor: tints.O }, { backgroundColor: word }], { duration: 900, easing: 'ease-in' });
  };
  const clear = () => {
    board.fill('');
    letters.forEach((b) => { b.textContent = ''; b.style.color = b.style.opacity = b.style.transition = ''; });
    squares.forEach((sq) => { sq.style.backgroundColor = sq.style.transition = ''; });
  };
  // One game, from the player's first move if it's made: whether it was played out.
  async function game(first) {
    for (let k = first; ; k = null) {
      while (k === null || board[k]) {
        k = await next();
        if (left) return false;
      }
      select(k);
      put(k, 'X');
      if (line(board) || !board.includes('')) return true;
      await wait(450);
      if (left) return false;
      put(turn(board, 'O', 'X'), 'O');
      if (line(board)) return true;
    }
  }
  async function result() {
    await wait(350);
    tile(-1);
    const won = line(board);
    name(won ? `${board[won[0]]} wins` : 'A draw');
    if (!won) {
      letters.forEach((b) => { b.style.transition = 'opacity 300ms'; b.style.opacity = '0.35'; });
      return;
    }
    won.forEach((k, j) => {
      squares[k].style.transition = 'background-color 250ms';
      squares[k].style.backgroundColor = tints[board[k]];
      letters[k].style.color = '';
      if (!calm) letters[k].animate([{ translate: '0 0' }, { translate: '0 -14%', scale: 1.12, offset: 0.3 }, { translate: '0 0' }], { duration: 560, delay: j * 70, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
    });
  }

  try {
    await fold(true);
    if (!left) await wait(900);
    if (!calm) await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 })));
    clear();
    open = true;
    for (let first = null; !left;) {
      select(first ?? 4);
      if (!await game(first)) break;
      await result();
      await wait(600); // a press meant for the game that's over isn't for another
      asked = null;
      first = await next(2200);
      if (first === null) break;
      clear();
    }
    open = false;
    tile(-1);
    clear();
    await wait(250);
    await fold(false);
  } finally {
    heard.abort();
    undo();
    clear();
  }
}

// CROSSWORD: what the wordmark said before the site had its name. It folds into
// three by three, a puzzle to solve, with its clues beside it on the page's
// squares (eggs.css); the rest of the page moves down to make room. It's played
// as the board is (nav.mjs). Solved, it unfolds into its own answer: across, row
// by row, it's the wordmark. Until then it's there to come back to, however long
// that takes, and Escape or a press elsewhere on the page leaves it.
const MINI = [
  ['1', 'across', [0, 1, 2], 'Mate, in America'],
  ['4', 'across', [3, 4, 5], 'Hail for Caesar'],
  ['5', 'across', [6, 7, 8], 'Like hearts and diamonds'],
  ['1', 'down', [0, 3, 6], 'What a birdie beats'],
  ['2', 'down', [1, 4, 7], 'Park in N.Y.C., for one'],
  ['3', 'down', [2, 5, 8], 'Was up by three, say'],
];
async function crossword({ mark, letters, word, calm }) {
  const tile = selector(letters);
  const hero = mark.parentElement;
  const words = MINI.map(([num, dir, at], i) => ({ i, num, dir, cells: at.map((k) => [k % 3, Math.floor(k / 3)]) }));
  const B = nav.makeBoard({ w: 3, h: 3, blocks: [0, 1, 2].map(() => [false, false, false]), words });
  const cells = [0, 1, 2].map(() => [0, 1, 2].map(() => ({ v: '' })));

  const list = document.createElement('ul');
  list.className = 'mini-clues';
  const rows = MINI.map(([num, dir, , clue]) => {
    const li = document.createElement('li'), b = document.createElement('b'), text = document.createElement('span');
    b.textContent = `${num}${dir === 'across' ? 'A' : 'D'}`;
    text.textContent = clue;
    li.append(b, text);
    return li;
  });
  list.append(...rows);
  const own = hero.querySelector('.mark-clue');
  // The first square has its number already.
  const nums = [[1, '2'], [2, '3'], [3, '4'], [6, '5']].map(([k, n]) => [k, Object.assign(document.createElement('i'), { textContent: n })]);

  // What's under the wordmark goes down this many squares, or back up.
  function room(squares) {
    const below = [...hero.parentElement.children].filter((el) => el !== hero);
    const tops = below.map((el) => el.getBoundingClientRect().top);
    hero.style.paddingBottom = squares ? inSquares(squares) : '';
    if (calm) return;
    below.forEach((el, i) => {
      const from = tops[i] - el.getBoundingClientRect().top;
      if (from) el.animate([{ translate: `0 ${from}px` }, { translate: '0 0' }], { duration: 600, easing: 'cubic-bezier(0.3, 0.7, 0.2, 1)' });
    });
  }

  let cur = { x: 0, y: 0, dir: 'across' }, jumped = null, open = false, over = () => {};
  const { squares, keys, fold, undo } = folding({ mark, letters, calm }, 0);
  const at = (k) => [k % 3, Math.floor(k / 3)];
  const all = () => cells.flat().map((c) => c.v).join('');

  function draw() {
    const now = nav.wordOf(B, cur), other = nav.wordOf(B, { ...cur, dir: B.turn[cur.dir] });
    tile(cur.y * 3 + cur.x);
    squares.forEach((sq, k) => {
      const [x, y] = at(k);
      letters[k].textContent = cells[y][x].v;
      sq.style.backgroundColor = now.cells.some(([u, v]) => u === x && v === y) ? '' : 'var(--cell)';
    });
    rows.forEach((li, i) => {
      li.classList.toggle('active', i === now.i);
      li.classList.toggle('cross', i === other.i);
      li.classList.toggle('done', words[i].cells.every(([x, y]) => cells[y][x].v));
    });
    // As the board's is (clues.mjs).
    const [num, dir, , clue] = MINI[now.i], k = now.cells.findIndex(([x, y]) => x === cur.x && y === cur.y);
    keys.setAttribute('aria-label', `${num} ${dir === 'across' ? 'Across' : 'Down'}: ${clue}. Square ${k + 1} of 3, ${cells[cur.y][cur.x].v || 'empty'}.`);
  }
  function move(to) {
    if (to) { cur = to; jumped = null; }
    draw();
  }
  // What a key did: its letters, then its move.
  function apply({ edits, cur: next }) {
    for (const [x, y, v] of edits) cells[y][x].v = v;
    move(next);
    if (!edits.length || all().length < 9) return;
    if (all() === word) over(true);
    else {
      mark.classList.remove('miss');
      void mark.offsetWidth;
      mark.classList.add('miss');
      setTimeout(() => mark.classList.remove('miss'), 500);
    }
  }
  function letter(ch) {
    const was = cur;
    apply(nav.enter(B, cells, cur, ch.toUpperCase()));
    if (nav.wordOf(B, cur) !== nav.wordOf(B, was)) jumped = was;
  }
  const back = () => apply(nav.backspace(B, cells, cur, jumped));
  const turn = () => move(nav.toggleDir(B, cur));

  const heard = new AbortController(), { signal } = heard;
  const ended = new Promise((r) => { over = r; });
  ended.then(() => { open = false; });
  hero.addEventListener('mousedown', (e) => e.preventDefault(), { signal }); // the keys stay where they are
  hero.addEventListener('click', (e) => {
    if (!open) return;
    keys.focus({ preventScroll: true }); // and a phone's come back
    const k = squares.indexOf(e.target.closest('.wordmark span')), i = rows.indexOf(e.target.closest('li'));
    if (i >= 0) move(nav.enterWord(B, cells, i));
    else if (k === cur.y * 3 + cur.x) turn();
    else if (k >= 0) move(nav.place(B, ...at(k), cur.dir));
  }, { signal });
  // Not when it goes down: that may be the start of a scroll.
  addEventListener('pointerup', (e) => { if (!hero.contains(e.target)) over(false); }, { signal });
  keys.addEventListener('keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'Tab') e.preventDefault();
    if (k === 'Escape') over(false);
    else if (!open) return;
    else if (/^[a-z]$/i.test(k)) letter(k);
    else if (k === 'Backspace') back();
    else if (k === 'Delete') apply(nav.clearSquare(cells, cur));
    else if (k === ' ') turn();
    else if (k === 'Tab' || k === 'Enter') move(nav.nextWord(B, cells, cur, e.shiftKey ? -1 : 1));
    else if (k === 'ArrowLeft') move(nav.arrow(B, cur, -1, 0));
    else if (k === 'ArrowRight') move(nav.arrow(B, cur, 1, 0));
    else if (k === 'ArrowUp') move(nav.arrow(B, cur, 0, -1));
    else if (k === 'ArrowDown') move(nav.arrow(B, cur, 0, 1));
  }, { signal });
  // As home.js reads Android's, and before it does, as it empties the field.
  mark.addEventListener('input', () => {
    if (!open) return;
    const typed = keys.value.replace(/[^a-z]/gi, '');
    if (!keys.value) back();
    else if (typed) for (const ch of typed) { if (open) letter(ch); }
    else if (keys.value.length > 1) turn();
  }, { signal, capture: true });

  const shown = (on, ms) => Promise.all([list, ...nums.map(([, n]) => n)].map((el) => (
    el.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: ms, fill: on ? 'none' : 'forwards' }).finished)));
  let left = false;
  ended.then((solved) => { left = !solved; });
  try {
    await Promise.all([stylesheet(), settled()]);
    own.style.visibility = list.style.visibility = 'hidden';
    hero.append(list);
    room(Math.max(2, Math.ceil(list.offsetHeight / squares[0].offsetWidth - 0.2) - 1));
    await fold(true);
    if (!left) await wait(700);
    if (!left) {
      if (!calm) await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 })));
      for (const [k, n] of nums) squares[k].prepend(n);
      list.style.visibility = '';
      open = true;
      draw();
      shown(true, 300);
      await ended;
    }
    tile(-1);
    squares.forEach((sq) => { sq.style.backgroundColor = ''; });
    if (left) letters.forEach((b) => { b.textContent = ''; });
    else {
      // Solved: the wave, as home.js has it.
      rows.forEach((li) => li.classList.remove('active', 'cross'));
      mark.classList.add('wave');
      await wait(1100);
      mark.classList.remove('wave');
    }
    if (list.style.visibility !== 'hidden') await shown(false, 200);
    room(0);
    await fold(false);
  } finally {
    heard.abort();
    undo();
    list.remove();
    for (const [, n] of nums) n.remove();
    hero.style.paddingBottom = own.style.visibility = '';
    squares.forEach((sq) => { sq.style.backgroundColor = ''; });
    mark.classList.remove('miss', 'wave');
  }
}

// WHIRLPOOL: the page goes down the drain. Its pieces swirl into the
// middle of the screen, faster as they near it, and swirl back out.
async function whirlpool({ calm }) {
  const els = pieces();
  if (calm) {
    await done(els.map((el) => el.animate([{ opacity: 1 }, { opacity: 0, offset: 0.35 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: 2200 })));
    return;
  }
  const cx = innerWidth / 2, cy = innerHeight / 2;
  const turns = 1.5, steps = 28; // round once and a half going down, and again coming up
  const at = (x0, y0, d, a0, p, wind) => {
    const rad = d * (1 - p) ** 1.3, ang = a0 + wind * 2 * Math.PI;
    return {
      transform: `translate(${rad * Math.cos(ang) - x0}px, ${rad * Math.sin(ang) - y0}px) rotate(${wind * 360}deg) scale(${1 - 0.95 * p})`,
      opacity: p > 0.85 ? (1 - p) / 0.15 : 1,
    };
  };
  const anims = els.map((el) => {
    const r = el.getBoundingClientRect();
    const x0 = r.left + r.width / 2 - cx, y0 = r.top + r.height / 2 - cy;
    const d = Math.hypot(x0, y0), a0 = Math.atan2(y0, x0);
    const frames = [];
    for (let k = 0; k <= steps; k++) { // down, gathering speed
      const u = k / steps, p = u * u;
      frames.push({ ...at(x0, y0, d, a0, p, turns * p ** 1.5), offset: 0.45 * u });
    }
    for (let k = 0; k <= steps; k++) { // up, the same way round, slowing
      const u = k / steps, p = (1 - u) ** 2;
      frames.push({ ...at(x0, y0, d, a0, p, turns * (2 - p ** 1.5)), offset: 0.55 + 0.45 * u });
    }
    return el.animate(frames, { duration: 3400, delay: Math.min(400, d * 0.5) });
  });
  // The lists the rows leave fade out too, and back, and the sections' lines.
  for (const list of document.querySelectorAll('.rows, .home > .shelf')) {
    const look = getComputedStyle(list);
    const shown = { backgroundColor: look.backgroundColor, borderColor: look.borderTopColor, boxShadow: look.boxShadow };
    const gone = { backgroundColor: 'transparent', borderColor: 'transparent', boxShadow: 'none' };
    anims.push(list.animate([{ ...shown }, { ...gone, offset: 0.2 }, { ...gone, offset: 0.8 }, { ...shown }], { duration: 3400 }));
  }
  const putBack = loosen(els);
  try {
    await clipped(done(anims), 'overflow');
  } finally {
    putBack();
  }
}

// SHATTERED: the page cracks like glass from the wordmark, falls out in
// shards, and flies back together. Each shard is a copy of the page cut to
// its shape; the page itself hides behind them until they're back.
async function shattered({ mark, calm }) {
  await stylesheet();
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
  cracks.setAttribute('width', W);
  cracks.setAttribute('height', H);
  Object.assign(cracks.style, { position: 'fixed', left: '0', top: '0', zIndex: '71', pointerEvents: 'none', overflow: 'visible' });
  const lines = [];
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
  document.body.append(cracks);
  const draw = () => done(lines.map((l, i) => l.animate([{ strokeDashoffset: 1 }, { strokeDashoffset: 0 }], { duration: i < rays ? 260 : 200, delay: i < rays ? 0 : 160, easing: 'ease-out', fill: 'forwards' })));
  if (calm) {
    try {
      await cracks.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300 }).finished;
      await wait(1400);
      await cracks.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished;
    } finally {
      cracks.remove();
    }
    return;
  }
  const page = document.querySelector('.home');
  const r = page.getBoundingClientRect();
  const stage = document.createElement('div');
  stage.inert = true;
  stage.setAttribute('aria-hidden', 'true');
  Object.assign(stage.style, { position: 'fixed', inset: '0', zIndex: '70', pointerEvents: 'none' });
  // Where the shards were: the dark behind the glass.
  const hole = document.createElement('div');
  Object.assign(hole.style, { position: 'absolute', inset: '0', background: 'oklch(10% 0.01 250 / 0.3)', opacity: '0' });
  stage.append(hole);
  const bg = getComputedStyle(document.body).backgroundColor;
  const shards = [];
  for (let i = 0; i < rays; i++) {
    const a = pts[i], b = pts[(i + 1) % rays];
    for (let k = 0; k < rings.length - 1; k++) {
      const poly = [a[k], a[k + 1], b[k + 1], b[k]];
      const c = { x: poly.reduce((s, p) => s + p.x, 0) / 4, y: poly.reduce((s, p) => s + p.y, 0) / 4 };
      const el = page.cloneNode(true);
      el.classList.add('shard');
      Object.assign(el.style, {
        position: 'absolute', left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`,
        margin: '0', background: bg, minHeight: '0',
        clipPath: `polygon(${poly.map((p) => `${p.x - r.left}px ${p.y - r.top}px`).join(', ')})`,
        transformOrigin: `${c.x - r.left}px ${c.y - r.top}px`,
      });
      stage.append(el);
      // Only what shows on screen falls; the rest of the page waits hidden.
      shards.push({ el, c: { x: Math.max(0, Math.min(W, c.x)), y: Math.max(0, Math.min(H, c.y)) } });
    }
  }
  document.body.append(stage);
  // All but the field that takes the keys: hidden, it would lose focus.
  const keys = mark.querySelector('.wordmark-keys');
  keys.style.visibility = 'visible';
  page.style.visibility = 'hidden';
  try {
    await draw();
    await wait(350);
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
  } finally {
    page.style.visibility = '';
    keys.style.visibility = '';
    stage.remove();
    cracks.remove();
  }
}

// HEARTBEAT: the page beats, lub-dub, a few times, and the wordmark
// flushes with each beat.
async function heartbeat({ mark, letters, calm }) {
  const page = document.querySelector('.home');
  const squares = letters.map((b) => b.parentElement);
  const word = getComputedStyle(squares[0]).backgroundColor;
  const probe = document.createElement('i');
  probe.style.color = 'color-mix(in oklch, var(--wrong) 45%, var(--word))';
  mark.append(probe);
  const flush = getComputedStyle(probe).color;
  probe.remove();
  const beat = [[0, 0], [0.08, 1], [0.2, 0.15], [0.3, 0.7], [0.45, 0], [1, 0]]; // offset, strength
  const timing = { duration: 860, iterations: 4 };
  const anims = squares.map((sq) => sq.animate(beat.map(([offset, v]) => ({ offset, backgroundColor: `color-mix(in oklch, ${flush} ${v * 100}%, ${word})` })), timing));
  if (!calm) {
    page.style.transformOrigin = `50% ${innerHeight / 2 - page.getBoundingClientRect().top}px`; // the screen's middle
    anims.push(page.animate(beat.map(([offset, v]) => ({ offset, scale: 1 + v * 0.035 })), timing));
  }
  try {
    await clipped(done(anims), 'overflow');
  } finally {
    page.style.transformOrigin = '';
  }
}

// FIREFLIES: dusk. The lights go down and fireflies drift about the page,
// each lighting what's around it when it glows, in its own yellow-green.
async function fireflies({ calm }) {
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
    return { el, x: rand(0.08, 0.92) * W, y: rand(0.15, 0.95) * H, a: rand(0, 2 * Math.PI), speed: calm ? 0 : rand(14, 34), period: rand(1.8, 3.4), phase: rand(0, 2 * Math.PI) };
  });
  // The light each one throws. The dark opens around it too, but on its own that
  // only shows the page, gray.
  const R = 170;
  for (const f of flies) {
    f.halo = document.createElement('div');
    Object.assign(f.halo.style, {
      position: 'absolute', left: '0', top: '0', width: `${2 * R}px`, height: `${2 * R}px`, margin: `${-R}px`, opacity: '0', willChange: 'transform, opacity',
      background: 'radial-gradient(closest-side, oklch(88% 0.2 115 / 0.3), oklch(86% 0.2 116 / 0.18) 30%, oklch(84% 0.19 118 / 0.06) 62%, oklch(84% 0.19 118 / 0))',
    });
  }
  swarm.append(...flies.map((f) => f.halo), ...flies.map((f) => f.el));
  document.body.append(dark, swarm);
  const show = (on, ms) => done([dark, swarm].map((el) => el.animate([{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: ms, fill: 'forwards' })));
  let running = true;
  try {
    const start = performance.now();
    let last = start;
    const frame = (now) => {
      if (!running) return;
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
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    await show(true, 900);
    await wait(5200);
    await show(false, 1000);
  } finally {
    running = false;
    dark.remove();
    swarm.remove();
  }
}

// WINGDINGS: the page's text turns, left to right, into the symbols the
// Wingdings font draws for its letters, holds, and turns back. Drawn with
// the symbols Unicode has for them, since the font itself isn't on every
// device; the few that fonts rarely have stand in for something close.
const T = '︎'; // as a symbol, not an emoji, where the device can
const DINGS = Object.fromEntries([
  ...[...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((ch, i) => [ch, [
    '✌', '👌', '👍', '👎', '☜', '☞', '☝', '☟', '✋', '☺', '😐', '☹', '💣',
    '☠', '⚐', '⚑', '✈', '☼', '💧', '❄', '✝', '✞', '✟', '✠', '✡', '☪',
  ][i]]),
  ...[...'abcdefghijklmnopqrstuvwxyz'].map((ch, i) => [ch, [
    '♋', '♌', '♍', '♎', '♏', '♐', '♑', '♒', '♓', '☙', '❧', '●', '❍',
    '■', '□', '◻', '❑', '❒', '⬧', '⧫', '◆', '❖', '⬥', '⌧', '⍓', '⌘',
  ][i]]),
  ...[...'0123456789'].map((ch, i) => [ch, ['📁', '📂', '📄', '📃', '📑', '🗄', '⌛', '⌨', '🖱', '🖲'][i]]),
].map(([ch, ding]) => [ch, ding.length === 1 ? ding + T : ding]));
// The text with its characters from..to (by count) as symbols.
const ding = (text, from = 0, to = Infinity) => [...text].map((ch, i) => (i >= from && i < to ? DINGS[ch] ?? ch : ch)).join('');

async function wingdings({ letters, calm }) {
  // Every bit of text on screen but the wordmark's.
  const page = document.querySelector('.home');
  const walk = document.createTreeWalker(page, NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.data.trim() && !n.parentElement.closest('.wordmark, script, style') ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT),
  });
  const texts = [];
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const r = n.parentElement.getBoundingClientRect();
    if (r.width && r.bottom > 0 && r.top < innerHeight) texts.push({ node: n, text: n.data, shown: n.data });
  }
  const WORD = letters.map((b) => b.textContent);
  // Put down what's shown, unless someone else has changed it meanwhile.
  const show = (of) => {
    for (const x of texts) {
      if (x.node.data !== x.shown) continue;
      x.shown = x.node.data = of(x.text);
    }
  };
  // Left to right, into symbols or back out of them.
  const sweep = async (into) => {
    const span = 700, start = performance.now();
    for (let t = 0; t <= span; t = performance.now() - start) {
      const at = (n) => Math.floor((t / span) * n);
      const k = at(letters.length);
      letters.forEach((b, i) => { b.textContent = (into ? i < k : i >= k) ? ding(WORD[i]) : WORD[i]; });
      show((text) => { const k = at([...text].length); return into ? ding(text, 0, k) : ding(text, k); });
      await wait(40);
    }
  };
  try {
    if (calm) {
      letters.forEach((b, i) => { b.textContent = ding(WORD[i]); });
      show((text) => ding(text));
      await wait(2600);
    } else {
      await sweep(true);
      letters.forEach((b, i) => { b.textContent = ding(WORD[i]); });
      show((text) => ding(text));
      await wait(1800);
      await sweep(false);
    }
  } finally {
    show((text) => text);
  }
}

// GRIDLINES: the wordmark's lines run on. They're drawn out of its squares and
// across the page, whose parts were on them all along; the players' colors
// wash through the squares, out from the first; and the lines draw back
// into the wordmark.
async function gridlines({ mark, letters, calm }) {
  await settled();
  const wide = letters.length;
  const { cell, X, Y } = squaresOf(mark);
  const W = document.documentElement.clientWidth, H = innerHeight, top = scrollY;
  // As far down as the page goes.
  const D = Math.max(H, document.querySelector('.home').getBoundingClientRect().bottom + top);

  const css = getComputedStyle(document.documentElement);
  const color = (name) => css.getPropertyValue(name).trim();
  const line = color('--ink'), tip = color('--accent');

  // Under the page's words and pictures, over its ground.
  const canvas = document.createElement('canvas');
  const dpr = Math.min(2, devicePixelRatio || 1);
  Object.assign(canvas, { width: Math.round(W * dpr), height: Math.round(H * dpr) });
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '-1', pointerEvents: 'none' });
  const g = canvas.getContext('2d');
  const px = (v) => Math.round(v * dpr);
  const range = (from, to) => Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);
  const hair = Math.max(1, Math.round(dpr));

  // Around the color wheel, from the wordmark's own, each running into the next.
  const SHADES = 96;
  const strip = Object.assign(document.createElement('canvas'), { width: SHADES, height: 1 }).getContext('2d');
  const blend = strip.createLinearGradient(0, 0, SHADES, 0);
  ['--word', '--p3-tint', '--p1-tint', '--p6-tint', '--p2-tint', '--p4-tint', '--p0-tint', '--p7-tint'].forEach((name, i, all) => blend.addColorStop(i / (all.length - 1), color(name)));
  strip.fillStyle = blend;
  strip.fillRect(0, 0, SHADES, 1);
  const mixed = strip.getImageData(0, 0, SHADES, 1).data;
  const wheel = range(0, SHADES - 1).map((i) => `rgb(${mixed[i * 4]} ${mixed[i * 4 + 1]} ${mixed[i * 4 + 2]})`);

  const out = (v) => 1 - (1 - clamp(v)) ** 3;
  const cols = range(Math.ceil(-X / cell), Math.floor((W - X) / cell));
  const rows = range(Math.ceil(-Y / cell), Math.floor((D - Y) / cell));

  // The wordmark's uprights go first, then the ones past it, outward; a line
  // across starts where the upright on the column's edge gets to it.
  const DOWN = 1100, ACROSS = 800;
  const past = Math.max(1, ...cols.map((i) => (i < 0 ? -i : i - wide)));
  const uprights = cols.map((i) => ({ at: X + i * cell, delay: i < 0 ? 250 + (-i / past) * 500 : i <= wide ? i * 28 : 250 + ((i - wide) / past) * 500 }));
  const reached = (y) => {
    const q = y < Y ? (Y - y) / Math.max(1, Y) : (y - Y) / (D - Y);
    return DOWN * (1 - Math.cbrt(1 - clamp(q)));
  };
  const across = rows.map((k) => ({ at: Y + k * cell, delay: reached(Y + k * cell) }));
  const DRAWN = Math.max(DOWN + 750, ...across.map((l) => l.delay + ACROSS));

  // Every square, the ones cut off by the page's edges too.
  const cells = range(rows[0] - 1, rows.at(-1)).flatMap((k) => range(cols[0] - 1, cols.at(-1)).map((i) => ({ i, k, far: Math.max(0, Math.hypot(i, k) + rand(-0.9, 0.9)) })));
  const seen = cells.filter(({ k }) => Y + k * cell < top + H);
  const FAR = Math.max(...seen.map((c) => c.far));
  const TRAVEL = 1900, LIT = 1500;

  // A stretch of a line, its moving end still wet.
  const stroke = (upright, at, from, to, wet) => {
    const p = px(at), s = px(Math.min(from, to)), n = Math.max(0, px(Math.max(from, to)) - s);
    g.globalAlpha = 0.2;
    g.fillStyle = line;
    if (upright) g.fillRect(p, s, hair, n); else g.fillRect(s, p, n, hair);
    if (wet <= 0 || !n) return;
    const e = px(to), f = to > from ? Math.max(s, e - px(120)) : Math.min(s + n, e + px(120));
    const fade = upright ? g.createLinearGradient(0, f, 0, e) : g.createLinearGradient(f, 0, e, 0);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(1, tip);
    g.globalAlpha = wet;
    g.fillStyle = fade;
    if (upright) g.fillRect(p, Math.min(e, f), hair, Math.abs(e - f)); else g.fillRect(Math.min(e, f), p, Math.abs(e - f), hair);
  };
  // The lines as they are this long into being drawn, and the color this long
  // into its way across.
  const draw = (t, wave) => {
    const scroll = scrollY;
    g.globalAlpha = 1;
    g.clearRect(0, 0, canvas.width, canvas.height);
    for (const { i, k, far } of cells) {
      const y = Y + k * cell - scroll;
      if (y > H || y + cell < 0) continue;
      const s = calm ? 0 : wave - (far / FAR) * TRAVEL;
      if (s < 0 || s > LIT) continue;
      const light = calm ? 0.7 : s < 260 ? out(s / 260) : 1 - clamp((s - 420) / (LIT - 420)) ** 1.5;
      const size = cell * (calm ? 1 : 0.35 + 0.65 * out(s / 260)), inset = (cell - size) / 2;
      const x = X + i * cell;
      const l = px(x + inset), u = px(y + inset);
      g.globalAlpha = light;
      g.fillStyle = wheel[Math.round(clamp(far / FAR) * (SHADES - 1))];
      g.fillRect(l, u, px(x + inset + size) - l, px(y + inset + size) - u);
    }
    for (const { at, delay } of uprights) {
      const q = (t - delay) / DOWN, e = out(q), wet = q > 0 ? 1 - clamp(q) ** 2 : 0;
      if (!e) continue;
      stroke(true, at, Y - scroll, Y + (D - Y) * e - scroll, wet);
      stroke(true, at, Y - scroll, Y * (1 - e) - scroll, wet);
    }
    for (const { at, delay } of across) {
      const y = at - scroll, q = (t - delay) / ACROSS, e = out(q), wet = q > 0 ? 1 - clamp(q) ** 2 : 0;
      if (!e || y > H || y < -1) continue;
      stroke(false, y, X, X + (W - X) * e, wet);
      stroke(false, y, X, X * (1 - e), wet);
    }
    g.globalAlpha = 1;
  };

  document.body.append(canvas);
  if (calm) {
    draw(Infinity, 0);
    const fade = (from, to) => done([canvas.animate([{ opacity: from }, { opacity: to }], { duration: 700, fill: 'forwards' })]);
    try {
      await fade(0, 1);
      await wait(2600);
      await fade(1, 0);
    } finally { canvas.remove(); }
    return;
  }
  const WASH = DRAWN - 500; // the color sets out before the last lines are in
  try {
    await run(WASH + TRAVEL + LIT - 350, (t) => draw(t, t - WASH));
    await run(1000, (t) => { const v = t / 1000; draw(DRAWN * (1 - v * v * (3 - 2 * v)), Infinity); });
  } finally { canvas.remove(); }
}

// CHRISTMAS: night falls and the wordmark glides down to be a branch of a tree.
// The tile lays the rest of its squares, winding up from side to side and
// leaving lights where the lines cross, and at the top it's the star. Presents
// drop, it snows; and in the morning the page is back, with the night's snow on it.
const BRANCHES = [3, 5, 7, 5, 7, 9, 7, 9, 11]; // squares across, from the top
const OWN = 7; // the wordmark's
async function christmas({ mark, letters, calm }) {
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
  const spans = letters.map((b) => b.parentElement), pitch = spans[1].offsetLeft - spans[0].offsetLeft;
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

  document.body.append(night, canvas);
  try {
    if (calm) {
      // One picture, finished, that comes and goes.
      canvas.style.opacity = '0';
      mark.style.transition = 'opacity 500ms';
      mark.style.opacity = '0';
      draw(DAWN - 1);
      night.style.opacity = '1';
      const both = (from, to) => done([night, canvas].map((el) => el.animate([{ opacity: from }, { opacity: to }], { duration: 800, fill: 'forwards' })));
      await both(0, 1);
      await wait(4000);
      mark.style.opacity = '';
      await both(1, 0);
      return;
    }
    const start = performance.now();
    await new Promise((resolve, reject) => {
      const step = (now) => {
        const t = Math.max(0, now - start);
        try { draw(Math.min(t, OVER)); } catch (e) { reject(e); return; }
        if (!mark.style.opacity) { mark.style.opacity = '0'; selector(letters)(0); } // the canvas has it now
        if (t < OVER) requestAnimationFrame(step); else resolve();
      };
      requestAnimationFrame(step);
    });
  } finally {
    mark.style.opacity = mark.style.transition = '';
    night.remove();
    canvas.remove();
  }
}

// WOODBLOCK: the page is the block. A sheet of washi is laid over it and rubbed,
// and what's on the page comes through in black; then eight colors, each from a
// block of its own, light to dark, make it a print, with a great wave breaking
// over it. A letter for each block: its square is that block's color. Then the
// sheet is peeled off, and there's the page.
const INKS = [ // what each leaves of the paper's light; how much of its wood shows
  { ink: [0.13, 0.14, 0.2], grain: 0.1 }, // sumi, the lines
  { ink: [0.96, 0.8, 0.47], grain: 0.5 }, // ochre
  { ink: [0.95, 0.67, 0.56], grain: 0.6 }, // rose
  { ink: [0.7, 0.83, 0.86], grain: 0.6 }, // water
  { ink: [0.38, 0.59, 0.7], grain: 0.7 }, // blue
  { ink: [0.43, 0.53, 0.63], grain: 0.8 }, // slate
  { ink: [0.85, 0.27, 0.17], grain: 0.75 }, // vermilion
  { ink: [0.12, 0.25, 0.43], grain: 0.75 }, // Prussian blue
  { ink: [0.2, 0.33, 0.52], grain: 1 }, // and the sky's, wiped away to nothing
];
const [SUMI, OCHRE, ROSE, WATER, BLUE, SLATE, RED, PRUSSIAN, SKY] = INKS.keys();

const SHEET = `attribute vec2 at; varying vec2 uv; void main() { uv = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }`;
const LOOSE = `attribute vec2 at, from; attribute vec4 tint; varying vec2 where; varying vec4 color; void main() { where = from; color = tint; gl_Position = vec4(at, 0.0, 1.0); }`;
const NOISE = `precision highp float;
varying vec2 uv;
uniform vec2 size;
uniform sampler2D noise;
float n(vec2 p) { vec2 i = floor(p), f = fract(p); return texture2D(noise, (i + f * f * (3.0 - 2.0 * f) + 0.5) / 256.0).r; }
float fbm(vec2 p) { return n(p) * 0.5 + n(p * 2.03 + 17.0) * 0.27 + n(p * 4.1 + 41.0) * 0.15 + n(p * 8.3 + 5.0) * 0.08; }
`;
// Washi: cream, cloudy, with long fibers in it.
const PAPER = `${NOISE}
float fiber(vec2 p, float a) {
  p = mat2(cos(a), sin(a), -sin(a), cos(a)) * p;
  p.y += 14.0 * n(p * 0.012);
  float r = 1.0 - abs(n(p * vec2(0.016, 0.42)) - 0.5) * 2.0;
  return smoothstep(0.965, 1.0, r) * smoothstep(0.5, 0.75, n(p * vec2(0.02, 0.09) + 80.0));
}
void main() {
  vec2 p = uv * size;
  vec3 c = vec3(0.957, 0.925, 0.852);
  c *= 0.965 + 0.06 * fbm(p * 0.011) + 0.03 * (n(p * 0.9) - 0.5);
  c += 0.05 * (fiber(p, 0.35) + fiber(p + 300.0, 2.2)) - 0.075 * (fiber(p + 900.0, 1.1) + fiber(p + 70.0, 2.9));
  gl_FragColor = vec4(c, 1.0);
}`;
// One block's color, over what's printed already, as far as the baren has got.
const BLOCK = `${NOISE}
uniform sampler2D sheet, block;
uniform vec3 channel, ink;
uniform vec2 off;
uniform float seed, grain, rubbed;
float cut(vec2 p) { return dot(texture2D(block, p / size).rgb, channel); }
void main() {
  vec2 p = uv * size;
  // The knife wasn't quite true, nor was the paper laid quite right.
  vec2 q = p + off + (vec2(n(p * 0.09), n(p * 0.09 + 50.0)) - 0.5) * 1.3 + (vec2(n(p * 0.35 + 9.0), n(p * 0.35 + 90.0)) - 0.5) * 0.5;
  float m = cut(q);
  // Its wood.
  vec2 w = p + seed * vec2(391.0, 177.0);
  float ring = fract(w.y * 0.028 + 6.0 * n(w * vec2(0.0019, 0.0085)) + 0.9 * n(w * vec2(0.006, 0.05)));
  ring = smoothstep(0.0, 0.8, ring) * (1.0 - smoothstep(0.86, 1.0, ring));
  float pore = smoothstep(0.55, 0.9, n(w * vec2(0.035, 0.95)));
  float cloud = fbm(w * 0.016), speck = n(w * 0.8);
  float take = 1.0 - grain * (0.3 * ring + 0.13 * pore + 0.22 * (cloud - 0.35)) - 0.06 * speck;
  // Ink squeezed out to the edges of what's cut.
  float around = 0.25 * (cut(q + vec2(1.7, 0.0)) + cut(q - vec2(1.7, 0.0)) + cut(q + vec2(0.0, 1.7)) + cut(q - vec2(0.0, 1.7)));
  take += 0.3 * grain * clamp((m - around) * 2.0, 0.0, 1.0);
  // The baren goes to and fro across the sheet, and the ink takes on the
  // paper's high spots first.
  float lanes = 3.0, down = clamp((1.0 - uv.y) * lanes + 0.35 * (n(p * 0.012 + seed) - 0.5), 0.0, lanes - 0.01), lane = floor(down);
  float to = mod(lane + seed, 2.0) < 1.0 ? uv.x : 1.0 - uv.x;
  float when = (lane + 0.8 * to + 0.2 * fract(down)) / lanes;
  float past = (rubbed * 1.45 - when) / 0.45;
  float on = smoothstep(0.0, 0.35, past - 0.55 * (0.6 * speck + 0.4 * ring));
  vec3 c = texture2D(sheet, uv).rgb;
  gl_FragColor = vec4(c * mix(vec3(1.0), ink, clamp(m * take * on, 0.0, 1.0)), 1.0);
}`;
// The sheet, coming down onto the page or curling up off it, around a roll whose
// near side is at \`roll\`, along \`way\`. Past that there's only its shadow.
const CURL = `precision highp float;
varying vec2 uv;
uniform vec2 size, way;
uniform float roll, r;
uniform sampler2D sheet;
bool on(vec2 p) { return p.x >= 0.0 && p.y >= 0.0 && p.x <= size.x && p.y <= size.y; }
vec3 ink(vec2 p) { return texture2D(sheet, vec2(p.x, size.y - p.y) / size).rgb; }
// From behind: the paper, and what's printed showing through it.
vec3 back(vec2 p) { return mix(vec3(0.93, 0.895, 0.82), ink(p), 0.2); }
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float s = dot(p, way), past = s - roll;
  vec2 flat_ = p - way * s;
  vec4 c = vec4(0.0);
  if (past <= 0.0) {
    vec2 over = flat_ + way * (roll + 3.14159 * r - past);
    if (on(over)) c = vec4(back(over) * 0.97, 1.0);
    else {
      vec2 edge = clamp(over, vec2(0.0), size) - over;
      c = vec4(ink(p) * (1.0 - 0.3 * exp(-length(edge) / (r * 0.35))), 1.0);
    }
  } else {
    float a = past < r ? asin(past / r) : 0.0;
    vec2 over = flat_ + way * (roll + r * (3.14159 - a)), under = flat_ + way * (roll + r * a);
    if (past < r && on(over)) c = vec4(back(over) * (0.62 + 0.42 * cos(a - 0.45)), 1.0);
    else if (past < r && on(under)) c = vec4(ink(under) * (0.55 + 0.45 * cos(a)), 1.0);
    else c = vec4(0.0, 0.0, 0.0, 0.34 * exp(-max(0.0, past - r * 0.8) / (r * 0.4)));
  }
  gl_FragColor = c;
}`;

// The canvas it's all shown on, and what draws on it with those.
function printer(W, H, dpr) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) });
  const gl = canvas.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, preserveDrawingBuffer: true });
  if (!gl) throw new Error('no WebGL');
  const shader = (type, text) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, text);
    gl.compileShader(s);
    return s;
  };
  const program = (text, loose = false) => { // over the whole of it, or for bits of a picture
    const p = gl.createProgram();
    gl.attachShader(p, shader(gl.VERTEX_SHADER, loose ? LOOSE : SHEET));
    gl.attachShader(p, shader(gl.FRAGMENT_SHADER, text));
    ['at', 'from', 'tint'].forEach((name, i) => gl.bindAttribLocation(p, i, name));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) || 'lost');
    return p;
  };
  const whole = gl.createBuffer(), pieces = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, whole);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  // From a drawing, or of a size with nothing in it yet.
  const texture = (from, wrap = gl.CLAMP_TO_EDGE, small = false) => { // small: it's drawn that way too
    const t = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t);
    for (const [name, v] of [[gl.TEXTURE_WRAP_S, wrap], [gl.TEXTURE_WRAP_T, wrap], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, name, v);
    if (from instanceof HTMLCanvasElement) {
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from);
      gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
      if (small) { gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); }
    } else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, from.w, from.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, from.data ?? null);
    return t;
  };
  const noise = texture({ w: 256, h: 256, data: Uint8Array.from({ length: 256 * 256 * 4 }, () => Math.random() * 256) }, gl.REPEAT);
  // `values`: a number, a list of them, or a texture, by name. Onto the screen,
  // or onto a sheet.
  const draw = (p, values, onto = null) => {
    gl.bindFramebuffer(gl.FRAMEBUFFER, onto?.frame ?? null);
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.useProgram(p);
    let unit = 0;
    for (const [name, v] of Object.entries({ size: [W, H], noise, ...values })) {
      const at = gl.getUniformLocation(p, name);
      if (!at) continue;
      if (typeof v === 'number') gl.uniform1f(at, v);
      else if (Array.isArray(v)) gl[`uniform${v.length}fv`](at, v);
      else { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, v); gl.uniform1i(at, unit++); }
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, whole);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  // Over what's on the screen, this many bits of a picture: six corners each, a
  // corner being where it goes, where on the picture it's from, and its color.
  const bits = (p, picture, corners, count) => {
    gl.useProgram(p);
    gl.bindTexture(gl.TEXTURE_2D, picture);
    gl.uniform1i(gl.getUniformLocation(p, 'all'), 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, pieces);
    gl.bufferData(gl.ARRAY_BUFFER, corners.subarray(0, count * 48), gl.STREAM_DRAW);
    [[2, 0], [2, 8], [4, 16]].forEach(([n, at], i) => { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 32, at); });
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.drawArrays(gl.TRIANGLES, 0, count * 6);
    gl.disable(gl.BLEND);
    for (const i of [1, 2]) gl.disableVertexAttribArray(i);
  };
  const sheet = () => {
    const face = texture({ w: canvas.width, h: canvas.height }), frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, face, 0);
    return { face, frame };
  };
  return { canvas, program, texture, draw, bits, sheet, noise, close: () => gl.getExtension('WEBGL_lose_context')?.loseContext() };
}

// The nine blocks, cut: three drawings, a block in each one's red, green and blue.
function carve(W, H, dpr, { mark, letters }) {
  const planks = [0, 1, 2].map(() => {
    const el = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) });
    const g = el.getContext('2d', { alpha: false });
    g.scale(dpr, dpr);
    g.lineCap = g.lineJoin = 'round';
    return g;
  });
  const shade = (k, v) => `rgb(${[0, 1, 2].map((i) => (i === k % 3 ? Math.round(v * 255) : 0)).join(' ')})`;
  // `how` draws with what it's given: in block k, this strongly (or running
  // through these, [where, how strongly], from one point to another); or cut out
  // of every block, so that what goes there next is all there is.
  const ink = (k, how, v = 1) => {
    const g = planks[Math.floor(k / 3)];
    g.globalCompositeOperation = 'lighter';
    if (typeof v === 'number') g.fillStyle = shade(k, v);
    else {
      const run = g.createLinearGradient(...v.from, ...v.to);
      for (const [at, much] of v.stops) run.addColorStop(at, shade(k, much));
      g.fillStyle = run;
    }
    g.strokeStyle = g.fillStyle;
    how(g);
  };
  const clear = (how) => { for (const g of planks) { g.globalCompositeOperation = 'source-over'; g.fillStyle = g.strokeStyle = '#000'; how(g); } };
  const fill = (path) => (g) => g.fill(path);
  const line = (path, width) => (g) => { g.lineWidth = width; g.stroke(path); };

  // A smooth line through these, as n points; and shapes from points.
  const through = (pts, n = 60) => Array.from({ length: n + 1 }, (_, j) => {
    const t = (j / n) * (pts.length - 1), i = Math.min(pts.length - 2, Math.floor(t)), f = t - i;
    const [a, b, c, d] = [pts[Math.max(0, i - 1)], pts[i], pts[i + 1], pts[Math.min(pts.length - 1, i + 2)]];
    return [0, 1].map((k) => 0.5 * (2 * b[k] + (c[k] - a[k]) * f + (2 * a[k] - 5 * b[k] + 4 * c[k] - d[k]) * f * f + (3 * b[k] - a[k] - 3 * c[k] + d[k]) * f ** 3));
  });
  const shape = (pts, path = new Path2D()) => { pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); path.closePath(); return path; };
  const along = (pts) => { const path = new Path2D(); pts.forEach(([x, y], i) => (i ? path.lineTo(x, y) : path.moveTo(x, y))); return path; };
  // A line that swells and thins, as one cut on both sides does.
  const swell = (pts, width, path = new Path2D()) => {
    const side = (s) => pts.map(([x, y], i) => {
      const [ax, ay] = pts[Math.max(0, i - 1)], [bx, by] = pts[Math.min(pts.length - 1, i + 1)], l = Math.hypot(bx - ax, by - ay) || 1;
      const w = s * width * 0.5 * Math.sin(Math.PI * (0.04 + 0.92 * (i / (pts.length - 1)))) ** 0.7;
      return [x - ((by - ay) / l) * w, y + ((bx - ax) / l) * w];
    });
    return shape([...side(1), ...side(-1).reverse()], path);
  };

  const wide = W > 700;
  const M = wide ? 18 : 9; // the sheet's margin
  const column = document.querySelector('.hero').getBoundingClientRect();
  const frame = new Path2D();
  frame.rect(M, M, W - 2 * M, H - 2 * M);
  for (const g of planks) { g.save(); g.clip(frame); }

  // Small things stay off the page's words and pictures.
  const taken = visible('.home :is(.row-title, .row-detail, .went, h2, .shelf-more, .thumb, .row-state, .upload)').map((el) => {
    const words = document.createRange();
    words.selectNodeContents(el);
    return (el.matches('.thumb, .row-state') ? el : words).getBoundingClientRect();
  });
  const free = (x, y, by) => !taken.some((r) => x > r.left - by && x < r.right + by && y > r.top - by && y < r.bottom + by);

  // ---- the sky ----
  const sea = H * (wide ? 0.74 : 0.85); // where it ends
  ink(SKY, fill(frame), { from: [0, M], to: [0, sea * 0.5], stops: [[0, 1], [0.12, 0.86], [0.4, 0.34], [0.7, 0.09], [1, 0]] });
  ink(ROSE, fill(frame), { from: [0, sea * 0.42], to: [0, sea], stops: [[0, 0], [0.5, 0.2], [1, 0.8]] });
  ink(OCHRE, fill(frame), { from: [0, sea * 0.25], to: [0, sea], stops: [[0, 0], [0.6, 0.34], [1, 0.6]] });

  const sun = wide ? { x: Math.min(W - M - 130, (column.right + W) / 2 + 20), y: H * 0.33, r: Math.min(H * 0.125, 130) } : { x: W * 0.74, y: H * 0.475, r: W * 0.17 };
  const disc = new Path2D();
  disc.arc(sun.x, sun.y, sun.r, 0, 2 * Math.PI);
  clear(fill(disc));
  ink(RED, fill(disc), { from: [0, sun.y - sun.r], to: [0, sun.y + sun.r], stops: [[0, 1], [0.55, 0.95], [1, 0.62]] });

  // Mist, in long bars with round ends, one over another.
  const mist = (bars) => {
    const all = new Path2D();
    for (const [x, y, w, h] of bars) all.roundRect(x, y, w, h, h / 2);
    ink(SUMI, line(all, 2.4), 0.55);
    clear(fill(all));
    for (const [x, y, w, h] of bars) {
      const p = new Path2D();
      p.roundRect(x, y, w, h, h / 2);
      ink(ROSE, fill(p), { from: [0, y], to: [0, y + h], stops: [[0, 0.02], [1, 0.3]] });
    }
  };
  const b = sun.r * 0.17;
  mist([[sun.x - sun.r * 1.9, sun.y + sun.r * 0.3, sun.r * 2.5, b], [sun.x - sun.r * 1.1, sun.y + sun.r * 0.3 + b, sun.r * 3, b], [sun.x - sun.r * 0.5, sun.y + sun.r * 0.3 + 2 * b, sun.r * 1.5, b]]);
  if (column.left > 200) mist([[M - 40, H * 0.2, column.left * 0.62, 20], [M - 40, H * 0.2 + 20, column.left * 0.4, 20], [M + 60, H * 0.2 - 20, column.left * 0.3, 20]]);

  // Plovers.
  for (const [x, y, s, t] of [[-1.95, -0.62, 1, -0.2], [-1.5, -0.95, 0.8, 0.1], [-1.42, -0.42, 0.75, -0.05], [-2.35, -0.98, 0.62, 0.15], [-1.02, -1.18, 0.6, -0.25]]) {
    const k = Math.max(9, sun.r * 0.17) * s, at = [sun.x + x * sun.r, sun.y + y * sun.r], turn = ([a, b]) => [at[0] + (a * Math.cos(t) - b * Math.sin(t)) * k, at[1] + (a * Math.sin(t) + b * Math.cos(t)) * k];
    if (!free(...at, k * 1.5)) continue;
    for (const wing of [[[-1.25, -0.35], [-0.6, -0.55], [0, 0.1]], [[0, 0.1], [0.45, -0.75], [1.2, -0.7]]]) ink(SUMI, fill(swell(through(wing.map(turn), 14), k * 0.3)));
    ink(SUMI, fill(swell([[-0.35, 0.2], [0, 0.16], [0.5, 0.02]].map(turn), k * 0.42)));
  }

  // Mount Fuji.
  const f = wide ? { x: sun.x - 30, y: sea - H * 0.2, w: H * 0.42 } : { x: W * 0.7, y: sea - H * 0.1, w: W * 0.42 };
  for (const el of visible('.home .thumb')) { // its top clear of the pictures, if there's the room
    const r = el.getBoundingClientRect();
    if (r.right > f.x - 30 && r.left < f.x + 30 && r.bottom + 12 < sea - 40) f.y = Math.max(f.y, r.bottom + 12);
  }
  const tall = sea - f.y + 4;
  const slope = (side) => through([[0.055, 0], [0.13, 0.17], [0.25, 0.42], [0.45, 0.7], [0.72, 0.89], [1.1, 1]].map(([x, y]) => [f.x + side * x * f.w, f.y + y * tall]), 40);
  const left = slope(-1), right = slope(1);
  const lip = [[-0.02, 0.022], [0.012, -0.012], [0.03, 0.016]].map(([x, y]) => [f.x + x * f.w, f.y + y * tall]);
  const fuji = shape([...left.toReversed(), ...lip, ...right]);
  clear(fill(fuji));
  ink(SLATE, fill(fuji), { from: [0, f.y], to: [0, sea], stops: [[0, 1], [0.5, 0.85], [1, 0.2]] });
  ink(ROSE, fill(fuji), { from: [0, f.y + tall * 0.5], to: [0, sea], stops: [[0, 0], [1, 0.5]] });
  // Its snow, running down in points.
  const snow = [];
  const reach = 0.46, across = 9;
  const edge = (side, v) => side[Math.round(v * 40)];
  for (let i = 0; i <= across * 2; i++) {
    const v = i / (across * 2), low = i % 2 === 0;
    const deep = low ? reach * (0.92 + 0.34 * Math.sin(i * 2.4)) : reach * (0.42 + 0.16 * Math.sin(i * 1.7));
    const at = Math.min(0.99, deep) * 0.62;
    const [lx, ly] = edge(left, at), [rx] = edge(right, at);
    snow.push([mix(lx, rx, v), ly]);
  }
  const cap = shape([...left.slice(0, Math.round(reach * 0.6 * 40)).reverse(), ...lip, ...right.slice(0, Math.round(reach * 0.6 * 40)), ...snow.toReversed()]);
  clear(fill(cap));
  ink(SUMI, fill(swell(left, 2.2)));
  ink(SUMI, fill(swell(right, 2.2)));
  ink(SUMI, line(along([left[0], ...lip, right[0]]), 1.4));

  // ---- the page ----
  carvePage({ ink, clear, fill, line, along, mark, letters });

  // ---- the sea, over all that ----
  const u = Math.min((H * 0.86) / 1000, (W * (wide ? 0.64 : 0.78)) / 700); // the wave's own measure
  const X = Math.max(M - 40 * u, column.left - 690 * u), Y = H - 1000 * u;
  const put = (pts) => pts.map(([x, y]) => [X + x * u, Y + y * u]);
  const pen = Math.max(1.5, 3 * u); // the thickest line

  // Foam: claws, and what else is white with them, outlined as one.
  let seed = 7;
  const chance = (a, b) => { seed = (seed * 16807) % 2147483647; return a + (seed / 2147483647) * (b - a); }; // the same print every time
  let claws = [], shades = [], creases = [];
  const claw = ([x, y], heading, length, width, bend, deep = 0) => {
    const n = 12, spine = [];
    let a = heading, px = x, py = y;
    for (let i = 0; i <= n; i++) {
      spine.push([px, py, a]);
      a += (bend / n) * (0.4 + 1.2 * (i / n));
      px += (Math.cos(a) * length) / n; py += (Math.sin(a) * length) / n;
    }
    const side = (s, of = 1, shift = 0) => spine.map(([sx, sy, sa], i) => {
      const w = width * (s * of + shift) * (1 - (i / n) ** 1.6);
      return [sx - Math.sin(sa) * w, sy + Math.cos(sa) * w];
    });
    claws.push([...side(1), ...side(-1).reverse()]);
    const under = Math.sign(bend) || 1;
    shades.push([...side(under, 0.85), ...side(under, 0.25).reverse()].slice(1));
    if (length > 26 * u) creases.push(side(-under, 0.3).slice(2, 10));
    if (deep < 2) for (const at of deep ? [4, 7] : [2, 5, 8]) {
      const [sx, sy, sa] = spine[at];
      claw([sx, sy], sa - under * chance(0.75, 1.15), length * chance(0.4, 0.55), width * 0.5, bend * 1.15, deep + 1);
    }
  };
  const froth = (others) => {
    const fingers = new Path2D(), dim = new Path2D(), all = [...others, fingers];
    claws.forEach((c) => shape(c, fingers));
    shades.forEach((c) => shape(c, dim));
    for (const p of all) ink(SUMI, line(p, pen * 1.5));
    for (const p of all) clear(fill(p));
    ink(WATER, fill(dim), 0.9);
    creases.forEach((c) => ink(SUMI, fill(swell(c, pen * 0.55))));
    claws = []; shades = []; creases = [];
  };
  const heads = (pts, size) => { // round ones, along a line
    const p = new Path2D();
    pts.forEach(([x, y], i) => {
      const r = chance(0.6, 1) * size(i / (pts.length - 1)) * u;
      p.moveTo(x + r, y);
      p.arc(x, y, r, 0, 2 * Math.PI);
    });
    return p;
  };

  const swellOf = (pts, deepTo, colors, lines) => { // a swell far off or near: its top edge, down to there
    const top = through(pts, 90);
    const body = shape([...top, [pts.at(-1)[0], deepTo], [pts[0][0], deepTo]]);
    clear(fill(body));
    for (const [k, v] of colors) ink(k, fill(body), typeof v === 'number' ? v : { from: [0, Math.min(...pts.map((p) => p[1]))], to: [0, deepTo], stops: v });
    for (let i = 1; i <= lines.n; i++) {
      const v = i / (lines.n + 1);
      const row = top.map(([x, y], j) => [x, mix(y, deepTo, v ** 1.15) + Math.sin(j * 0.33 + i * 1.9) * lines.sway * (1 - v)]);
      const from = Math.floor(((i * 0.37) % 1) * 34), to = Math.min(90, from + 38 + ((i * 17) % 30));
      ink(lines.k, fill(swell(row.slice(from, to), lines.w)));
    }
    ink(SUMI, fill(swell(top, pen * 0.8)));
  };
  swellOf([[-10, sea], [W * 0.3, sea - 1], [W * 0.6, sea + 1], [W + 10, sea]], H, [[WATER, 0.8], [BLUE, [[0, 0.65], [0.3, 0.1], [1, 0]]]], { n: 9, k: BLUE, w: 3.4 * Math.max(0.7, u), sway: 1.5 });
  const D = H - sea;
  swellOf([[-10, sea + D * 0.3], [W * 0.35, sea + D * 0.42], [W * 0.62, sea + D * 0.24], [W * 0.82, sea + D * 0.3], [W + 10, sea + D * 0.2]], H, [[WATER, 1], [BLUE, [[0, 0.95], [1, 0.4]]]], { n: 5, k: PRUSSIAN, w: 7 * Math.max(0.6, u), sway: 4 });

  // A boat in the trough, a puzzle for its sail.
  {
    const c = Math.max(11, 27 * u), x = wide ? Math.min(W * 0.62, column.right - 130) : W * 0.64, y = sea + D * 0.3;
    const at = (list) => list.map(([a, b]) => { const t = -0.09; return [x + (a * Math.cos(t) - b * Math.sin(t)) * c, y + (a * Math.sin(t) + b * Math.cos(t)) * c]; });
    const mast = along(at([[0.1, 0.2], [0.1, -4.3]]));
    ink(SUMI, line(mast, Math.max(1.4, c * 0.12)));
    for (let k = 0; k < 9; k++) {
      const i = k % 3, j = Math.floor(k / 3), belly = (v) => 0.22 * Math.sin((v / 3) * Math.PI);
      const sq = shape(at([[i - 1.4 + belly(j), j - 4], [i - 0.4 + belly(j), j - 4], [i - 0.4 + belly(j + 1), j - 3], [i - 1.4 + belly(j + 1), j - 3]]));
      ink(SUMI, line(sq, 2.4));
      clear(fill(sq));
      ink(SUMI, line(sq, 0.8));
      if (k === 0) ink(OCHRE, fill(sq));
      if (k === 2 || k === 6) ink(PRUSSIAN, fill(sq));
    }
    const hull = shape(at([...through([[-2.9, -0.75], [-2.1, 0.02], [0, 0.22], [1.9, -0.05], [3.1, -0.95]], 20), ...through([[2.7, 0.3], [1.9, 1.15], [0, 1.4], [-2, 1.1], [-2.9, -0.75]], 20)]));
    ink(SUMI, line(hull, 2.4));
    clear(fill(hull));
    ink(OCHRE, fill(hull));
    ink(SLATE, fill(hull), { from: [0, y - c * 0.2], to: [0, y + c], stops: [[0, 0], [1, 0.9]] });
    // The water it's in.
    const wash = through(at([[-3.5, 1.12], [-2.2, 0.82], [-0.6, 1.08], [1, 0.8], [2.3, 1.05], [3.6, 0.82]]), 30);
    const over = shape([...wash, ...at([[2.2, 1.35], [0, 1.6], [-2.2, 1.45]])]);
    clear(fill(over));
    ink(WATER, fill(over));
    ink(BLUE, fill(over), 0.9);
    ink(SUMI, fill(swell(wash, pen * 0.7)));
  }

  // The great wave: its back, then its face, between the line of its hollow and
  // the line of its crest, both from the trough up and over to the tip.
  const back = put(through([[250, 150], [90, 270], [-120, 500], [-420, 690], [-900, 800], [-1700, 840], [-2600, 850]]));
  const behind = shape([...back, [-10 - W, H + 5], put([[110, 1040]])[0]]);
  clear(fill(behind));
  ink(WATER, fill(behind));
  ink(BLUE, fill(behind), { from: put([[0, 200]])[0], to: put([[0, 1000]])[0], stops: [[0, 1], [1, 0.55]] });
  ink(PRUSSIAN, fill(behind), { from: put([[0, 480]])[0], to: put([[0, 1000]])[0], stops: [[0, 0], [1, 0.75]] });
  for (let i = 1; i < 9; i++) ink(i % 2 ? PRUSSIAN : SUMI, fill(swell(back.map(([x, y], j) => [x + i * 7 * u, y + (i * (34 + j * 0.35) + Math.sin(j * 0.3 + i) * 5) * u]).slice(2 + i, 60 - ((i * 7) % 20)), (i % 2 ? 11 : 2.5) * u)));
  ink(SUMI, fill(swell(back, pen)));

  const N = 100;
  const hollow = put(through([[1250, 1010], [960, 985], [690, 930], [480, 830], [355, 690], [315, 545], [345, 415], [430, 325], [540, 300], [628, 345]], N));
  const crest = put(through([[900, 1260], [420, 1210], [90, 1050], [-60, 840], [-70, 610], [10, 400], [150, 230], [330, 140], [510, 150], [640, 260], [668, 372]], N));
  const between = (v, j) => [mix(hollow[j][0], crest[j][0], v), mix(hollow[j][1], crest[j][1], v)];
  const face = shape([...hollow, ...crest.toReversed()]);
  clear(fill(face));
  ink(WATER, fill(face));
  // Bands that run up it and draw together at the top.
  const band = (k, v, w, from = 0, to = N) => {
    const js = Array.from({ length: to - from + 1 }, (_, i) => from + i);
    const half = (j) => (w / 2) * Math.sin(Math.PI * mix(0.05, 0.95, (j - from) / (to - from))) ** 0.6;
    ink(k, fill(shape([...js.map((j) => between(v - half(j), j)), ...js.toReversed().map((j) => between(v + half(j), j))])));
  };
  [[0.16, 0.085, 4, 86], [0.33, 0.1, 0, 90], [0.52, 0.12, 0, 88], [0.71, 0.11, 2, 80], [0.89, 0.1, 5, 74]].forEach(([v, w, from, to]) => { band(PRUSSIAN, v, w, from, to); band(BLUE, v + w * 0.72, w * 0.4, from + 4, to - 6); });
  [0.045, 0.245, 0.43, 0.61, 0.8].forEach((v) => band(SUMI, v, 0.006, 8, 84));
  ink(SUMI, fill(swell(hollow, pen)));

  // Its foam: a cap along the crest, breaking into claws.
  // Where the foam ends on the face, from halfway up the crest to its tip.
  const rim = [];
  for (let j = 46; j <= N; j++) rim.push(between(mix(0.93, 0.1, ((j - 46) / (N - 46)) ** 1.25), j));
  const foam = [...crest.slice(46), ...rim.toReversed()];
  for (let i = 1; i < rim.length; i += 3) {
    const v = i / rim.length, [ax, ay] = rim[Math.max(0, i - 2)], [bx, by] = rim[Math.min(rim.length - 1, i + 2)];
    const heading = Math.atan2(by - ay, bx - ax) + mix(1.15, 0.7, v) + chance(-0.15, 0.15);
    const from = [rim[i][0] - Math.cos(heading) * 16 * u, rim[i][1] - Math.sin(heading) * 16 * u]; // rooted in it
    claw(from, heading, mix(44, 122, v) * chance(0.8, 1.2) * u, mix(15, 24, v) * u, mix(0.9, 1.5, v));
  }
  for (let i = 0; i < 5; i++) claw(crest[N - 14 + i * 3], mix(0.1, 1.2, i / 4), mix(74, 112, i / 4) * u, 21 * u, 1.5);
  froth([shape(foam), heads(crest.slice(44).filter((_, i) => i % 2 === 0), (v) => 12 + 8 * v)]);
  // The cap's own folds.
  for (let i = 0; i < 9; i++) {
    const v = 0.12 + i * 0.09, from = 50 + i * 2, to = N - 4 - (i % 3) * 5;
    const row = [];
    for (let j = from; j <= to; j++) { const t = (j - 46) / (N - 46), low = mix(0.93, 0.1, t ** 1.25); row.push(between(mix(1, low, v), j)); }
    ink(i % 2 ? WATER : SUMI, fill(swell(row, (i % 2 ? 9 : 2) * u)));
  }

  // Spray.
  for (let i = 0; i < 90; i++) {
    const j = Math.round(chance(52, N)), [x, y] = crest[j];
    const out = chance(16, 150) * u * chance(0.4, 1), a = chance(-1.9, 0.5);
    const drop = new Path2D(), r = chance(1.4, 5.2) * Math.max(0.6, u), at = [x + Math.cos(a) * out, y + Math.sin(a) * out];
    if (!free(...at, r + 1)) continue;
    drop.arc(...at, r, 0, 2 * Math.PI);
    ink(SUMI, line(drop, 1.6), 0.9);
    clear(fill(drop));
  }

  // A nearer swell, across the bottom, just breaking.
  const top = wide ? 0.85 : 0.8, tallest = (wide ? 185 : 150) * u;
  const peak = W * top, near = through([[-10, H - 60 * u], [peak * 0.32, H - 38 * u], [peak * 0.62, H - 62 * u], [peak * 0.86, H - tallest * 0.66], [peak, H - tallest], [mix(peak, W + 60, 0.4), H - tallest * 0.7], [W + 60, H - tallest * 0.4]], 90);
  const front = shape([...near, [W + 60, H + 5], [-10, H + 5]]);
  clear(fill(front));
  ink(WATER, fill(front));
  ink(BLUE, fill(front), { from: [0, H - tallest], to: [0, H], stops: [[0, 0.1], [1, 0.8]] });
  for (let i = 0; i < 6; i++) {
    const row = near.map(([x, y], j) => [x, y + (24 + i * 33 + Math.sin(j * 0.25 + i * 2) * 4) * u]);
    ink(PRUSSIAN, fill(swell(row.slice(4 + ((i * 11) % 17), 90 - ((i * 7) % 13)), 21 * u)));
  }
  ink(SUMI, fill(swell(near, pen)));
  // Its foam, a peak of it, thrown forward and running down behind.
  const brink = near.slice(51, 71), steep = (v) => Math.exp(-(((v - 0.42) / 0.27) ** 2));
  [0.08, 0.17, 0.27, 0.37, 0.48, 0.6, 0.73, 0.86].forEach((v, i) => {
    const [x, y] = brink[Math.round(v * 19)];
    claw([x + 9 * u, y + 2 * u], mix(2.75, 1.75, v) + chance(-0.12, 0.12), (20 + 66 * steep(v)) * (i % 2 ? 0.72 : 1.1) * u, (7 + 13 * steep(v)) * u, -1.25);
  });
  froth([heads(brink, (v) => 3 + 12 * steep(v))]);

  // The artist's seal: the site's own picture.
  const stamp = wide ? 30 : 21, sx = W - M - stamp - 12, sy = H - M - stamp - 12, seal = new Path2D(), rules = new Path2D();
  seal.roundRect(sx, sy, stamp, stamp, 2);
  for (const v of [1, 2]) {
    rules.moveTo(sx + (v * stamp) / 3, sy + 3); rules.lineTo(sx + (v * stamp) / 3, sy + stamp - 3);
    rules.moveTo(sx + 3, sy + (v * stamp) / 3); rules.lineTo(sx + stamp - 3, sy + (v * stamp) / 3);
  }
  rules.rect(sx + 3, sy + 3, stamp - 6, stamp - 6);
  clear(fill(seal));
  ink(RED, fill(seal));
  clear(line(rules, 1.2));

  for (const g of planks) g.restore();
  ink(SUMI, line(frame, 1.6));
  return planks.map((g) => g.canvas);
}

// What's on the page, as it's laid out, for the blocks: its type and its lines
// in black, its buttons in red, its pictures in blue, and the wordmark.
function carvePage({ ink, clear, fill, line, along, mark, letters }) {
  const box = (r, by = 0) => { const p = new Path2D(); p.rect(r.left - by, r.top - by, r.width + 2 * by, r.height + 2 * by); return p; };
  for (const el of visible('.home > .shelf')) {
    const r = el.getBoundingClientRect();
    ink(SUMI, line(along([[r.left, r.top + 0.5], [r.right, r.top + 0.5]]), 1.2), 0.8);
  }
  const pressed = visible('.lead .row-state, .home .btn').filter((el) => getComputedStyle(el).backgroundColor !== 'rgba(0, 0, 0, 0)');
  for (const el of pressed) {
    const p = box(el.getBoundingClientRect());
    clear(fill(p));
    ink(RED, fill(p));
  }
  for (const el of visible('.home .thumb')) {
    const p = box(el.getBoundingClientRect(), 0.75);
    ink(SUMI, line(p, 2.4));
    clear(fill(p));
    for (const sq of el.querySelectorAll('rect[class]')) ink(sq.matches('.b') ? PRUSSIAN : sq.matches('.f') ? WATER : [WATER, OCHRE, SLATE, ROSE][sq.classList[0].slice(1) % 4], fill(box(sq.getBoundingClientRect())));
  }
  for (const el of visible('.home svg.icon')) {
    const r = el.getBoundingClientRect(), k = r.width / 24;
    for (const d of el.querySelectorAll('path')) {
      const p = new Path2D();
      p.addPath(new Path2D(d.getAttribute('d')), new DOMMatrix([k, 0, 0, k, r.left, r.top]));
      ink(SUMI, line(p, 1.6));
    }
  }
  // Letter by letter, where the page has them.
  eachLetter(({ ch, look, el, r }) => {
    const type = (g) => {
      g.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
      g.textAlign = 'left';
      g.fillText(ch, r.left, r.top + g.measureText('H').fontBoundingBoxAscent);
    };
    if (pressed.some((b) => b.contains(el))) clear(type); else ink(SUMI, type);
  });
  // The wordmark: a square to each block, in its color.
  ink(SUMI, line(box(mark.getBoundingClientRect(), -1), 3));
  clear(fill(box(mark.getBoundingClientRect(), -2)));
  const look = getComputedStyle(mark);
  letters.forEach((b, k) => {
    const r = b.parentElement.getBoundingClientRect(), size = parseFloat(look.fontSize);
    if (k) ink(SUMI, line(along([[r.left - 0.5, r.top], [r.left - 0.5, r.bottom]]), 1));
    ink(k, fill(box(r)));
    const set = (g) => {
      g.font = `${look.fontWeight} ${size}px ${look.fontFamily}`;
      g.textAlign = 'center';
      const at = b.getBoundingClientRect(), m = g.measureText('H');
      g.fillText(b.textContent, r.left + r.width / 2, at.top + at.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2);
    };
    if ([OCHRE, ROSE, WATER].includes(k)) ink(SUMI, set); else clear(set);
  });
}

async function woodblock({ mark, letters, calm }) {
  await settled();
  const W = document.documentElement.clientWidth, H = innerHeight;
  const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(6e6 / (W * H)));
  const { canvas, program, texture, draw, sheet, close } = printer(W, H, dpr);
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '61', pointerEvents: 'none' });
  try {
    const [paper, block, curl] = [PAPER, BLOCK, CURL].map((text) => program(text));
    const planks = carve(W, H, dpr, { mark, letters }).map((c) => texture(c));
    let now = sheet(), next = sheet();
    draw(paper, {}, now);
    // One block's worth, `rubbed` of the way over the sheet.
    const press = (k, rubbed) => draw(block, {
      sheet: now.face, block: planks[Math.floor(k / 3)], channel: [0, 1, 2].map((i) => Number(i === k % 3)),
      ink: INKS[k].ink, grain: INKS[k].grain, seed: k, off: k ? [Math.sin(k * 2.4) * 0.9, Math.cos(k * 1.7) * 0.9] : [0, 0], rubbed,
    }, next);
    const turn = () => { [now, next] = [next, now]; };
    const FLAT = { way: [1, 0], roll: 1e5, r: 1 };
    // How far the sheet is laid, of the way from one corner to the other.
    const lay = (v, angle) => {
      const way = [Math.cos(angle), Math.sin(angle)], r = Math.min(W, H) * 0.13, far = W * way[0] + H * way[1];
      draw(curl, { sheet: now.face, way, r, roll: -r * 2.2 + v * (far + r * 2.2) });
    };
    if (calm) {
      INKS.forEach((_, k) => { press(k, 1); turn(); });
      draw(curl, { sheet: now.face, ...FLAT });
      canvas.style.opacity = '0';
      document.body.append(canvas);
      const fade = (from, to) => done([canvas.animate([{ opacity: from }, { opacity: to }], { duration: 800, fill: 'forwards' })]);
      await fade(0, 1);
      await wait(4000);
      await fade(1, 0);
      return;
    }
    lay(0, 1.2);
    document.body.append(canvas);
    await run(850, (t) => lay(smooth(t / 850), 1.2));
    for (const k of INKS.keys()) {
      const ms = k === SUMI ? 1000 : k === SKY ? 800 : 420;
      await run(ms, (t) => { press(k, t / ms); draw(curl, { sheet: next.face, ...FLAT }); });
      turn();
      await wait(k === SUMI ? 200 : 40);
    }
    await wait(3400);
    await run(1150, (t) => lay(1 - smooth(t / 1150), 0.8));
  } finally {
    canvas.remove();
    close();
  }
}

// AMBERGRIS: the page goes down into the deep. Its letters and its puzzles'
// squares come loose, school together and are a sperm whale, with the wordmark's
// tile in its belly, gone gray. It swims, and dives; the tile is left behind,
// and floats up to lie on the sea for days, till it's amber. The tide takes it
// to the wordmark, and everything else swims home.

// The sea, from far down to over its waves, and the sky by the hour.
const SEA = `${NOISE}
uniform float level, clock, day, air, home, swell;
uniform vec3 page;
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float x = p.x, t = clock;
  float at = level + swell * (sin(x * 0.011 + t * 1.5) + 0.55 * sin(x * 0.024 - t * 2.1) + 0.3 * sin(x * 0.051 + t * 2.9));
  float under = p.y - at, d = under / size.y;
  float high = -cos(6.28318 * day); // the sun: 1 at noon, -1 at midnight
  float light = smoothstep(-0.8, 0.85, high), low = exp(-high * high * 6.0); // slowly, as this many days in a few seconds would flash

  // The sky.
  float up = clamp(-under / size.y, 0.0, 1.0);
  vec3 sky = mix(mix(vec3(0.075, 0.115, 0.23), vec3(0.018, 0.03, 0.085), smoothstep(0.0, 0.6, up)), mix(vec3(0.8, 0.88, 0.89), vec3(0.4, 0.62, 0.77), smoothstep(0.0, 0.7, up)), light);
  sky = mix(sky, mix(vec3(0.98, 0.63, 0.36), vec3(0.55, 0.36, 0.5), smoothstep(0.0, 0.5, up)), low * (1.0 - smoothstep(0.1, 0.75, up)) * 0.85);
  float around = 6.28318 * (day - 0.25), reach = min(size.x * 0.4, size.y * 0.55), tall = min(size.y * 0.42, size.x * 0.7);
  vec2 sun = vec2(size.x * 0.5 - cos(around) * reach, level - sin(around) * tall), moon = vec2(size.x * 0.5 + cos(around) * reach, level + sin(around) * tall);
  float disc = min(size.x, size.y) * 0.042;
  float s = length(p - sun), m = length(p - moon);
  vec3 warm = mix(vec3(1.0, 0.56, 0.26), vec3(1.0, 0.95, 0.8), smoothstep(0.0, 0.6, high));
  sky += warm * (0.3 * exp(-s / (disc * 2.2)) + 0.1 * exp(-s / (disc * 9.0))) * smoothstep(-0.4, 0.1, high) * (1.0 - 0.45 * light);
  sky = mix(sky, warm * 1.05, smoothstep(disc + 1.0, disc - 1.0, s));
  sky += vec3(0.55, 0.65, 0.85) * 0.22 * exp(-m / (disc * 3.0)) * (1.0 - light);
  sky = mix(sky, vec3(0.93, 0.94, 0.9) * (0.9 + 0.1 * n((p - moon) * 0.12 + 7.0)), smoothstep(disc * 0.8 + 1.0, disc * 0.8 - 1.0, m) * (1.0 - 0.6 * light));
  vec2 e = p + 60.0 * vec2(n(p * 0.006), n(p * 0.006 + 33.0)), g = floor(e / 31.0), q = fract(e / 31.0) - 0.5;
  float star = n(g * 1.0 + 0.5) , off = n(g + 71.5);
  sky += smoothstep(0.058, 0.0, length(q - vec2(star - 0.5, off - 0.5) * 0.85)) * step(0.52, n(g + 131.5)) * (1.0 - light) * (1.0 - low) * smoothstep(0.02, 0.2, up) * (0.45 + 0.4 * sin(t * 2.0 + star * 40.0));

  sky = mix(sky, page, air);

  // The water: green near the top, then blue, then hardly anything.
  float deep = max(d, 0.0);
  vec3 sea = mix(vec3(0.011, 0.05, 0.105), vec3(0.035, 0.235, 0.36), exp(-deep * 1.15));
  sea = mix(sea, vec3(0.2, 0.55, 0.61), exp(-deep * 4.2));
  // Light coming down through it, in shafts that lean and shift.
  float a = (x - size.x * 0.62) / (under + size.y * 0.9);
  float shaft = n(vec2(a * 9.0 + t * 0.06, t * 0.10)) * n(vec2(a * 23.0 - t * 0.11, 40.0 + t * 0.13)) + 0.35 * n(vec2(a * 47.0 + t * 0.16, 90.0));
  sea += vec3(0.16, 0.42, 0.46) * smoothstep(0.24, 0.95, shaft) * exp(-deep * 0.62) * smoothstep(0.0, 0.45, deep) * 0.85;
  // Open water, a little lighter than what swims in front of it.
  vec2 c = (p - size * vec2(0.5, 0.47)) / size;
  sea += vec3(0.012, 0.075, 0.115) * exp(-dot(c, c) * 5.0) * smoothstep(0.4, 1.4, deep);
  sea *= mix(vec3(0.17, 0.24, 0.42), vec3(1.0), mix(light, 1.0, smoothstep(0.7, 1.3, deep))) + 0.1 * low;
  sea += vec3(0.28, 0.14, 0.05) * low * exp(-deep * 7.0) * step(deep, 0.65);

  // Where they meet: a thin bright line, and light under it.
  float skin = exp(-abs(under + 1.0) * 0.55);
  vec3 col = mix(sky, sea, smoothstep(-0.75, 0.75, under));
  col += skin * (0.1 + 0.32 * light + 0.18 * low) * vec3(0.85, 0.95, 1.0);
  col = mix(mix(col, page * vec3(0.78, 0.95, 0.98), smoothstep(0.0, 0.55, home)), page, smoothstep(0.35, 1.0, home)); // by way of clear water
  col += (n(p * 0.97 + t) - 0.5) * 0.012;
  gl_FragColor = vec4(col, 1.0);
}`;
// Everything in it: bits of one picture, each in a color of its own.
const BITS = `precision highp float;
varying vec2 where; varying vec4 color;
uniform sampler2D all;
void main() { gl_FragColor = color * texture2D(all, where).a; }`;

// A sperm whale, a unit long, from its brow back to the notch of its flukes:
// how far its back and its belly are from the line down its middle, and half
// how wide it is.
const BACK = [[0, 0.088], [0.06, 0.104], [0.18, 0.112], [0.3, 0.108], [0.42, 0.106], [0.54, 0.098], [0.62, 0.09], [0.665, 0.1], [0.71, 0.077], [0.8, 0.052], [0.9, 0.03], [1, 0.016]];
const BELLY = [[0, 0.034], [0.05, 0.052], [0.16, 0.062], [0.27, 0.074], [0.36, 0.096], [0.48, 0.1], [0.6, 0.082], [0.7, 0.058], [0.8, 0.036], [0.9, 0.022], [1, 0.013]];
const WIDTH = [[0, 0.056], [0.08, 0.074], [0.2, 0.08], [0.32, 0.088], [0.46, 0.09], [0.6, 0.07], [0.72, 0.045], [0.84, 0.023], [1, 0.012]];
const profile = (table) => (s) => {
  const i = Math.max(0, Math.min(table.length - 2, table.findIndex(([at]) => at > s) - 1)), [a, v] = table[i], [b, w] = table[i + 1];
  return s >= 1 ? table.at(-1)[1] : mix(v, w, smooth((s - a) / (b - a)));
};
// The squares it's made of, in rows from its brow to its tail that narrow as it
// does: how far back each is, its place off the middle (up, and toward us), the
// two ways it lies ([back, up, toward us]), and which way it faces.
function whaleSkin(rows) {
  const back = profile(BACK), belly = profile(BELLY), width = profile(WIDTH);
  const blunt = (s) => (s >= 0.055 ? 1 : (1 - (1 - s / 0.055) ** 2.6) ** (1 / 2.6));
  const from = -0.75, turn = 4.15; // round from over its back to under its belly
  const point = (s, a) => {
    const c = Math.cos(a), z = Math.sin(a), k = blunt(s), box = mix(0.72, 1, clamp((s - 0.25) / 0.2));
    return [s, Math.sign(c) * Math.abs(c) ** box * (c > 0 ? back(s) : belly(s)) * k, Math.sign(z) * Math.abs(z) ** box * width(s) * k];
  };
  const less = (a, b) => a.map((v, i) => v - b[i]);
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const unit = (v) => { const l = Math.hypot(...v) || 1; return v.map((x) => x / l); };
  const squares = [];
  const patch = (a, b, c, d, more) => { // its corners, round it
    const mid = a.map((v, i) => (v + b[i] + c[i] + d[i]) / 4);
    const u = a.map((_, i) => (b[i] + c[i] - a[i] - d[i]) / 4), v = a.map((_, i) => (c[i] + d[i] - a[i] - b[i]) / 4);
    squares.push({ at: mid, u, v, out: unit(cross(v, u)), size: Math.min(Math.hypot(...u), Math.hypot(...v)) * 2, ...more });
  };
  // Its flukes, flat across the end of it, and the near flipper: too thin for a far side.
  for (const side of [-1, 1]) {
    const lead = (w) => 0.955 + 0.075 * w ** 1.5, trail = (w) => 1.04 + 0.035 * Math.sin(w * Math.PI * 0.9) + 0.012 * w, across = 8, deep = 5;
    for (let i = 0; i < across; i++) {
      for (let j = 0; j < deep; j++) {
        const spot = (p, q) => { const w = p / across; return [mix(lead(w), Math.max(lead(w) + 0.004, trail(w)), q / deep), -0.004 * w, side * w * 0.18]; };
        patch(spot(i, j), spot(i, j + 1), spot(i + 1, j + 1), spot(i + 1, j), { thin: true, fluke: true });
      }
    }
  }
  // Its jaw, narrow and a little open.
  const jaw = (v, a) => { // from its tip back to the hinge, up inside the head
    const s = mix(0.052, 0.315, v), r = mix(0.0065, 0.017, v ** 1.2) * Math.min(1, 0.45 + v * 9);
    return [s, -mix(belly(0.09) + 0.021, 0.071, v ** 1.5) + Math.cos(a) * r, mix(0.004, 0.03, v) + Math.sin(a) * r * 1.4];
  };
  for (let i = 15; i >= 0; i--) {
    for (let j = 0; j < 3; j++) {
      const v = i / 16, w = (i + 1) / 16, a = 0.15 + j * 0.85;
      patch(jaw(v, a), jaw(w, a), jaw(w, a + 0.85), jaw(v, a + 0.85), { jaw: true });
    }
  }
  const step = (s) => Math.max(0.0115, ((back(s) + belly(s)) * 0.5 + width(s)) * 0.5 * (turn / rows));
  const stops = [0.0006];
  while (stops.at(-1) < 0.985) {
    const s = stops.at(-1), want = step(s);
    let next = s, run = 0; // round its brow, by the way there and not only the way back
    while (run < want && next < 1) { const more = 0.0006, rise = ((blunt(next + more) - blunt(next)) * 0.085); run += Math.hypot(more, rise); next += more; }
    stops.push(next);
  }
  for (let i = stops.length - 2; i >= 0; i--) { // the tail first, so that what's nearer is over it
    for (let j = 0; j < rows; j++) {
      const a = from + (j / rows) * turn, b = from + ((j + 1) / rows) * turn, s = stops[i], e = stops[i + 1], mid = (a + b) / 2;
      patch(point(s, a), point(e, a), point(e, b), point(s, b), { row: j, belly: Math.cos(mid) < -0.55, eye: false });
    }
  }
  for (let i = 0; i < 6; i++) {
    for (let j = 0; j < 3; j++) {
      const spot = (p, q) => { const v = p / 6; return [0.345 + 0.07 * v + mix(0, 0.055 * (1 - 0.55 * v ** 2), q / 3), -0.052 - 0.085 * v, 0.079 + 0.052 * v]; };
      patch(spot(i, j), spot(i, j + 1), spot(i + 1, j + 1), spot(i + 1, j), { thin: true });
    }
  }
  const eye = squares.filter((q) => q.row !== undefined).reduce((a, b) => { const far = (q) => Math.hypot(q.at[0] - 0.285, q.at[1] + 0.036) + (q.at[2] < 0 ? 1 : 0); return far(b) < far(a) ? b : a; });
  eye.eye = true;
  return squares;
}

// What there is to swim: each letter on screen and each square of the puzzles'
// pictures, in place and in its color; and one picture with all of them on it.
function plankton({ mark, letters, dpr, color }) {
  const SIDE = 2048, el = Object.assign(document.createElement('canvas'), { width: SIDE, height: SIDE }), g = el.getContext('2d');
  g.fillStyle = '#fff';
  let x = 0, y = 0, row = 0;
  // Somewhere on the picture for one of this size, and where that is.
  const place = (w, h, paint) => {
    const W = Math.ceil(w * dpr) + 6, H = Math.ceil(h * dpr) + 6;
    if (x + W > SIDE) { x = 0; y += row; row = 0; }
    if (y + H > SIDE) return null;
    const at = [x + 3, y + 3];
    x += W; row = Math.max(row, H);
    g.save();
    g.translate(...at); g.scale(dpr, dpr);
    paint();
    g.restore();
    return [at[0] / SIDE, at[1] / SIDE, (at[0] + w * dpr) / SIDE, (at[1] + h * dpr) / SIDE];
  };
  // Drawn a little inside its place, so its edges are smooth however it turns.
  const square = place(40, 40, () => g.fillRect(1.5, 1.5, 37, 37));
  const tile = place(40, 40, () => { g.beginPath(); g.roundRect(1, 1, 38, 38, 6.6); g.fill(); });
  const glow = place(128, 128, () => {
    const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
    [[0, 1], [0.12, 0.72], [0.3, 0.33], [0.55, 0.1], [0.8, 0.02], [1, 0]].forEach(([at, a]) => fade.addColorStop(at, `rgb(255 255 255 / ${a})`));
    g.fillStyle = fade; g.fillRect(0, 0, 128, 128); g.fillStyle = '#fff';
  });
  const seen = new Map(), type = [], squares = [];
  const letter = (ch, look, left, base, ink) => {
    const size = parseFloat(look.fontSize), font = `${look.fontWeight} ${size}px ${look.fontFamily}`, key = `${font} ${ch}`;
    if (!seen.has(key)) {
      g.font = font;
      const w = g.measureText(ch).width + 4, h = size * 1.3;
      seen.set(key, { w, h, on: place(w, h, () => { g.font = font; g.fillText(ch, 2, size); }) });
    }
    const { w, h, on } = seen.get(key);
    if (on) type.push({ on, x: left - 2 + w / 2, y: base - size + h / 2, w, h, size, ink });
  };
  const measure = document.createElement('canvas').getContext('2d');
  eachLetter(({ ch, look, r }) => {
    measure.font = `${look.fontWeight} ${look.fontSize} ${look.fontFamily}`;
    letter(ch, look, r.left, r.top + measure.measureText('H').fontBoundingBoxAscent, color(look.color));
  });
  for (const pic of visible('.home .thumb')) {
    const r = pic.getBoundingClientRect(), [, , w, h] = pic.getAttribute('viewBox').split(' ').map(Number), c = r.width / w;
    const inks = new Map(), rects = [...pic.querySelectorAll('rect')];
    const of = (q) => { const k = q.getAttribute('class') ?? ''; if (!inks.has(k)) inks.set(k, color(getComputedStyle(q).fill)); return inks.get(k); };
    const look = Array(w * h).fill(rects[0]);
    for (const q of rects.slice(1)) for (let i = 0; i < Number(q.getAttribute('width')); i++) look[Number(q.getAttribute('y')) * w + Number(q.getAttribute('x')) + i] = q;
    look.forEach((q, i) => squares.push({ x: r.left + ((i % w) + 0.5) * c, y: r.top + (Math.floor(i / w) + 0.5) * c, w: c, h: c, ink: of(q), black: q.matches('.b') }));
  }
  // The wordmark's own.
  const look = getComputedStyle(mark), word = color('--word');
  for (const b of letters) {
    const r = b.parentElement.getBoundingClientRect(), at = b.getBoundingClientRect(), size = parseFloat(look.fontSize);
    squares.push({ x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height, ink: word });
    g.font = `${look.fontWeight} ${size}px ${look.fontFamily}`;
    const m = g.measureText('H'), w = g.measureText(b.textContent).width;
    letter(b.textContent, look, r.left + r.width / 2 - w / 2, at.top + at.height / 2 + (m.fontBoundingBoxAscent - m.fontBoundingBoxDescent) / 2, color(b === letters[0] ? '--sel-ink' : '--ink'));
  }
  return { picture: el, type, squares, square, tile, glow };
}

async function ambergris({ mark, letters, calm }) {
  await settled();
  const W = document.documentElement.clientWidth, H = innerHeight;
  const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(5e6 / (W * H)));
  const { canvas, program, texture, draw, bits, close } = printer(W, H, dpr);
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '61', pointerEvents: 'none', opacity: '0' });
  try {
    const color = colors(), one = (c) => color(c).map((v) => v / 255);
    const sea = program(SEA), some = program(BITS, true);
    const { picture, type, squares, square, tile, glow } = plankton({ mark, letters, dpr, color });
    const all = texture(picture, undefined, true);
    const page = one('--bg'), light = page[0] > 0.5, AMBER = one('--sel'), GRAY = one('oklch(63% 0.012 80)');
    const first = letters[0].parentElement.getBoundingClientRect(), slot = { x: first.left + first.width / 2, y: first.top + first.height / 2, w: first.width * 0.86 };

    const SWIM = 3.4, DIVE = 6.2, LEFT = 7.05, RISE = 7.6, FLOAT = 9.1, TIDE = 12.5, HOME = 12.9, IN = 14.1, END = 15.1;
    const FLOATS = H * 0.54, DEEP = -1.55 * H;
    const levelAt = (t) => (t < RISE ? H * 1.04 - (H * 1.04 - DEEP) * smooth((t + 0.1) / 2.9) ** 1.2 : t < TIDE ? mix(DEEP, FLOATS, smooth((t - RISE) / (FLOAT - RISE))) : mix(FLOATS, slot.y, smooth((t - TIDE) / (IN - TIDE))));
    const wetAt = (y) => { let t = 0; while (t < 2 && levelAt(t) > y) t += 0.05; return t; }; // when the water's there

    // The whale's squares, and what each was: the page's own as far as they go,
    // and then more, out of the dark.
    const L = Math.min(W * (W > 700 ? 0.8 : 1.04), H * 1.05, 1150); // how long it is on screen
    const skin = whaleSkin(W > 700 ? 15 : 12);
    const shuffled = (list) => list.map((v) => [Math.random(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    const own = shuffled(squares), seat = shuffled(skin.map((_, i) => i));
    const stray = (more) => ({ x: rand(-0.1, 1.1) * W, y: rand(0, 1.1) * H, w: rand(1.5, 3), h: 0, spare: true, ...more });
    seat.forEach((i, k) => { skin[i].was = own[k] ?? stray(); });
    const rest = own.slice(skin.length).map((was) => ({ was }));
    const shown = shuffled(skin.filter((q) => !q.thin && !q.jaw && !q.eye && q.out[2] > 0.1 && q.size > 0.013));
    const words = type.map((was, i) => ({ was, on: shown[i] }));
    for (const b of [...skin, ...rest, ...words]) {
      const s = b.at?.[0] ?? b.on?.at[0] ?? rand(0, 1);
      Object.assign(b, {
        when: (b.was.spare ? 0.9 : wetAt(b.was.y)) + 0.25 + s * 0.6 + rand(0, 0.35), takes: rand(1.25, 1.6), phase: rand(0, 6.28), bend: rand(-1, 1) * 0.28, spin: rand(-2.4, 2.4),
        back: rand(0, 0.35) + 0.45 * (b.was.y / H), // and home again
        from: [b.was.x + rand(-0.25, 0.25) * W, H * rand(1.05, 1.5)], tone: rand(-0.045, 0.045),
      });
    }

    // Its way through the water: level, a little up, and down. The body follows
    // wherever the head has been.
    const STEP = 0.01, FROM = -1.5, path = [[FROM, 0, 0]];
    const lean = (d) => 0.13 * smooth((d - 0.15) / 0.3) - 1.42 * smooth((d - 0.42) / 0.62);
    for (let d = FROM; d < 4; d += STEP) { const [x, y] = path.at(-1), a = lean(d); path.push([x + Math.cos(a) * STEP, y + Math.sin(a) * STEP, lean(d + STEP)]); }
    const TURN = 0.4, OVER = 0.16, NEAR = 2.7; // turned toward us, seen from a little above, from this far
    const [ct, st, co, so] = [Math.cos(TURN), Math.sin(TURN), Math.cos(OVER), Math.sin(OVER)];
    const view = ([x, y, z]) => { const a = x * ct - z * st, b = x * st + z * ct; return [a, y * co - b * so, y * so + b * co]; };

    const headAt = (t) => 0.42 + 0.1 * (t - SWIM) + (t > DIVE - 0.6 ? 0.3 * (t - DIVE + 0.6) ** 2 : 0) - 0.42;
    // As the shader has them.
    const wave = (x, t, much) => much * (Math.sin(x * 0.011 + t * 1.5) + 0.55 * Math.sin(x * 0.024 - t * 2.1) + 0.3 * Math.sin(x * 0.051 + t * 2.9));

    const most = skin.length + rest.length + words.length + 160, data = new Float32Array(most * 48);
    let count = 0;
    // One: its middle, half of it one way and half the other, and its color.
    const put = (on, x, y, ux, uy, vx, vy, [r, g, b], a, shine = false) => {
      if (a <= 0.004 || count >= most) return;
      let o = count++ * 48;
      const corner = (s, v, tx, ty) => {
        data[o++] = ((x + s * ux + v * vx) / W) * 2 - 1; data[o++] = 1 - ((y + s * uy + v * vy) / H) * 2;
        data[o++] = tx; data[o++] = 1 - ty;
        data[o++] = r * a; data[o++] = g * a; data[o++] = b * a; data[o++] = shine ? 0 : a;
      };
      const [l, u, e, d] = on;
      corner(-1, -1, l, u); corner(1, -1, e, u); corner(1, 1, e, d);
      corner(-1, -1, l, u); corner(1, 1, e, d); corner(-1, 1, l, d);
    };
    const motes = Array.from({ length: 70 }, () => ({ x: rand(0, W), y: rand(0, H), z: rand(0.3, 1), phase: rand(0, 6.28) }));
    const blend = (a, b, v) => [mix(a[0], b[0], v), mix(a[1], b[1], v), mix(a[2], b[2], v)];
    const rgb = (c) => [c[0] / 255, c[1] / 255, c[2] / 255];
    const PALE = [0.88, 0.96, 0.97], WATER_AT = [0.02, 0.1, 0.18];
    let dropped = null; // where the whale left the tile

    const frame = (t) => {
      count = 0;
      const level = levelAt(t), under = (y) => smooth((y - level) / (H * 0.1)), sunk = under(H * 0.5), homing = smooth((t - HOME) / (END - HOME - 0.35));
      const swell = 5.5 * (t < RISE ? 1 : smooth((t - RISE) / 1.2)) * (1 - 0.8 * smooth((t - TIDE) / 1.4));
      // Two days and nights, and then the morning; or, on a dark page, the night.
      const day = 0.5 + smoothest((t - FLOAT + 0.75) / (TIDE - FLOAT + 1)) * (light ? 2 : 2.5);
      canvas.style.opacity = String(Math.min(clamp(t / 0.3), clamp((END - t) / 0.4)));
      draw(sea, { level, clock: t, day, swell, page, air: t < RISE ? 1 : 0, home: homing });

      const lift = level - DEEP; // how far we've come up, and left it
      const rise = t > RISE ? lift : 0;
      const head = headAt(t), beat = t * 2.5;
      const scaleX = W * 0.5, scaleY = H * 0.47;
      // We go along with it, most of the way.
      const mid = path[Math.min(path.length - 1, Math.round((head - 0.45 - FROM) / STEP))], alongX = 0.86 * (mid[0] + 0.45), alongY = 0.3 * mid[1];
      // A point of the whale, [back, up, toward us], on screen; and its spine there.
      const spine = (s) => {
        const at = clamp((head - s - FROM) / STEP / (path.length - 2)) * (path.length - 2), i = Math.floor(at), f = at - i, a = path[i], b = path[i + 1];
        const reach = 0.006 + 0.058 * s * s, x = mix(a[0], b[0], f), y = mix(a[1], b[1], f), turn = mix(a[2], b[2], f);
        const wag = reach * Math.sin(beat - 3.6 * s), tilt = reach * 3.6 * Math.cos(beat - 3.6 * s) - 0.116 * s * Math.sin(beat - 3.6 * s);
        const c = Math.cos(turn + tilt), n = Math.sin(turn + tilt);
        return [x - Math.sin(turn) * wag, y + Math.cos(turn) * wag, c, n];
      };
      const table = Array.from({ length: 111 }, (_, i) => spine(i / 100));
      const place = (s, y, z) => {
        const at = Math.max(0, Math.min(109, s * 100)), i = Math.floor(at), f = at - i, a = table[i], b = table[i + 1];
        const c = mix(a[2], b[2], f), n = mix(a[3], b[3], f);
        return [mix(a[0], b[0], f) - n * y + 0.45 - alongX, mix(a[1], b[1], f) + c * y - alongY, z];
      };
      const project = (v) => { const [x, y, z] = view(v), k = NEAR / (NEAR - z); return [scaleX + x * k * L, scaleY - y * k * L + rise, z]; };
      const facing = (s, v) => { const a = table[Math.max(0, Math.min(110, Math.round(s * 100)))]; return view([-v[0] * a[2] - v[1] * a[3], -v[0] * a[3] + v[1] * a[2], v[2]]); };

      const gone = smooth((t - DIVE - 1.1) / 1.7); // into the dark
      const near = t < HOME; // the whale, or on the way home
      const belly = project(place(0.55, -0.02, 0.02));
      const inside = smooth((t - 2.9) / 0.9) * (1 - smooth((t - LEFT + 0.1) / 0.45));

      for (const m of motes) {
        const y = (((m.y + t * 7 * m.z + rise * m.z) % H) + H) % H;
        if (y > level + 14) put(glow, (((m.x - alongX * L * 0.7 * m.z) % W) + W) % W + Math.sin(t * 0.5 + m.phase) * 9, y, 2.6 * m.z, 0, 0, 2.6 * m.z, PALE, 0.34 * m.z * sunk * (1 - homing));
      }

      // One on its way from the page to its place on the whale, or home.
      const swim = (b, to) => {
        const { was } = b;
        const wet = under(was.y), loose = wet * smooth((t - wetAt(was.y)) / 1.1), dx = Math.sin(t * 0.9 + b.phase) * 13 * loose, dy = (Math.cos(t * 0.7 + b.phase * 2) * 10 + 12 * loose * (t - 0.45)) * loose;
        const x = was.x + dx, y = was.y + dy;
        const v = smooth((t - b.when) / b.takes), round = Math.sin(v * Math.PI) * b.bend;
        const tx = to[0], ty = to[1], spin = Math.sin(clamp((t - 0.5) / (b.when + b.takes - 0.5)) * Math.PI) * b.spin * (1 - v);
        return { x: mix(x, tx, v) - (ty - y) * round, y: mix(y, ty, v) + (tx - x) * round, v, spin: spin * loose, wet };
      };
      const homeward = (b) => {
        const v = 1 - (1 - clamp((t - HOME - b.back) / 1.15)) ** 3, { was } = b, side = Math.sin(v * Math.PI) * b.bend * 90;
        return { x: mix(b.from[0], was.x, v) + side, y: mix(b.from[1], was.y, v), v, spin: b.spin * (1 - v) ** 2 };
      };
      const lay = (on, { x, y, spin }, w, h, c, a) => { const cs = Math.cos(spin), sn = Math.sin(spin); put(on, x, y, (cs * w) / 2, (sn * w) / 2, (-sn * h) / 2, (cs * h) / 2, c, a); };

      // The tile: into the whale with the rest, left behind, and up to lie on the water.
      const lump = () => {
        const freed = smooth((t - LEFT) / 0.5);
        if (t >= LEFT && !dropped) dropped = [belly[0], Math.min(belly[1], H * 0.7)];
        const w = Math.min(60, W * 0.1), aged = smooth((t - FLOAT + 0.1) / (TIDE - FLOAT - 0.1));
        if (t < LEFT) {
          const v = smooth((t - wetAt(slot.y) - 0.35) / 1.6), x = mix(slot.x, belly[0], v) + Math.sin(v * Math.PI) * W * 0.05, y = mix(slot.y, belly[1], v) - Math.sin(v * Math.PI) * H * 0.04;
          lay(tile, { x, y, spin: v * 3.2 }, slot.w * mix(1, 0.7, v) / 0.95, slot.w * mix(1, 0.7, v) / 0.95, blend(AMBER, GRAY, smooth(v / 0.75)), 1 - smooth((v - 0.86) / 0.14));
        } else {
          const free = t - LEFT, float = smooth((t - RISE) / (FLOAT - RISE)), ride = smooth((t - TIDE) / (IN - TIDE)), still = smooth((t - IN + 0.5) / 0.5);
          const x = mix(mix(dropped[0], W * 0.5, float), slot.x, ride);
          const water = level + wave(x, t, swell) + w * 0.12, tip = (wave(x + 6, t, swell) - wave(x - 6, t, swell)) / 12;
          const y = mix(t < FLOAT ? Math.max(water, mix(dropped[1] + 12 * free, FLOATS + water - level, float)) : water, slot.y, still);
          const c = blend(GRAY, AMBER, aged), size = mix(w, slot.w, ride) / 0.95;
          if (aged > 0) put(glow, x, y, size * 1.9, 0, 0, size * 1.9, AMBER, 0.34 * aged * (1 - homing), true);
          lay(tile, { x, y, spin: ((1 - float) * (0.9 + free * 0.7) + Math.atan(tip) * 1.6 + 0.16 * Math.sin(t * 1.9) * float) * (1 - still) }, size, size, c, freed);
        }
      };

      if (near && t < DIVE + 3) {
        for (const q of [...rest, ...skin]) {
          const { was } = q;
          if (!q.at) { // more than it takes: they keep it company
            const s = swim(q, [scaleX + Math.sin(q.phase * 3 + t * 0.35) * L * 0.62, scaleY + Math.cos(q.phase * 5 + t * 0.3) * L * 0.3 + rise]), a = mix(1, 0.4 * (1 - gone), s.v);
            const w = mix(was.w, L * 0.007, s.v);
            lay(square, s, w, w, blend(rgb(was.ink), [0.35, 0.6, 0.68], s.wet), a);
            continue;
          }
          const at = project(place(...q.at)), s = swim(q, at);
          const f = facing(q.at[0], q.out), front = q.thin ? 1 : smooth((f[2] + 0.02) / 0.16);
          // Lit from above, with the light through the waves moving on its back.
          const up = q.thin ? Math.abs(f[1]) * 0.75 + 0.15 : f[1];
          const wash = Math.max(0, Math.sin(q.at[0] * 31 + t * 1.3 + Math.sin(q.at[2] * 60 + t * 0.9)) * Math.sin(q.at[0] * 17 - t * 0.8 + q.at[2] * 40)) ** 2;
          let shade = 0.13 + 0.52 * clamp(up * 0.75 + 0.25) ** 1.2 + 0.13 * clamp(f[0]) + 0.1 * clamp(f[2]) + 0.36 * wash * clamp(up + 0.15) + q.tone;
          if (was.black) shade *= 0.38;
          if (q.jaw) shade = shade * 0.8 + 0.12;
          let c = blend([0.015, 0.075, 0.14], [0.7, 0.93, 0.95], clamp(shade));
          if (inside > 0) { const far = Math.hypot(at[0] - belly[0], at[1] - belly[1]) / L; c = blend(c, GRAY, 0.7 * inside * Math.exp(-((far / 0.05) ** 4))); } // the tile, seen through it
          if (q.eye) c = [0.005, 0.02, 0.04];
          c = blend(c, WATER_AT, gone * 0.9);
          const start = was.spare ? [0.4, 0.66, 0.74] : blend(rgb(was.ink), was.black ? [0.12, 0.3, 0.4] : [0.55, 0.8, 0.86], s.wet);
          const a = mix(was.spare ? 0.4 * s.wet : 1, front * (1 - gone), s.v);
          if (a < 0.01) continue;
          // Lying as the skin does, once it's there.
          const pu = project(place(q.at[0] + q.u[0], q.at[1] + q.u[1], q.at[2] + q.u[2])), pv = project(place(q.at[0] + q.v[0], q.at[1] + q.v[1], q.at[2] + q.v[2]));
          const w = was.w / 2, h = (was.h || was.w) / 2, cs = Math.cos(s.spin), sn = Math.sin(s.spin), e = s.v ** 1.5;
          put(square, s.x, s.y, mix(cs * w, pu[0] - at[0], e), mix(sn * w, pu[1] - at[1], e), mix(-sn * h, pv[0] - at[0], e), mix(cs * h, pv[1] - at[1], e), blend(start, c, s.v), a);
          if (q.eye && s.v > 0.9) put(glow, s.x - L * 0.001, s.y - L * 0.002, L * 0.007, 0, 0, L * 0.007, PALE, 0.95 * (1 - gone));
        }
        if (t < LEFT) lump();
        for (const b of words) {
          const { was, on } = b;
          if (!on) { // as with the squares
            const s = swim(b, [scaleX + Math.sin(b.phase * 4 + t * 0.3) * L * 0.6, scaleY + Math.cos(b.phase * 7 + t * 0.35) * L * 0.27 + rise]), k = mix(1, (L * 0.02) / was.size, s.v);
            lay(was.on, s, was.w * k, was.h * k, blend(rgb(was.ink), PALE, s.wet), mix(1, 0.45 * (1 - gone), s.v));
            continue;
          }
          const at = project(place(...on.at)), s = swim(b, at), front = smooth((facing(on.at[0], on.out)[2] - 0.05) / 0.3);
          const k = mix(1, (on.size * L * 0.86) / was.size, s.v), along = project(place(on.at[0] - 0.02, on.at[1], on.at[2])), tip = Math.atan2(along[1] - at[1], along[0] - at[0]);
          lay(was.on, { ...s, spin: mix(s.spin, tip, s.v) }, was.w * k, was.h * k, blend(blend(rgb(was.ink), PALE, s.wet), WATER_AT, gone * 0.8), mix(1, 0.92 * front * (1 - gone), s.v));
        }
      }
      if (t >= LEFT && near) lump();
      if (!near) {
        for (const b of [...rest, ...skin, null, ...words]) {
          if (!b) { lump(); continue; }
          const { was } = b;
          if (was.spare) continue;
          const s = homeward(b);
          if (s.v <= 0) continue;
          const size = b.at || !was.on ? mix(0.5, 1, s.v) : mix(0.7, 1, s.v);
          lay(was.on ?? square, s, was.w * size, was.h * size, blend(was.on ? PALE : [0.5, 0.75, 0.8], rgb(was.ink), smooth(homing / 0.4)), smooth(s.v * 3));
        }
      }

      bits(some, all, data, count);
    };
    if (calm) {
      // One picture, of the whale, that comes and goes.
      frame(4.9);
      canvas.style.opacity = '0';
      document.body.append(canvas);
      const fade = (from, to) => done([canvas.animate([{ opacity: from }, { opacity: to }], { duration: 800, fill: 'forwards' })]);
      await fade(0, 1);
      await wait(4000);
      await fade(1, 0);
      return;
    }
    frame(0);
    document.body.append(canvas);
    let moved = false;
    await run(END * 1000, (t) => {
      frame(t / 1000);
      if (!moved && t > 1000) { selector(letters)(0); moved = true; } // under there, where it'll be
    });
  } finally {
    canvas.remove();
    close();
  }
}

// For as long as someone's still looking about: until nothing has moved for a
// while, but no less than the one and no more than the other. Or until Escape.
function lingering(least, idle, most, until) {
  const start = performance.now(), heard = new AbortController();
  let last = start, left = false;
  addEventListener('keydown', (e) => { left ||= e.key === 'Escape'; }, { signal: heard.signal });
  for (const name of ['pointermove', 'pointerdown', 'touchmove']) addEventListener(name, () => { last = performance.now(); }, { passive: true, signal: heard.signal });
  return new Promise((resolve) => {
    const look = setInterval(() => {
      const now = performance.now();
      if (!left && !until?.() && now - start < most && (now - start < least || now - last < idle)) return;
      clearInterval(look);
      heard.abort();
      resolve();
    }, 100);
  });
}

// WATERFALL: water comes down over the page, in flat bands, and parts round the
// pointer or a finger. There's a cave behind it.
const FALL = `${NOISE}
uniform float time, pour, dry, open, wide, behind, dim;
uniform vec2 hand, chest;
uniform sampler2D cave;
void main() {
  vec2 p = vec2(uv.x, 1.0 - uv.y) * size;
  float lane = n(vec2(p.x / 38.0, 3.0)) * 0.7 + n(vec2(p.x / 11.0, 9.0)) * 0.3;
  // Where it's parted: round over the hand, and closing again below it.
  vec2 d = p - hand;
  float r = wide * open;
  float gap = d.y < 0.0 ? sqrt(max(0.0, r * r - d.y * d.y)) : r * (1.0 + 0.12 * d.y / wide) * (1.0 - smoothstep(wide * 1.5, wide * 4.2, d.y));
  gap = d.y < -r ? -20.0 : gap + (n(vec2(d.y / 16.0 - time * 9.0, sign(d.x) * 7.0 + 30.0)) - 0.5) * 11.0 * smoothstep(0.0, 24.0, gap);
  float parted = smoothstep(0.0, 24.0, gap), past = abs(d.x) - gap + 1.0 - parted;
  // The water it pushed aside runs along the edge.
  float x = p.x + sign(d.x) * 26.0 * parted * exp(-max(past, 0.0) / 34.0);
  float a = n(vec2(x / 30.0, p.y / 260.0 - time * 2.3)), b = n(vec2(x / 9.0 + 50.0, p.y / 150.0 - time * 3.5)), c = n(vec2(x / 4.5 + 90.0, p.y / 210.0 - time * 4.6));
  float v = a * 0.5 + b * 0.33 + c * 0.17;
  vec3 deep = vec3(0.10, 0.38, 0.62), mid = vec3(0.20, 0.54, 0.77), pale = vec3(0.50, 0.79, 0.91), foam = vec3(0.94, 0.985, 1.0);
  float soft = 0.012;
  vec3 col = mix(deep, mid, smoothstep(0.40 - soft, 0.40 + soft, v));
  col = mix(col, pale, smoothstep(0.55 - soft, 0.55 + soft, v));
  col = mix(col, foam, smoothstep(0.665 - soft, 0.665 + soft, v));
  // Foam along the parting, and in a bank at the foot.
  float edge = 5.0 + 9.0 * n(vec2(p.y / 20.0 - time * 7.0, sign(d.x) * 5.0));
  col = mix(col, foam, 1.0 - smoothstep(edge * parted - 1.0, edge * parted + 1.0, past));
  float foot = size.y - 34.0 - 46.0 * n(vec2(p.x / 60.0, time * 0.9)) - 22.0 * n(vec2(p.x / 21.0 + 8.0, time * 1.8));
  col = mix(col, vec3(0.78, 0.92, 0.97), smoothstep(foot - 17.0, foot - 15.5, p.y));
  col = mix(col, foam, smoothstep(foot - 1.0, foot + 1.0, p.y));
  // Now and then, a glint through it.
  vec2 g = abs(p - chest);
  float star = max(0.0, 1.0 - (pow(g.x / 26.0, 0.55) + pow(g.y / 26.0, 0.55)));
  col = mix(col, vec3(1.0, 0.86, 0.42), smoothstep(0.0, 0.05, star * pow(max(0.0, sin(time * 1.7)), 14.0)) * behind);
  col *= dim;
  // Down over the page, and off it again.
  float front = pour * (size.y + 420.0) - 40.0 - 330.0 * lane, tail = dry * (size.y + 420.0) - 40.0 - 330.0 * lane;
  float wet = smoothstep(front + 1.0, front - 1.0, p.y) * smoothstep(tail - 1.0, tail + 1.0, p.y);
  col = mix(col, foam * dim, smoothstep(front - 26.0, front - 24.0, p.y) + 1.0 - smoothstep(tail + 24.0, tail + 26.0, p.y));
  float shut = smoothstep(-0.8, 0.8, past);
  vec4 back = vec4(texture2D(cave, uv).rgb, 1.0) * behind;
  back.rgb *= 1.0 - 0.45 * (1.0 - smoothstep(0.0, 26.0, -past)); // in the water's shadow, at its edge
  gl_FragColor = mix(back, vec4(col, 1.0), shut) * wet;
}`;
// The chest, of the board's squares, its hinge at 0, 0. The lid is on its own.
function chestArt(c, s, part, look) {
  const sq = (x, y, fill) => { c.fillStyle = fill; c.fillRect(x * s, y * s, s, s); c.strokeStyle = '#120a18'; c.lineWidth = Math.max(1, s * 0.05); c.strokeRect(x * s, y * s, s, s); };
  const rows = part === 'lid' ? [-2, -1] : [0, 1, 2];
  for (const y of rows) for (let x = -3; x < 4; x++) {
    if (y === -2 && Math.abs(x) === 3) continue;
    const gold = Math.abs(x) === 2 || (part === 'lid' ? y === -1 && x === 0 : false);
    sq(x - 0.5, y, gold ? look.gold : (y === -2 || y === 0 ? look.light : look.wood));
  }
  if (part === 'lid') return;
  sq(-0.5, 0, look.gold);
  c.fillStyle = '#120a18';
  c.beginPath(); c.arc(0, s * 0.4, s * 0.14, 0, 7); c.fill(); c.fillRect(-s * 0.06, s * 0.42, s * 0.12, s * 0.33);
}
function caveArt(W, H, dpr, at, s, look, chest = true) {
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(W * dpr), height: Math.round(H * dpr) }), c = canvas.getContext('2d');
  c.scale(dpr, dpr);
  c.fillStyle = '#0d1a26'; c.fillRect(0, 0, W, H);
  // Rock in three depths, in steps, as the squares are.
  const q = s * 1.5, seeded = (i, k) => { const v = Math.sin(i * 12.9 + k * 78.2) * 43758.5; return v - Math.floor(v); };
  [['#14283a', 0.2], ['#1b3448', 0.13], ['#24435a', 0.07]].forEach(([fill, deep], k) => {
    c.fillStyle = fill;
    for (let x = 0, i = 0; x < W; x += q, i++) {
      const side = Math.abs(x + q / 2 - at.x) / W;
      const down = H * deep * (0.6 + 1.7 * side) + q * Math.floor(seeded(i, k) * 3);
      c.fillRect(x, 0, q + 0.5, Math.round(down / q) * q);
    }
  });
  const floor = at.y + s * 3;
  c.fillStyle = '#1b3448'; c.fillRect(0, floor, W, H);
  c.fillStyle = '#24435a'; c.fillRect(at.x - s * 7, floor, s * 14, H);
  c.fillStyle = '#2f546d'; c.fillRect(at.x - s * 7, floor, s * 14, s * 0.35); c.fillRect(at.x - s * 5.5, floor + s * 1.6, s * 11, s * 0.3);
  // A shaft of light on it.
  const light = c.createLinearGradient(0, 0, 0, floor);
  light.addColorStop(0, 'rgb(255 236 170 / 0)'); light.addColorStop(0.45, 'rgb(255 236 170 / 0.1)'); light.addColorStop(1, 'rgb(255 236 170 / 0.24)');
  c.fillStyle = light;
  c.beginPath(); c.moveTo(at.x - s * 1.5, 0); c.lineTo(at.x + s * 1.5, 0); c.lineTo(at.x + s * 5, floor); c.lineTo(at.x - s * 5, floor); c.fill();
  if (chest) { c.translate(at.x, at.y); chestArt(c, s, 'box', look); chestArt(c, s, 'lid', look); }
  return canvas;
}
async function waterfall({ mark, letters, calm }) {
  await settled();
  const W = document.documentElement.clientWidth, H = innerHeight, small = W < 640;
  const dpr = Math.min(2, devicePixelRatio || 1, Math.sqrt(3.2e6 / (W * H)));
  const { canvas, program, texture, draw, close } = printer(W, H, dpr);
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '61', pointerEvents: 'none' });
  const color = colors(), hex = (name) => `rgb(${color(name).join(' ')})`;
  const look = { gold: '#f5c64a', light: '#8a3fb8', wood: '#6b2a94' };
  const s = small ? 15 : 21; // a square of the chest
  const at = { x: W * (Math.random() < 0.5 ? rand(0.24, 0.36) : rand(0.64, 0.76)), y: H * rand(0.56, 0.64) };
  const hand = { x: -900, y: -900, open: 0, to: 0 }, wide = small ? 62 : 92;
  const heard = new AbortController(), extra = [];
  let state = { pour: 0, dry: 0, behind: 0, wide }, cave = null, found = false, running = true;
  const over = (e) => Math.abs(e.x - at.x) < s * 4.2 && e.y > at.y - s * 3 && e.y < at.y + s * 4;
  const follow = (e) => {
    if (found) return;
    const p = e.touches?.[0] ?? e;
    if (hand.open < 0.05) { hand.x = p.clientX; hand.y = p.clientY; }
    Object.assign(hand, { tx: p.clientX, ty: p.clientY, to: 1 });
  };
  for (const name of ['pointermove', 'pointerdown', 'touchmove']) addEventListener(name, follow, { passive: true, signal: heard.signal });
  // In sight and under the pointer, the chest can be pressed, and says so.
  const pressable = () => !found && state.behind && hand.open > 0.6 && over({ x: hand.tx, y: hand.ty });
  addEventListener('pointerdown', () => { found ||= pressable(); }, { signal: heard.signal });
  const ease = (ms, f) => run(ms, (t) => f(t / ms));
  document.body.append(canvas);
  Object.assign(canvas.dataset, at); // where the chest is, for the tests
  try {
    const fall = program(FALL);
    cave = texture(caveArt(W, H, dpr, at, s, look));
    const start = performance.now();
    let before = start;
    const frame = (now) => {
      if (!running) return;
      const dt = Math.min(0.05, (now - before) / 1000), k = 1 - Math.exp(-dt * 13);
      before = now;
      hand.open += (hand.to - hand.open) * (1 - Math.exp(-dt * 7));
      if (hand.tx !== undefined) { hand.x += (hand.tx - hand.x) * k; hand.y += (hand.ty - hand.y) * k; }
      document.body.style.cursor = pressable() ? 'pointer' : '';
      draw(fall, { time: calm ? 0.924 : (now - start) / 1000, pour: state.pour, dry: state.dry, open: hand.open, wide: state.wide, behind: state.behind, dim: color('--bg')[0] > 127 ? 1 : 0.82, hand: [hand.x, hand.y], chest: [at.x, at.y + s * 0.5], cave });
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    if (calm) { state.pour = 1; await canvas.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500 }).finished; } else await ease(1900, (v) => { state.pour = v * (0.6 + 0.4 * v); });
    state.behind = 1;
    await lingering(9000, 5000, 25000, () => found);
    if (found) {
      // The water opens round it, and it's drawn again over that, to move.
      Object.assign(hand, { tx: at.x, ty: at.y - s, to: 1 });
      await ease(600, (v) => { state.wide = mix(wide, Math.max(wide, s * 12), smooth(v)); });
      const box = (part) => {
        const c = Object.assign(document.createElement('canvas'), { width: s * 9 * 2, height: s * 7 * 2 }), g = c.getContext('2d');
        g.scale(2, 2); g.translate(s * 4.5, s * 3); chestArt(g, s, part, look);
        Object.assign(c.style, { position: 'fixed', left: `${at.x - s * 4.5}px`, top: `${at.y - s * 3}px`, width: `${s * 9}px`, height: `${s * 7}px`, zIndex: '63', pointerEvents: 'none', transformOrigin: `50% ${(3 / 7) * 100}%` });
        extra.push(c); document.body.append(c);
        return c;
      };
      const put = (style) => { const el = document.createElement('div'); Object.assign(el.style, { position: 'fixed', pointerEvents: 'none', ...style }); extra.push(el); document.body.append(el); return el; };
      const lid = box('lid'), body = box('box');
      lid.style.zIndex = '62';
      cave = texture(caveArt(W, H, dpr, at, s, look, false));
      if (!calm) await body.animate([0, -2, 2, -2, 2, 0].map((x) => ({ translate: `${x}px` })), { duration: 380 }).finished;
      const glow = put({ left: `${at.x - s * 10}px`, top: `${at.y - s * 11}px`, width: `${s * 20}px`, height: `${s * 14}px`, zIndex: '61', background: 'radial-gradient(closest-side at 50% 78%, rgb(255 224 130 / 0.95), rgb(255 206 90 / 0.4) 40%, rgb(255 206 90 / 0))' });
      glow.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, fill: 'both' });
      const inside = put({ left: `${at.x - s * 3.4}px`, top: `${at.y - s * 1.25}px`, width: `${s * 6.8}px`, height: `${s * 1.3}px`, zIndex: '62', transformOrigin: '50% 100%', background: 'linear-gradient(#2a0f3c, #b8741c 55%, #ffe08a)', border: '1px solid #120a18' });
      inside.animate([{ transform: 'scaleY(0)' }, { transform: 'none' }], { duration: calm ? 0 : 420, easing: spring(), fill: 'both' });
      lid.animate([{ transform: 'none' }, { transform: `translateY(${-s * 1.25}px) scaleY(0.5)` }], { duration: calm ? 0 : 420, easing: spring(), fill: 'forwards' });
      // Letters come out of it, in the players' colors, and then what it's for.
      if (!calm) for (let i = 0; i < 46; i++) {
        const size = rand(0.8, 1.15) * s, el = put({ left: `${at.x - size / 2}px`, top: `${at.y - size}px`, width: `${size}px`, height: `${size}px`, zIndex: '62', display: 'grid', placeItems: 'center', background: `var(--p${i % 8}-tint)`, color: 'var(--ink)', border: '1px solid var(--grid-line)', font: `500 ${size * 0.62}px/1 var(--font-grid)`, opacity: '0' });
        el.textContent = anyLetter();
        const vx = rand(-1, 1) * Math.min(W * 0.42, 420), up = rand(0.35, 0.95) * at.y, turns = rand(-540, 540), frames = [];
        for (let k = 0; k <= 16; k++) { const u = k / 16; frames.push({ opacity: k ? 1 : 0, transform: `translate(${vx * u}px, ${-up * 4 * u * (1 - u) + (H - at.y + 60) * u ** 3}px) rotate(${turns * u}deg)` }); }
        el.animate(frames, { duration: rand(1700, 2500), delay: 120 + i * 26, fill: 'forwards' });
      }
      const first = letters[0].parentElement.getBoundingClientRect(), t = s * 1.7;
      const tile = put({ left: `${at.x - t / 2}px`, top: `${at.y - t}px`, width: `${t}px`, height: `${t}px`, zIndex: '64', borderRadius: `${t * 0.17}px`, background: hex('--sel'), boxShadow: '0 0 34px 10px rgb(255 220 120 / 0.75)', opacity: '0' });
      const held = `translateY(${-s * 5.4}px) scale(1.5)`;
      await tile.animate([{ opacity: 0, transform: 'scale(0.4)' }, { opacity: 1, transform: `translateY(${-s * 2}px)`, offset: 0.2 }, { opacity: 1, transform: held }], { duration: calm ? 300 : 1300, delay: calm ? 0 : 700, easing: 'cubic-bezier(0.2, 0.8, 0.3, 1)', fill: 'both' }).finished;
      await wait(1300);
      // It's the wordmark's.
      const home = `translate(${first.left + first.width / 2 - at.x}px, ${first.top + first.height / 2 - (at.y - t / 2)}px) scale(${(first.width * 0.86) / t})`;
      letters.forEach((b) => { b.textContent = ''; b.parentElement.classList.remove('sel'); });
      const flight = tile.animate([{ transform: held }, { transform: home, boxShadow: '0 0 0 0 rgb(255 220 120 / 0)' }], { duration: calm ? 0 : 1500, easing: 'cubic-bezier(0.5, 0, 0.2, 1)', fill: 'forwards' });
      for (const el of [lid, body, glow, inside]) el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, fill: 'forwards' });
      hand.to = 0;
      await wait(500);
      state.behind = 0;
      await Promise.all([flight.finished, calm ? canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished : ease(1500, (v) => { state.dry = v; })]);
      selector(letters)(0);
    } else {
      hand.to = 0;
      await wait(550);
      state.behind = 0;
      if (calm) await canvas.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 500, fill: 'forwards' }).finished; else await ease(1600, (v) => { state.dry = v; });
    }
  } finally {
    running = false;
    heard.abort();
    document.body.style.cursor = '';
    canvas.remove();
    extra.forEach((el) => el.remove());
    close();
  }
}

// CATAMARAN: from the Tamil kattumaram, "tied wood": a raft of logs. Before dawn
// the tide comes in over the page. The wordmark is lashed into a raft of three
// logs, CAT, AMA and RAN, and its wake draws a kolam, of the kind called sikku: a
// line round every dot, back to where it began. In Tamil Nadu it's mostly women
// who draw them, at the door before dawn, by custom in rice flour; one drawn on
// the sea is made up here. When it's done the sun comes up, it has its border of
// kaavi, a red earth, and the tide takes it away.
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

async function catamaran({ mark, letters, calm }) {
  await settled();
  const W = document.documentElement.clientWidth, H = innerHeight;
  const dpr = Math.min(1.5, devicePixelRatio || 1, Math.sqrt(5e6 / (W * H))); // the water's soft; the raft isn't in it
  const { canvas, program, texture, draw, bits, sheet, noise, close } = printer(W, H, dpr);
  Object.assign(canvas.style, { position: 'fixed', left: '0', top: '0', width: `${W}px`, height: `${H}px`, zIndex: '61', pointerEvents: 'none' });
  const raft = document.createElement('div');
  Object.assign(raft.style, { position: 'fixed', left: '0', top: '0', width: '0', height: '0', zIndex: '62', pointerEvents: 'none' });
  try {
    selector(letters)(0);
    const bay = program(BAY), flour = program(FLOUR, true), blank = program('void main() { gl_FragColor = vec4(0.0); }'), lines = sheet();
    const FULL = 2.9, LASH = 2.35, CAST = 3.45, ON = 4.4, SHUT = 10.1, NEAR = 12.1, EBB = 12.2, HOME = 13.2, END = 15.2;
    const tide = (v) => clamp(v) - 0.07 * Math.sin(clamp(v) * 6.2832 * 3) * (1 - clamp(v) ** 4); // up a little, back less, and up again

    // ---------- the kolam ----------
    const kolam = KOLAMS[W >= H * 0.95 ? 'wide' : W > H * 0.62 ? 'square' : 'tall'], { m, n } = kolam;
    const d = Math.min((W * 0.94) / (m - 1 + 0.76), (H * 0.95) / (n - 1 + 0.76)); // from dot to dot
    const X = (W - (m - 1) * d) / 2, Y = (H - (n - 1) * d) / 2;
    const loop = kolamPoints(kolamLine(kolam), d, 5).map(([x, y]) => [x + X, y + Y]);
    const spots = mark.getBoundingClientRect(), slots = letters.map((b) => b.parentElement.getBoundingClientRect()), w = slots[1].left - slots[0].left;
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
    const look = getComputedStyle(mark), tint = getComputedStyle(letters[1].parentElement).backgroundColor, sel = getComputedStyle(letters[0].parentElement, '::before');
    const tiles = letters.map((b, i) => {
      const el = document.createElement('div'), r = slots[i], own = getComputedStyle(b.parentElement);
      el.textContent = b.textContent;
      Object.assign(el.style, { position: 'absolute', left: `${-r.width / 2}px`, top: `${-r.height / 2}px`, width: `${r.width}px`, height: `${r.height}px`, display: 'grid', placeItems: 'center', boxSizing: 'border-box', paddingTop: own.paddingTop, font: look.font, color: own.color, background: i ? tint : 'none', isolation: 'isolate' });
      return el;
    });
    // The first is the yellow tile, with the number on it till it's tied.
    const yellow = document.createElement('div'), number = document.createElement('div'), one = letters[0].parentElement.querySelector('i'), its = getComputedStyle(one);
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
      const fade = (from, to) => done([canvas, raft].map((el) => el.animate([{ opacity: from }, { opacity: to }], { duration: 800, fill: 'both' })));
      document.body.append(canvas, raft);
      await fade(0, 1);
      await wait(4000);
      await fade(1, 0);
      return;
    }
    frame(0);
    document.body.append(canvas, raft);
    await run(END * 1000, (t) => frame(t / 1000));
  } finally {
    mark.style.opacity = '';
    raft.remove();
    canvas.remove();
    close();
  }
}

const EGGS = {
  CROSSWIND: crosswind, SCRAMBLED: scrambled, BACKWARDS: backwards, NEWSPAPER: newspaper,
  THEMELESS: themeless, TEAMMATES: teammates, SPOTLIGHT: spotlight, CLOCKWISE: clockwise, AVALANCHE: avalanche,
  COUNTDOWN: countdown, CONGALINE: congaline, TICTACTOE: tictactoe, WHIRLPOOL: whirlpool,
  SHATTERED: shattered, BLUEPRINT: blueprint, HEARTBEAT: heartbeat, FIREFLIES: fireflies,
  WINGDINGS: wingdings, GRIDLINES: gridlines, CHRISTMAS: christmas, WOODBLOCK: woodblock,
  AMBERGRIS: ambergris, CROSSWORD: crossword, WATERFALL: waterfall, CATAMARAN: catamaran,
};

// The ones that cover the page, take it apart or are led around it by a finger.
// Nothing on it can be pressed until they're over.
const COVERED = new Set(['SPOTLIGHT', 'FIREFLIES', 'CHRISTMAS', 'SHATTERED', 'AVALANCHE', 'WHIRLPOOL', 'BACKWARDS', 'CONGALINE', 'WOODBLOCK', 'AMBERGRIS', 'WATERFALL', 'CATAMARAN']);
function cover() {
  const el = document.createElement('div');
  // Over the page, but under a call's bar (style.css), which goes on working.
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '39', touchAction: 'none' });
  el.addEventListener('mousedown', (e) => e.preventDefault()); // the keys stay where they are
  document.body.append(el);
  return el;
}

export async function play(word, ctx) {
  const over = COVERED.has(word) ? cover() : null;
  try {
    await EGGS[word]?.(ctx);
  } finally {
    over?.remove();
  }
}
