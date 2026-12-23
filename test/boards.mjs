// A site and players for the browser tests of the board and of names: a private
// server, and a Chromium with two players in a room.
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { only } from './only.mjs';
import { createRoom, start } from './wrangler.mjs';

// An open grid: every row and every column is a word.
export function open(size) {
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

export const square = (page, x, y) => page.locator(`.cell[data-x="${x}"][data-y="${y}"]`);
export const phase = (page, p) => page.waitForFunction((p) => document.body.dataset.phase === p, p);
// Once the board is in, and can be typed on, and it's been drawn since: that
// says the player's clue, and scrolls the list to it.
export const dealt = (page) => page.waitForFunction(() => document.body.dataset.phase === 'playing' && !document.body.hasAttribute('data-dealing')
  && document.querySelector('#entry').getAttribute('aria-label') !== 'Answer');

export async function boards(t) {
  only(t);
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-board-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const b = await chromium.launch({ channel: 'chromium' }).catch((e) => {
    throw new Error(`${e.message.split('\n')[0]}\nInstall the browser with: npx playwright-core install chromium`);
  });
  t.after(() => b.close());

  // Each room from its own address, so the limit on new ones stays out of the way.
  let address = 0;
  const room = async (puzzle) => (await (await createRoom(w.base, puzzle, { 'CF-Connecting-IP': `10.0.0.${++address}` })).json()).roomId;

  // Two players in a new room, the first with the given screen. puzzle: a
  // puzzle, or the size of an open grid. before: run on their page ahead of Start.
  async function pair(puzzle, screen, before) {
    const roomId = await room(typeof puzzle === 'number' ? open(puzzle) : puzzle);
    const pages = [];
    for (const [name, options] of [['Me', screen], ['Pal', { viewport: { width: 1440, height: 800 } }]]) {
      const page = await (await b.newContext({ reducedMotion: 'reduce', ...options })).newPage();
      await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      pages.push(page);
    }
    await before?.(pages[0]);
    for (const [page, label] of [[pages[0], 'I’m ready'], [pages[1], 'I’m ready'], [pages[0], 'Start puzzle']]) {
      await page.locator('#start', { hasText: label }).waitFor();
      await page.waitForTimeout(450); // a button that has just changed isn't pressed
      await page.click('#start');
    }
    await phase(pages[0], 'playing');
    for (const page of pages) await square(page, 0, 0).waitFor();
    return pages;
  }

  return { w, b, room, pair };
}
