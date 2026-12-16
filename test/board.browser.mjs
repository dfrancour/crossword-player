// The board's scrolling in a real browser: a grid that shows whole stays put
// whatever is drawn over its edges, and one that doesn't follows the player.
// Also that Start deals the names in without the board blinking after, and
// that a press on a notice stays on it. Layout can't run in Node, so this is
// the only automated check of it. Not part of `npm test`: it needs a browser,
// from `npx playwright-core install chromium`. Run it with
// `npm run test:board`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createRoom, start } from './wrangler.mjs';

// An open grid: every row and every column is a word.
function open(size) {
  const line = [...Array(size).keys()];
  return {
    format: 1, title: 'Test', author: 'Me', copyright: '',
    w: size, h: size,
    solution: line.map(() => line.map(() => 'A')),
    styles: {}, preRevealed: [],
    words: [
      ...line.map((y) => ({ dir: 'across', num: String(y ? size + y : 1), clue: `Row ${y}`, cells: line.map((x) => [x, y]), linked: [] })),
      ...line.map((x) => ({ dir: 'down', num: String(x + 1), clue: `Column ${x}`, cells: line.map((y) => [x, y]), linked: [] })),
    ].map((w, i) => ({ i, ...w })),
  };
}

const square = (page, x, y) => page.locator(`.cell[data-x="${x}"][data-y="${y}"]`);
const view = (page) => page.evaluate(() => {
  const s = document.getElementById('board-scroll');
  const v = s.getBoundingClientRect(), q = document.querySelector('.cell.sel').getBoundingClientRect();
  return {
    over: [s.scrollWidth - s.clientWidth, s.scrollHeight - s.clientHeight],
    at: [s.scrollLeft, s.scrollTop],
    inView: q.left >= v.left - 1 && q.top >= v.top - 1 && q.right <= v.right + 1 && q.bottom <= v.bottom + 1,
  };
});

test('the board in a browser', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-board-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const b = await chromium.launch({ channel: 'chromium' }).catch((e) => {
    throw new Error(`${e.message.split('\n')[0]}\nInstall the browser with: npx playwright-core install chromium`);
  });
  t.after(() => b.close());

  // Two players in a new room, the first with the given screen. before: run on
  // their page ahead of Start.
  async function pair(size, screen, before) {
    const { roomId } = await (await createRoom(w.base, open(size))).json();
    const pages = [];
    for (const [name, options] of [['Me', screen], ['Pal', { viewport: { width: 1440, height: 800 } }]]) {
      const page = await (await b.newContext({ reducedMotion: 'reduce', ...options })).newPage();
      await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      pages.push(page);
    }
    await before?.(pages[0]);
    await pages[0].click('#start');
    for (const page of pages) await square(page, 0, 0).waitFor();
    return pages;
  }

  await t.test('a grid that shows whole never scrolls', async () => {
    const [me, pal] = await pair(15, { viewport: { width: 1440, height: 800 } });
    for (const [x, y] of [[7, 14], [14, 7], [14, 14]]) {
      await square(pal, x, y).click();
      await me.waitForFunction(([x, y]) => {
        const f = document.querySelector('.flag');
        return f?.style.getPropertyValue('--x') === String(x) && f.style.getPropertyValue('--y') === String(y);
      }, [x, y]);
      for (let i = 0; i < 30; i++) {
        await me.keyboard.press('Tab');
        const { over, at } = await view(me);
        assert.deepEqual({ over, at }, { over: [0, 0], at: [0, 0] }, `partner on ${x},${y}`);
      }
      await square(me, x, y).click();
      await me.keyboard.press('Insert');
      await me.locator('#rebus-box').waitFor();
      assert.deepEqual((await view(me)).over, [0, 0], `rebus on ${x},${y}`);
      await me.keyboard.press('Escape');
    }
  });

  await t.test('a grid too big for a phone follows the player', async () => {
    const [me] = await pair(21, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
    assert.ok((await view(me)).over[0] > 50);
    const seen = new Set();
    for (let i = 0; i < 42; i++) {
      await me.keyboard.press('Tab');
      const { at, inView } = await view(me);
      seen.add(at[0]);
      assert.ok(inView, `word ${i}`);
    }
    assert.ok(seen.size > 2);
  });

  await t.test('Start deals the names in, the board stays up, and it pauses and resumes', async () => {
    const [me, pal] = await pair(15, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, reducedMotion: 'no-preference' }, async (page) => {
      await page.evaluate(() => {
        const seen = window.seen = { opacity: 1, letter: Infinity };
        const look = () => {
          const board = document.getElementById('board');
          if (board.classList.contains('laid')) seen.opacity = Math.min(seen.opacity, Number(getComputedStyle(board).opacity));
          for (const t of document.querySelectorAll('.dealt .name-sq')) seen.letter = Math.min(seen.letter, t.getBoundingClientRect().width);
          requestAnimationFrame(look);
        };
        look();
      });
    });
    await me.waitForTimeout(2000);
    const { opacity, letter } = await me.evaluate(() => window.seen);
    assert.equal(opacity, 1);
    assert.ok(letter > 10 && letter < Infinity, `letters down to ${letter}px`);

    const phase = (page, p) => page.waitForFunction((p) => document.body.dataset.phase === p, p);
    await pal.click('#timer');
    await phase(me, 'paused');
    await me.waitForTimeout(1000);
    await pal.click('#resume', { timeout: 3000 });
    await phase(me, 'playing');
    // "Pal resumed the puzzle." is over the timer: a tap there puts it away.
    await me.locator('#notice').waitFor();
    const r = await me.locator('#timer').boundingBox();
    const tap = () => me.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await tap();
    await me.locator('#notice').waitFor({ state: 'hidden' });
    assert.equal(await me.evaluate(() => document.body.dataset.phase), 'playing');
    await tap();
    await phase(me, 'paused');
  });
});
