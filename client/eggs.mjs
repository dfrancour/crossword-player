// The wordmark's other words (client/home.js plays them). Each one does its
// thing to the page and resolves when it's over; home.js then types
// CROSSWORD back. With reduced motion each still does something, but nothing
// moves.

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const rand = (a, b) => a + Math.random() * (b - a);
const done = (anims) => Promise.all(anims.map((a) => a.finished.catch(() => {})));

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
  for (const el of visible('.tagline, .btn.open, .lead, .shelf h2, .rows .row, .shelf-more, .foot a')) {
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
// right; the wordmark's land on CROSSWORD.
const ABC = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
const anyLetter = () => ABC[Math.floor(Math.random() * 26)];
async function scrambled({ letters, calm }) {
  const WORD = 'CROSSWORD';
  if (calm) {
    await wait(500);
    letters.forEach((b, i) => { b.textContent = WORD[i]; });
    return;
  }
  // Text on its own in its element only, and put back only if nothing else
  // has changed it meanwhile (a button that says Opening…, a row redrawn).
  const texts = visible('.tagline, #open-label, .lead-day, .lead .row-title, .shelf h2, .row-title, .shelf-more span')
    .filter((el) => el.childNodes.length === 1 && el.firstChild.nodeType === Node.TEXT_NODE)
    .map((el) => ({ node: el.firstChild, text: el.firstChild.data, shown: el.firstChild.data }));
  const start = performance.now();
  const span = 1100;
  await new Promise((resolve) => {
    const tick = () => {
      const t = performance.now() - start;
      letters.forEach((b, i) => { b.textContent = t > 250 + i * 95 ? WORD[i] : anyLetter(); });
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

// NEWSPAPER: the page as a Sunday paper, printed over the screen; a few
// seconds later the page as it was is printed back over it.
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
async function newspaper({ calm }) {
  await stylesheet();
  const html = document.documentElement;
  const print = async (on) => {
    const change = () => {
      if (on) html.dataset.egg = 'newspaper';
      else delete html.dataset.egg;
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
    const outline = box({ height: `${h}px`, border: `2px solid color-mix(in srgb, ${color} 80%, var(--word))`, borderRadius: '3px' });
    const flag = box({
      width: `${Math.round(w * 0.42)}px`, height: `${Math.round(w * 0.42)}px`, borderRadius: '50%',
      display: 'grid', placeItems: 'center', background: color, color: `var(--p${p}-ink, var(--player-ink))`,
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

// AVALANCHE: the page comes loose. Everything on screen slides to the
// bottom in a heap, sits there a moment, and climbs back.
async function avalanche({ calm }) {
  const blocks = visible('.hero > *, .lead, .shelf h2, .rows > li, .shelf-more, .foot')
    .filter((el) => !el.hidden && el.offsetHeight)
    .map((el) => ({ el, r: el.getBoundingClientRect() }))
    .sort((a, b) => b.r.bottom - a.r.bottom); // the lowest lands first, at the bottom of the heap
  if (calm) {
    await done(blocks.map(({ el }) => el.animate([{ opacity: 1 }, { opacity: 0.1, offset: 0.3 }, { opacity: 0.1, offset: 0.7 }, { opacity: 1 }], { duration: 1800 })));
    return;
  }
  // The puzzle rows fall out of their list, each a card of its own; the
  // empty list stays behind.
  const lists = [...document.querySelectorAll('.rows')];
  const rows = blocks.map((b) => b.el).filter((el) => el.matches('.rows > li'));
  lists.forEach((l) => { l.style.overflow = 'visible'; });
  rows.forEach((li) => Object.assign(li.style, { background: 'var(--surface)', borderRadius: '10px', boxShadow: 'var(--shadow)' }));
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
    lists.forEach((l) => { l.style.overflow = ''; });
    rows.forEach((li) => Object.assign(li.style, { background: '', borderRadius: '', boxShadow: '' }));
  }
}

// The tile moved to square i, as home.js would.
const selector = (letters) => (i) => letters.forEach((b, j) => b.parentElement.classList.toggle('sel', j === i));

// COUNTDOWN: the squares count down from 9, one a beat, as if typed; at 1
// the wordmark rumbles and lifts off the top of the screen in a cloud of
// smoke, and drops back in, empty, for CROSSWORD to be typed into.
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

// TICTACTOE: the wordmark folds into three by three, TIC over TAC over TOE,
// and two players in their colors play a quick game on it, the tile
// following each move; three in a row light up in the winner's color.
// Then it clears and unfolds.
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
  const select = selector(letters);
  const squares = letters.map((b) => b.parentElement);
  const s = squares[0].offsetWidth, pitch = squares[1].offsetLeft - squares[0].offsetLeft;
  const look = getComputedStyle(mark);
  const edge = parseFloat(look.borderTopWidth), round = parseFloat(look.borderTopLeftRadius);
  // Square k to row k / 3, column k % 3, the middle three columns, the
  // wordmark's own row at the top.
  const folded = (k) => `translate(${(3 + (k % 3) - k) * pitch}px, ${Math.floor(k / 3) * pitch}px)`;
  const corners = { 0: 'borderTopLeftRadius', 2: 'borderTopRightRadius', 6: 'borderBottomLeftRadius', 8: 'borderBottomRightRadius' };
  const frame = document.createElement('div');
  Object.assign(frame.style, {
    position: 'absolute', zIndex: '0', pointerEvents: 'none', boxSizing: 'border-box', opacity: '0',
    left: `${squares[3].offsetLeft - edge}px`, top: `${-edge}px`,
    width: `${3 * s + 2 * (pitch - s) + 2 * edge}px`, height: `${3 * s + 2 * (pitch - s) + 2 * edge}px`,
    background: look.backgroundColor, border: `${edge}px solid ${look.borderTopColor}`, borderRadius: `${round}px`,
  });
  const bare = { backgroundColor: 'transparent', borderColor: 'transparent' };
  const dressed = { backgroundColor: look.backgroundColor, borderColor: look.borderTopColor };
  const ease = { duration: calm ? 0 : 700, easing: spring(), fill: 'forwards' };
  const anims = [];
  const run = (el, frames, opts) => { const a = el.animate(frames, opts); anims.push(a); return a; };

  async function fold(on) {
    const fade = calm ? run(mark, [{ opacity: 1 }, { opacity: 0 }], { duration: 250, fill: 'forwards' }).finished : null;
    await fade;
    const moves = squares.map((sq, k) => {
      const row = Math.floor(k / 3), order = on ? [1, 0, 2][row] : [1, 2, 0][row];
      const [from, to] = on ? ['none', folded(k)] : [folded(k), 'none'];
      return run(sq, [{ transform: from }, { transform: to }], { ...ease, delay: calm ? 0 : order * 110 });
    });
    for (const [k, prop] of Object.entries(corners)) squares[k].style[prop] = on ? `${Math.max(0, round - edge)}px` : '';
    run(mark, [on ? dressed : bare, on ? bare : dressed], { duration: calm ? 0 : 250, fill: 'forwards' });
    run(frame, [{ opacity: on ? 0 : 1 }, { opacity: on ? 1 : 0 }], { duration: calm ? 0 : 300, delay: on && !calm ? 350 : 0, fill: 'forwards' });
    await done(moves);
    if (calm) await run(mark, [{ opacity: 0 }, { opacity: 1 }], { duration: 250, fill: 'forwards' }).finished;
  }

  const players = [0, 1, 2, 3, 4, 5, 6, 7].sort(() => Math.random() - 0.5).slice(0, 2).map((p) => `var(--p${p})`);
  mark.style.zIndex = '20';
  mark.style.overflow = 'visible';
  mark.append(frame);
  try {
    await fold(true);
    await wait(1100);
    if (!calm) await done(letters.map((b) => b.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200 })));
    letters.forEach((b) => { b.textContent = ''; });
    select(4);
    await wait(300);
    const board = Array(9).fill('');
    let won;
    for (let m = 0; !won && board.includes(''); m++) {
      const [me, them] = m % 2 ? ['O', 'X'] : ['X', 'O'];
      const k = turn(board, me, them);
      board[k] = me;
      select(k);
      letters[k].textContent = me;
      letters[k].style.color = players[m % 2];
      if (!calm) letters[k].animate([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 360, easing: spring() });
      won = line(board);
      await wait(won ? 350 : 480);
    }
    select(-1);
    if (won) {
      const color = letters[won[0]].style.color;
      won.forEach((k, j) => {
        squares[k].style.transition = 'background-color 250ms';
        squares[k].style.backgroundColor = `color-mix(in oklch, ${color} 30%, var(--word))`;
        if (!calm) letters[k].animate([{ translate: '0 0' }, { translate: '0 -14%', scale: 1.12, offset: 0.3 }, { translate: '0 0' }], { duration: 560, delay: j * 70, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' });
      });
    } else {
      letters.forEach((b) => { b.style.transition = 'opacity 300ms'; b.style.opacity = '0.35'; });
    }
    await wait(1300);
    letters.forEach((b) => { b.textContent = ''; b.style.color = b.style.opacity = b.style.transition = ''; });
    squares.forEach((sq) => { sq.style.backgroundColor = ''; });
    await wait(250);
    await fold(false);
  } finally {
    anims.forEach((a) => a.cancel());
    frame.remove();
    letters.forEach((b) => { b.style.color = b.style.opacity = b.style.transition = ''; });
    squares.forEach((sq) => { sq.style.backgroundColor = sq.style.transition = ''; for (const prop of Object.values(corners)) sq.style[prop] = ''; });
    mark.style.zIndex = mark.style.overflow = '';
  }
}

const EGGS = {
  CROSSWIND: crosswind, SCRAMBLED: scrambled, BACKWARDS: backwards, NEWSPAPER: newspaper,
  THEMELESS: themeless, TEAMMATES: teammates, SPOTLIGHT: spotlight, CLOCKWISE: clockwise, AVALANCHE: avalanche,
  COUNTDOWN: countdown, CONGALINE: congaline, TICTACTOE: tictactoe,
};

export async function play(word, ctx) {
  await EGGS[word]?.(ctx);
}
