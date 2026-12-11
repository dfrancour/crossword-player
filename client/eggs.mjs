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

const EGGS = {
  CROSSWIND: crosswind, SCRAMBLED: scrambled, BACKWARDS: backwards, NEWSPAPER: newspaper,
  THEMELESS: themeless, TEAMMATES: teammates, SPOTLIGHT: spotlight, CLOCKWISE: clockwise, AVALANCHE: avalanche,
};

export async function play(word, ctx) {
  await EGGS[word]?.(ctx);
}
