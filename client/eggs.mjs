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
  for (const el of visible('.lead, .shelf h2, .rows .row, .shelf-more, .upload, .foot a')) {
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
  const texts = visible('#open-label, .shelf h2, .row-title, .shelf-more span')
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

// The page on the wordmark's squares, for the eggs that draw them (GRIDLINES,
// BLUEPRINT): a square and its line, the first one's corner on the page, and how
// far each part goes: a section's line onto one of the grid's, its picture's
// top onto another, and no section onto the one before. Boxed, each section
// ends on a line too (`more` past its own end), a square before the next.
function onSquares(mark, boxed = false) {
  const top = scrollY;
  const place = (el) => { const r = el.getBoundingClientRect(); return { left: r.left, top: r.top + top, bottom: r.bottom + top }; };
  const [a, b] = mark.querySelectorAll('span');
  const cell = place(b).left - place(a).left;
  const { left: X, top: Y } = place(mark);
  const snap = (y, how = Math.round) => Y + how((y - Y) / cell - 0.02) * cell;
  const steps = [{ el: mark, x: -1, y: -1, from: Y }]; // its frame's middle, on the lines
  const boxes = [];
  let end = 0;
  for (const shelf of document.querySelectorAll('.home > .shelf:not([hidden])')) {
    const at = place(shelf);
    const to = Math.max(snap(at.top), end && (boxed ? end + cell : snap(end + cell * 0.6, Math.ceil)));
    const by = to - at.top;
    steps.push({ el: shelf, x: 0, y: by, from: to });
    end = at.bottom + by;
    const parts = [...shelf.querySelectorAll('.lead, .row')].filter((el) => el.querySelector('.thumb-box'));
    for (const el of parts) {
      const y = place(el.querySelector('.thumb-box')).top + by;
      const more = snap(y, el.matches('.lead') ? Math.ceil : Math.round) - y;
      steps.push({ el, x: 0, y: more, from: y });
      end = Math.max(end, place(el).bottom + by + more);
    }
    if (boxed) {
      end = snap(end, parts.length ? Math.ceil : Math.round);
      boxes.push({ el: shelf, more: end - (at.bottom + by) });
    }
  }
  const foot = document.querySelector('.foot');
  const down = Math.max(0, end + 24 - place(foot).top);
  steps.push({ el: foot, x: 0, y: down, from: end });
  return { cell, X, Y, steps, boxes, down };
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
// paper ruled in the wordmark's squares, with the page's parts on its lines.
async function blueprint({ mark, calm }) {
  await settled();
  await restyled('blueprint', calm, () => {
    const { cell, X, Y, steps, boxes } = onSquares(mark, true);
    const set = [
      ...Object.entries({ '--square': cell, '--paper-x': X, '--paper-y': Y }).map(([name, v]) => [document.documentElement, name, `${v}px`]),
      ...steps.map(({ el, x, y }) => [el, 'translate', `${x}px ${y}px`]),
      ...boxes.map(({ el, more }) => [el, '--more', `${more}px`]),
    ];
    for (const [el, name, v] of set) el.style.setProperty(name, v);
    return () => { for (const [el, name] of set) el.style.removeProperty(name); };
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
    position: 'absolute', zIndex: '0', boxSizing: 'border-box', opacity: '0',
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

  // The player's moves. One made while it isn't their turn waits for it.
  const keys = mark.querySelector('.wordmark-keys');
  const heard = new AbortController(), { signal } = heard;
  let at = 4, open = false, left = false, asked = null, answer = () => {};
  const select = (k) => { at = k; tile(k); };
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
    if (who === 'O') letters[k].style.color = `var(--p${other})`;
    if (calm) return;
    letters[k].animate([{ scale: 0.3, opacity: 0 }, { scale: 1, opacity: 1 }], { duration: 360, easing: spring() });
    if (who === 'O') squares[k].animate([{ backgroundColor: tints.O }, { backgroundColor: look.getPropertyValue('--word') }], { duration: 900, easing: 'ease-in' });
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

  mark.style.zIndex = '20';
  mark.style.overflow = 'visible';
  mark.append(frame);
  // The keys' field lies over the first row, and past it on both sides.
  keys.style.pointerEvents = 'none';
  squares.forEach((sq) => { sq.style.cursor = 'pointer'; sq.style.touchAction = 'manipulation'; });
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
    anims.forEach((a) => a.cancel());
    frame.remove();
    clear();
    keys.style.pointerEvents = '';
    squares.forEach((sq) => { sq.style.cursor = sq.style.touchAction = ''; for (const prop of Object.values(corners)) sq.style[prop] = ''; });
    mark.style.zIndex = mark.style.overflow = '';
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
// across the page, whose parts step onto them, square for square; the players'
// colors wash through the squares, out from the first; and the lines draw back
// into the wordmark.
async function gridlines({ mark, letters, calm }) {
  await settled();
  const wide = letters.length;
  const { cell, X, Y, steps, down } = onSquares(mark);
  const W = document.documentElement.clientWidth, H = innerHeight, top = scrollY;
  // As far down as the page then goes.
  const D = Math.max(H, document.querySelector('.home').getBoundingClientRect().bottom + top + down);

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
  const clamp = (v) => Math.max(0, Math.min(1, v));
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
  const run = (ms, frame) => new Promise((resolve) => {
    const start = performance.now();
    const step = (now) => {
      const t = Math.min(ms, Math.max(0, now - start));
      frame(t);
      if (t < ms) requestAnimationFrame(step); else resolve();
    };
    requestAnimationFrame(step);
  });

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
  const back = spring();
  const moved = steps.map(({ el, x, y, from }) => el.animate([{ translate: '0 0' }, { translate: `${x}px ${y}px` }], { duration: 700, delay: reached(from) + 100, easing: back, fill: 'forwards' }));
  const WASH = DRAWN - 500; // the color sets out before the last lines are in
  try {
    await run(WASH + TRAVEL + LIT - 350, (t) => draw(t, t - WASH));
    const home = steps.map(({ el, x, y }, i) => {
      const a = el.animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], { duration: 700, delay: 350, easing: back, fill: 'both' });
      moved[i].cancel();
      return (moved[i] = a);
    });
    await Promise.all([
      run(1000, (t) => { const v = t / 1000; draw(DRAWN * (1 - v * v * (3 - 2 * v)), Infinity); }),
      done(home),
    ]);
  } finally {
    moved.forEach((m) => m.cancel());
    canvas.remove();
  }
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
  const clamp = (v) => Math.max(0, Math.min(1, v));
  const smooth = (v) => { const x = clamp(v); return x * x * (3 - 2 * x); };
  const springy = (v) => (v <= 0 ? 0 : 1 - Math.exp(-6 * v) * Math.cos(9 * v)); // settled by 1
  const mix = (a, b, v) => a + (b - a) * v;

  // Colors as numbers, to run one into another.
  const swatch = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true });
  const css = getComputedStyle(document.documentElement);
  const color = (c) => {
    swatch.clearRect(0, 0, 1, 1);
    swatch.fillStyle = c.startsWith('--') ? css.getPropertyValue(c).trim() : c;
    swatch.fillRect(0, 0, 1, 1);
    return [...swatch.getImageData(0, 0, 1, 1).data].slice(0, 3);
  };
  const paint = (a, b = a, v = 0) => `rgb(${a.map((n, i) => Math.round(mix(n, b[i], v))).join(' ')})`;
  const WORD = color('--word'), INK = color('--ink'), LINE = color('--grid-line'), FRAME = color('--frame'), TILE = color('--sel'), ON_TILE = color('--sel-ink'), NUM = color('--num');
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

const EGGS = {
  CROSSWIND: crosswind, SCRAMBLED: scrambled, BACKWARDS: backwards, NEWSPAPER: newspaper,
  THEMELESS: themeless, TEAMMATES: teammates, SPOTLIGHT: spotlight, CLOCKWISE: clockwise, AVALANCHE: avalanche,
  COUNTDOWN: countdown, CONGALINE: congaline, TICTACTOE: tictactoe, WHIRLPOOL: whirlpool,
  SHATTERED: shattered, BLUEPRINT: blueprint, HEARTBEAT: heartbeat, FIREFLIES: fireflies,
  WINGDINGS: wingdings, GRIDLINES: gridlines, CHRISTMAS: christmas,
};

// The ones that cover the page, take it apart or are led around it by a finger.
// Nothing on it can be pressed until they're over.
const COVERED = new Set(['SPOTLIGHT', 'FIREFLIES', 'CHRISTMAS', 'SHATTERED', 'AVALANCHE', 'WHIRLPOOL', 'BACKWARDS', 'CONGALINE']);
function cover() {
  const el = document.createElement('div');
  // Over the page, but under a call's bar (style.css), which goes on working.
  Object.assign(el.style, { position: 'fixed', inset: '0', zIndex: '39' });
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
