// A site and players for the browser tests of the board and of names: a private
// server, and a browser with two players in a room.
import { launch } from './browser.mjs';
import { only } from './only.mjs';
import { createRoom, start, tempDir } from './wrangler.mjs';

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
// A page that's reloading has no body for a moment.
export const phase = (page, p) => page.waitForFunction((p) => document.body?.dataset.phase === p, p);
// Once the board is in, and can be typed on, and it's been drawn since: that
// says the player's clue, and scrolls the list to it.
export const dealt = (page) => page.waitForFunction(() => document.body?.dataset.phase === 'playing' && !document.body.hasAttribute('data-dealing')
  && document.querySelector('#entry').getAttribute('aria-label') !== 'Answer');

export async function boards(t) {
  only(t);
  const dir = tempDir('xw-board-');
  const w = await start(dir);
  t.after(() => w.stop());
  const b = await launch();
  t.after(() => b.close());

  // Each room from its own address, so the limit on new ones stays out of the way.
  let address = 0;
  const room = async (puzzle) => (await (await createRoom(w.base, puzzle, { 'CF-Connecting-IP': `10.0.0.${++address}` })).json()).roomId;

  // Two players in a new room, the first with the given screen. puzzle: a
  // puzzle, or the size of an open grid. before: run on their page ahead of
  // Start, with both in the lobby. Without that, or motion to see at Start, the
  // first starts alone, which is at once, and the other joins them: together
  // they'd have the countdown to wait for.
  async function pair(puzzle, screen, before) {
    const roomId = await room(typeof puzzle === 'number' ? open(puzzle) : puzzle);
    const pages = [];
    const enter = async (name, options) => {
      const page = await (await b.newContext({ reducedMotion: 'reduce', ...options })).newPage();
      await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      pages.push(page);
    };
    const press = async (page, label) => {
      await page.locator('#start', { hasText: label }).waitFor();
      await page.waitForTimeout(450); // a button that has just changed isn't pressed
      await page.click('#start');
    };
    const together = before || screen.reducedMotion === 'no-preference';
    await enter('Me', screen);
    if (!together) {
      await press(pages[0], 'Start puzzle');
      await phase(pages[0], 'playing');
    }
    await enter('Pal', { viewport: { width: 1440, height: 800 } });
    if (together) {
      await before?.(pages[0]);
      for (const page of pages) await press(page, 'I’m ready');
      await press(pages[0], 'Start puzzle');
    }
    await phase(pages[0], 'playing');
    for (const page of pages) await square(page, 0, 0).waitFor();
    return pages;
  }

  return { w, b, room, pair };
}
