// How hard the player works a phone, next to an earlier version of itself:
//
//   npm run speed            what's here against the last commit
//   npm run speed <commit>   or against another
//   npm run speed <commit> acrostic   at an acrostic rather than a crossword
//
// Both are played at once, by the same script, on a phone whose processor is
// slowed four times. busy is how long the page's main thread worked over the
// moment, slow how many frames took longer than two should, and longest the
// longest anyone waited for one: each the middle of three rounds, before and
// after. A few percent either way is noise. It isn't one of the tests, as a busy
// computer would fail it.
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { sample } from './acrostics.mjs';
import { dealt, open, phase, square } from './boards.mjs';
import { SERVED, createRoom, start, tempDir } from './wrangler.mjs';

const ref = process.argv[2] ?? 'HEAD';
const ROUNDS = 3, SIZE = 15, SLOWED = 4, TAP_MS = 80;
const SLOW_FRAME_MS = 34;

const old = tempDir('xw-old-');
execFileSync('tar', ['-x', '-C', old], { input: execFileSync('git', ['archive', ref, ...SERVED], { maxBuffer: 1 << 28 }) });

// The words to fill: some for each player, then the last by the one measured.
// The rest is given. Two rows and one of an open grid, or as many letters of an
// acrostic, three answers and one, and every letter is an A.
const puzzle = process.argv[3] === 'acrostic' ? sample() : open(SIZE);
const words = puzzle.words.filter((w) => w.dir === (puzzle.kind === 'acrostic' ? 'down' : 'across')).map((w) => w.cells);
const each = puzzle.kind === 'acrostic' ? 3 : 2;
const [mine, pals, last, given] = [[0, each], [each, 2 * each], [2 * each, 2 * each + 1], [2 * each + 1]].map((of) => words.slice(...of).flat());
puzzle.solution = puzzle.solution.map((row) => row.map((v) => v && 'A'));
puzzle.preRevealed = given;
// Its quotation too, which fills in as the solve is replayed, with a comma on the
// board after each word.
if (puzzle.kind === 'acrostic') puzzle.explanation = `“${puzzle.words.filter((w) => w.dir === 'across').map((w) => 'a'.repeat(w.cells.length)).join(', ')}”`;

// Presses from inside the page, at an even pace.
const tapKeys = (page, n) => page.evaluate(async ([n, ms]) => {
  for (let i = 0; i < n; i++) {
    document.querySelector('#kbd [data-key="A"]').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true }));
    await new Promise((r) => setTimeout(r, ms));
  }
}, [n, TAP_MS]);

// To a square, along its word: in an acrostic its clue's answer, which a press on
// the board may not go to.
async function goTo(page, at) {
  await square(page, ...at).click();
  if (puzzle.kind === 'acrostic' && !/^Clue/.test(await page.locator('#entry').getAttribute('aria-label'))) await page.keyboard.press('Space');
}

async function round(browser, base) {
  const { roomId } = await (await createRoom(base, puzzle)).json();
  const player = async (name, options) => {
    const page = await (await browser.newContext(options)).newPage();
    await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
    return page;
  };
  const me = await player('Me', { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true });
  const pal = await player('Pal', { viewport: { width: 1280, height: 800 } });
  await me.addInitScript(() => {
    window.frames_ = [];
    const tick = (t) => { window.frames_.push(t); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  });
  const cdp = await me.context().newCDPSession(me);
  await cdp.send('Performance.enable');
  await cdp.send('Emulation.setCPUThrottlingRate', { rate: SLOWED });
  const busy = async () => (await cdp.send('Performance.getMetrics')).metrics.find((m) => m.name === 'TaskDuration').value * 1000;

  const moments = {};
  // settle: how long what it starts goes on for.
  async function moment(name, act, settle = 0) {
    const from = await busy();
    await me.evaluate(() => { window.frames_ = []; });
    await act();
    await me.waitForTimeout(settle);
    const gaps = await me.evaluate(() => window.frames_.slice(1).map((t, i) => t - window.frames_[i]));
    moments[name] = { busy: await busy() - from, slow: gaps.filter((g) => g > SLOW_FRAME_MS).length, longest: Math.max(0, ...gaps) };
  }

  await moment('open', async () => { await me.goto(`${base}/r/${roomId}`); await phase(me, 'lobby'); }, 500);
  await pal.goto(`${base}/r/${roomId}`);
  await phase(pal, 'lobby');
  for (const page of [me, pal]) {
    await page.locator('#start', { hasText: 'I’m ready' }).waitFor();
    await page.waitForTimeout(450); // a button that has just changed isn't pressed
    await page.click('#start');
  }
  await pal.locator('#start', { hasText: 'Start puzzle' }).waitFor();
  await pal.waitForTimeout(450);
  await pal.click('#start');
  await me.waitForTimeout(1500); // most of the countdown
  await moment('start', async () => { await phase(me, 'playing'); await dealt(me); }, 300);
  await dealt(pal);
  await moment('typing', () => tapKeys(me, mine.length), 600);
  await goTo(pal, pals[0]);
  await moment('partner', async () => { for (let i = 0; i < pals.length; i++) { await pal.keyboard.press('a'); await pal.waitForTimeout(TAP_MS); } }, 600);
  // Over the player's own letters, and then they put them back.
  await goTo(pal, mine[0]);
  await moment('replaced', async () => { for (let i = 0; i < mine.length; i++) { await pal.keyboard.press('b'); await pal.waitForTimeout(TAP_MS); } }, 600);
  await goTo(me, mine[0]);
  await moment('put back', () => tapKeys(me, mine.length), 600);
  await moment('pause', () => pal.click('#timer'), 1500);
  await moment('resume', () => pal.click('#timer'), 1500);
  await goTo(me, last[0]);
  await tapKeys(me, last.length - 1);
  await me.waitForTimeout(500);
  await moment('finish', async () => { await tapKeys(me, 1); await me.waitForFunction(() => document.body.hasAttribute('data-solved')); }, 8500);
  for (const page of [me, pal]) await page.context().close();
  return moments;
}

async function play(tree) {
  const server = await start(tempDir('xw-speed-'), {}, tree);
  const browser = await chromium.launch({ channel: 'chromium' });
  try {
    const rounds = [];
    for (let i = 0; i < ROUNDS; i++) rounds.push(await round(browser, server.base));
    return rounds;
  } finally {
    await browser.close();
    await server.stop();
  }
}

const [before, after] = await Promise.all([play(old), play()]);
const middle = (rounds, name, what) => rounds.map((r) => r[name][what]).sort((a, b) => a - b)[Math.floor(ROUNDS / 2)];
console.log(`${ref} -> ${path.basename(process.cwd())}, ${SLOWED}x slowed\n${''.padEnd(9)}${'busy ms'.padStart(16)}${'slow frames'.padStart(16)}${'longest ms'.padStart(16)}`);
for (const name of Object.keys(before[0])) {
  console.log(name.padEnd(9) + ['busy', 'slow', 'longest'].map((what) => [before, after].map((r) => Math.round(middle(r, name, what))).join(' -> ').padStart(16)).join(''));
}
