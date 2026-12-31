// How the wordmark's words look (client/eggs/), next to an earlier version of
// themselves:
//
//   npm run eggs                       what's here against the last commit
//   npm run eggs <commit>              or against another
//   npm run eggs HEAD WATERFALL        only these words
//
// Each is played in both by the same hand, on a clock that only moves when it's
// told to and with the same luck, so what's changed is only what the code did.
// Both are pictured as they go, on a phone, a wide window and with reduced
// motion. It says which words look different, and leaves the pictures of the
// first moment each did; or that a word left something behind on the page, at its end or
// when the page is left halfway. A new word is pictured from beginning to end.
// It's for whoever changes them, and not run by npm test or CI.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { WORDS } from '../client/eggs.mjs';
import { dayBefore, today } from '../core/daily.mjs';
import { BLOCK, FILLED } from '../core/grid.mjs';
import { COLORS } from '../core/players.mjs';
import { entry, fakeRepo, publish } from './repo.mjs';
import { SERVED, start, tempDir } from './wrangler.mjs';

const [ref = 'HEAD', ...only] = process.argv.slice(2);
const LANES = 6;          // words at once
const STEP_MS = 50;       // of the page's clock, a frame
const EACH = 8;           // frames from one picture to the next
const MOST = 45_000 / STEP_MS; // no word goes on longer than this
const SCREENS = {
  wide: { viewport: { width: 1000, height: 700 } },
  phone: { viewport: { width: 390, height: 700 }, isMobile: true, hasTouch: true },
  calm: { viewport: { width: 1000, height: 700 }, reducedMotion: 'reduce' },
};

// What the hand does, and when, in ms from the last letter: moves to a place on
// the screen, of the way across and down, or to what there is to find, or presses
// that, or a key. Everything else is left to play itself out.
const HAND = {
  TICTACTOE: [[3500, 'x'], [5000, 'ArrowLeft'], [5200, 'x'], [7000, 'ArrowUp'], [7200, 'x'], [9000, 'Escape']],
  CROSSWORD: [[3500, 'p'], [3600, 'a'], [3700, 'l'], [3900, 'a'], [4000, 'v'], [4100, 'e'], [4300, 'r'], [4400, 'e'], [4500, 'x'], [5500, 'Backspace'], [5600, 'd']],
  WATERFALL: [[3000, [0.3, 0.3]], [5000, 'found'], [6500, 'press']],
  SPOTLIGHT: [[2500, [0.7, 0.4]], [3500, 'found']],
};
const OTHERS = [[1500, [0.7, 0.4]], [2500, [0.3, 0.6]]];

// The page's clock, in place of the browser's: timers, frames and animations go
// on only as step() has them. And its luck, the same each time.
function clockwork() {
  let now = 0, seed = 1, id = 0, reading = 0;
  const timers = new Map(), frames = new Map(), began = new Map();
  const real = { setTimeout: window.setTimeout.bind(window), raf: window.requestAnimationFrame.bind(window), animate: Element.prototype.animate };
  performance.now = () => now;
  const { now: date } = Date, base = date();
  Date.now = () => base + now;
  window.setTimeout = (fn, ms = 0, ...a) => { timers.set(++id, { at: now + Math.max(1, Number(ms) || 0), fn: () => fn(...a) }); return id; };
  window.setInterval = (fn, ms = 0, ...a) => { timers.set(++id, { at: now + Math.max(1, ms), every: Math.max(1, ms), fn: () => fn(...a) }); return id; };
  window.clearTimeout = window.clearInterval = (n) => { timers.delete(n); };
  window.requestAnimationFrame = (fn) => { frames.set(++id, fn); return id; };
  window.cancelAnimationFrame = (n) => { frames.delete(n); };
  Math.random = () => { seed = (seed * 48271) % 2147483647; return (seed - 1) / 2147483646; };
  // An animation is held, and put where the clock says it is.
  const hold = (a) => {
    if (began.has(a) || a.playState === 'finished' || a.playState === 'idle') return;
    began.set(a, now);
    a.pause();
    a.currentTime = 0; // a style's own has been going since it was set
  };
  const holdAll = () => { for (const a of document.getAnimations()) hold(a); };
  Element.prototype.animate = function animate(...args) { const a = real.animate.apply(this, args); hold(a); return a; };
  const swap = document.startViewTransition?.bind(document);
  if (swap) document.startViewTransition = (fn) => { reading++; const t = swap(fn); t.ready.catch(() => {}).finally(() => { reading--; }); return t; };
  // The clue's own light comes and goes meanwhile, before there's a step to hold it.
  const still = new CSSStyleSheet();
  still.replaceSync('.mark-clue, .mark-clue * { transition: none !important; }');
  document.adoptedStyleSheets = [still];
  const breath = () => new Promise((r) => { const c = new MessageChannel(); c.port1.onmessage = r; c.port2.postMessage(0); });
  // What's still coming from the network, or the browser itself, takes no time.
  const settled = async () => {
    for (let i = 0; i < 3; i++) await breath();
    while (reading || [...document.querySelectorAll('link[rel="stylesheet"]')].some((l) => !l.sheet && !l.disabled)) await new Promise((r) => real.setTimeout(r, 5));
    await breath();
  };
  window.clockwork = {
    reseed: () => { seed = 1; },
    holdAll, // what a key has just set going
    async step(ms) {
      now += ms;
      for (;;) {
        const due = [...timers].filter(([, t]) => t.at <= now).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
        if (!due) break;
        const [n, t] = due;
        if (t.every) t.at += t.every; else timers.delete(n);
        t.fn();
        await breath();
      }
      holdAll();
      for (const [a, at] of began) {
        if (a.playState !== 'paused') { began.delete(a); continue; }
        const end = Number(a.effect?.getComputedTiming().endTime ?? 0), t = now - at;
        if (t >= end) { began.delete(a); a.finish(); } else a.currentTime = t;
      }
      await settled();
      holdAll();
      const due = [...frames.values()];
      frames.clear();
      for (const fn of due) fn(now);
      await new Promise((r) => real.raf(() => r()));
      await settled();
      holdAll();
    },
  };
}

const picture = (page) => page.screenshot({ animations: 'allow', caret: 'hide' });

// One word, in one version, on one screen: a picture every so often, and the
// page's HTML before and after.
async function* play(browser, base, screen, word) {
  const context = await browser.newContext(SCREENS[screen]);
  try {
    const page = await context.newPage(), errors = [];
    page.on('pageerror', (e) => errors.push(e.message));
    await page.addInitScript(clockwork);
    // CROSSWORD is found, so that going in leaves the wordmark as it is.
    await page.addInitScript((r) => { localStorage.setItem('xw.rooms', JSON.stringify(r)); localStorage.setItem('xw.wordmark', '{"found":["CROSSWORD"]}'); }, [solved]);
    await page.route('**/api/room/*/summary', (r) => r.abort()); // it's as it's written here
    await page.goto(base);
    await page.waitForSelector('.lead-link', { state: 'attached' });
    const step = (n) => page.evaluate(async ([n, ms]) => { for (let i = 0; i < n; i++) await window.clockwork.step(ms); }, [n, STEP_MS]);
    await step(40);
    const html = () => page.evaluate(() => {
      const copy = document.documentElement.cloneNode(true);
      copy.querySelector('head').remove();
      for (const e of copy.querySelectorAll('.hero, .mark-more')) e.classList.remove('lit');
      for (const e of copy.querySelectorAll('[style=""], [class=""]')) for (const a of ['style', 'class']) if (e.getAttribute(a) === '') e.removeAttribute(a);
      for (const a of ['style', 'class']) if (copy.getAttribute(a) === '') copy.removeAttribute(a);
      const mark = copy.querySelector('.wordmark');
      mark.classList.remove('wave');
      mark.removeAttribute('style'); // COUNTERED is a word too, on the way to COUNTDOWN
      copy.querySelector('.mark-more')?.remove();
      return copy.outerHTML;
    });
    const key = (k) => page.evaluate((k) => {
      const to = document.querySelector('.wordmark-keys');
      if (document.activeElement !== to) to.focus({ preventScroll: true });
      to.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
      window.clockwork.holdAll();
    }, k);
    await page.evaluate(() => window.clockwork.reseed());
    await key('ArrowLeft'); // in, at the first square
    await page.waitForLoadState('networkidle');
    await step(2);
    const before = await html();
    // PALAVERED's own last letters may be the word's, and then it needs no more.
    let last = word.length - 1;
    while (word[last] === 'PALAVERED'[last]) last--;
    for (let i = 0; i <= last; i++) {
      if (i === last) { await page.waitForLoadState('networkidle'); await page.evaluate(() => window.clockwork.reseed()); }
      await key(word[i]);
    }
    await page.waitForLoadState('networkidle');
    await new Promise((r) => { setTimeout(r, 300); }); // its code, and what that imports
    const todo = [...(HAND[word] ?? OTHERS)];
    let quiet = 0;
    for (let n = 0; n < MOST; n++) {
      while (todo.length && todo[0][0] <= n * STEP_MS) {
        const [, what] = todo.shift();
        if (typeof what === 'string' && what !== 'found' && what !== 'press') await key(what);
        else await page.evaluate(([what]) => {
          const c = /** @type {HTMLElement} */ (document.querySelector('body > [data-x]'))?.dataset;
          const [x, y] = Array.isArray(what) ? [what[0] * innerWidth, what[1] * innerHeight] : [Number(c?.x), Number(c?.y)];
          if (Number.isNaN(x)) return;
          (document.elementFromPoint(x, y) ?? document.body).dispatchEvent(new PointerEvent(what === 'press' ? 'pointerdown' : 'pointermove', { clientX: x, clientY: y, bubbles: true }));
        }, [what]);
      }
      await step(1);
      if (n % EACH === 0) yield { at: n * STEP_MS, shot: await picture(page) };
      // Over: PALAVERED is back, and has been for a while.
      const back = await page.evaluate(() => !document.querySelector('.hero').classList.contains('busy') && document.querySelector('.wordmark').textContent === '1PALAVERED');
      quiet = back ? quiet + 1 : 0;
      if (quiet > 30) break;
    }
    yield { before, after: await html(), errors, over: quiet > 30 };
  } finally { await context.close(); }
}

// The page left in the middle of a word, as in a voice call, when the next is put
// up in the same document (client/visit.mjs): what of it stays, or comes after.
async function leave(browser, base, word) {
  const context = await browser.newContext(SCREENS.wide);
  try {
    const page = await context.newPage();
    await page.goto(base);
    await page.waitForSelector('.lead-link');
    return await page.evaluate(async (word) => {
      await Promise.all(document.getAnimations().map((a) => a.finished));
      const { play } = await import('/static/eggs.mjs');
      const mark = document.querySelector('.wordmark'), squares = [...mark.querySelectorAll('span')], letters = squares.map((s) => s.querySelector('b'));
      const wait = (ms) => new Promise((r) => { setTimeout(r, ms); });
      // All but what's in the squares, which is typed over again.
      const html = () => {
        const copy = document.documentElement.cloneNode(true);
        copy.querySelector('head').remove();
        for (const b of copy.querySelectorAll('.wordmark b')) b.textContent = '';
        for (const s of copy.querySelectorAll('.wordmark span')) s.classList.remove('sel');
        for (const e of [copy, ...copy.querySelectorAll('*')]) for (const a of ['style', 'class']) if (!e.getAttribute(a)) e.removeAttribute(a);
        return `${copy.outerHTML}${document.styleSheets[0].disabled ? ' and its styles are off' : ''}`;
      };
      const before = html(), left = new AbortController(), began = performance.now();
      play(word, { mark, squares, letters, page: document.querySelector('.home'), word: 'PALAVERED', calm: false }, left.signal).catch(() => {});
      while (html() === before && !document.getAnimations().length && performance.now() - began < 5000) await wait(20);
      await wait(400); // it's under way
      left.abort();
      if (html() !== before) return 'stays when the page is left';
      await wait(700);
      return html() === before ? '' : 'comes back once the page is left';
    }, word);
  } finally { await context.close(); }
}

// How many of two pictures' pixels differ to the eye.
const differ = (page, a, b) => (a.equals(b) ? 0 : page.evaluate(async (urls) => {
  const [p, q] = await Promise.all(urls.map(async (u) => {
    const i = await createImageBitmap(await (await fetch(u)).blob());
    const g = new OffscreenCanvas(i.width, i.height).getContext('2d');
    g.drawImage(i, 0, 0);
    return g.getImageData(0, 0, i.width, i.height).data;
  }));
  if (p.length !== q.length) return Infinity;
  let n = 0;
  for (let i = 0; i < p.length; i += 4) if (Math.abs(p[i] - q[i]) + Math.abs(p[i + 1] - q[i + 1]) + Math.abs(p[i + 2] - q[i + 2]) > 24) n++;
  return n;
}, [a, b].map((x) => `data:image/png;base64,${x.toString('base64')}`)));

const old = tempDir('xw-old-');
execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['archive', ref, ...SERVED], { maxBuffer: 1 << 28 }) });
const out = path.join(tmpdir(), 'eggs');
mkdirSync(out, { recursive: true });

const words = only.length ? only : WORDS;
const days = [today()];
while (days.length < 4) days.push(dayBefore(days.at(-1)));
// The acrostic is solved, by two people: that's another kind of picture, and a
// key to who they are.
const acrostic = entry(days[0], `Acrostic for ${days[0]}`, 'acrostic');
const solved = {
  id: 'solved', title: acrostic.title, author: acrostic.author, w: acrostic.width, h: acrostic.height, kind: 'acrostic', daily: acrostic.date, seenAt: Date.now(), played: true, with: ['Ana'],
  grid: acrostic.blocks.replaceAll('.', FILLED).replaceAll('#', BLOCK), own: [...acrostic.blocks].map((c, i) => (c === '#' ? '-' : (i >> 1) % 2)).join(''),
  solved: { at: Date.now(), seconds: 666, score: 85, revealedSquares: 0, players: ['Me', 'Ana'].map((name, i) => ({ name, color: COLORS[i], squares: 9, you: !i })) },
};
const repo = await fakeRepo();
publish(repo, days, { acrostics: [days[0]] });
const sites = await Promise.all([start(tempDir('xw-eggs-'), { DAILY_SOURCE: repo.base }, old), start(tempDir('xw-eggs-'), { DAILY_SOURCE: repo.base })]);
const known = readFileSync(path.join(old, 'client/eggs.mjs'), 'utf8');

// One word on one screen, in both: what's wrong with it now. One that's new has
// nothing to be compared with, so it's pictured all the way.
async function compare(browser, eye, word, screen) {
  const isNew = !known.includes(word);
  const [a, b] = sites.map((s) => play(browser, s.base, screen, word));
  const said = [];
  let most = 0, shots = 0;
  const save = (what, data) => writeFileSync(path.join(out, `${word}-${screen}-${what}`), data);
  try {
    for (;;) {
      const [x, y] = await Promise.all([isNew ? null : a.next(), b.next()].map(async (r) => (await r)?.value));
      if (y.shot) {
        shots++;
        if (isNew) { save(`${String(y.at).padStart(5, '0')}.png`, y.shot); continue; }
        if (!x.shot) { said.push('goes on for longer'); break; }
        const n = await differ(eye, x.shot, y.shot);
        if (n > 40 && !most) {
          said.push(`looks different from ${x.at} ms`);
          save('before.png', x.shot);
          save('after.png', y.shot);
        }
        most = Math.max(most, n);
        continue;
      }
      if (x?.shot) said.push('is over sooner');
      if (!y.over) said.push('never ended');
      if (y.after !== y.before) { said.push('left something on the page'); save('left.html', `${y.before}\n\n${y.after}`); }
      if (y.errors.length) said.push(y.errors.join('; '));
      break;
    }
  } catch (e) { said.push(e.message.split('\n')[0]); }
  await Promise.all([a.return(), b.return()]);
  if (most) said.push(`${most} pixels at most`);
  if (screen === 'wide') {
    const left = await leave(browser, sites[1].base, word).catch((e) => e.message.split('\n')[0]);
    if (left) said.push(left);
  }
  return { said, shots };
}

let wrong = 0;
try {
  const todo = words.toReversed().flatMap((word) => Object.keys(SCREENS).map((screen) => [word, screen])); // the newest first, as they take longest
  await Promise.all(Array.from({ length: LANES }, async () => {
    const browser = await chromium.launch(), eye = await browser.newPage(); // one each, as WebGL has one process a browser
    for (let job = todo.shift(); job; job = todo.shift()) {
      const [word, screen] = job, began = Date.now();
      let { said, shots } = await compare(browser, eye, word, screen);
      // A frame's fade can be caught a frame late; what's really different is so twice.
      if (said.length) ({ said, shots } = await compare(browser, eye, word, screen));
      if (said.length) wrong++;
      console.log(`${said.length ? '✖' : '✔'} ${`${word} ${screen}`.padEnd(16)} ${shots} pictures, ${((Date.now() - began) / 1000).toFixed(0)} s${said.length ? `: ${said.join(', ')}` : ''}`);
    }
    await browser.close();
  }));
} finally {
  await Promise.all(sites.map((s) => s.stop()));
  await repo.close();
}
if (wrong) console.log(`\n${wrong} differ; the pictures are in ${out}`);
process.exitCode = wrong ? 1 : 0;
