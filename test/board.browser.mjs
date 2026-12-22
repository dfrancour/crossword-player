// The board's scrolling in a real browser: a grid that shows whole stays put
// whatever is drawn over its edges, and one that doesn't follows the player.
// Also that Start deals the names in without the board blinking after, with
// the clues and the cursor coming together once it's done, that
// nothing of the puzzle shows in the lobby or while it's paused, that a press
// on a notice stays on it and the icons beside it can still be pressed, that a
// solve ends with its letters back and the clues under the results, that a
// badge pressed there says what it was for,
// that a puzzle's picture grows into its board, though never a hidden one's,
// and that a name is written in squares, the same way wherever it's asked for.
// Layout can't run in Node, so this is the only automated check of it. Not
// part of `npm test`: it needs a browser, from `npx playwright-core install
// chromium`. Run it with `npm run test:board`.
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
// How many squares and clues can be seen. The board is laid out under the lobby
// and the backs of a paused one, and must not show through.
const showing = (page) => page.evaluate(() => [...document.querySelectorAll('.cell, .clues li > *')]
  .filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length);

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
    for (const [page, label] of [[pages[0], 'I’m ready'], [pages[1], 'I’m ready'], [pages[0], 'Start puzzle']]) {
      await page.locator('#start', { hasText: label }).waitFor();
      await page.waitForTimeout(450); // a button that has just changed isn't pressed
      await page.click('#start');
    }
    await phase(pages[0], 'playing');
    for (const page of pages) await square(page, 0, 0).waitFor();
    return pages;
  }
  const dealt = (page) => page.waitForFunction(() => document.body.dataset.phase === 'playing' && !document.body.hasAttribute('data-dealing'));
  const phase = (page, p) => page.waitForFunction((p) => document.body.dataset.phase === p, p);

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
      assert.equal(await showing(page), 0, 'squares or clues show in the lobby');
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
    assert.ok(await showing(me) >= 225);
    assert.ok(letter > 10 && letter < Infinity, `letters down to ${letter}px`);

    await pal.click('#timer');
    await phase(me, 'paused');
    await me.waitForTimeout(1500); // the squares are all face down
    for (const page of [me, pal]) assert.equal(await showing(page), 0, 'squares or clues show while paused');
    await pal.click('#resume', { timeout: 3000 });
    await phase(me, 'playing');
    // "Pal resumed the puzzle." is over the timer: a tap there puts it away.
    // The icons beside it are clear of it.
    await me.locator('#notice').waitFor();
    assert.ok(await me.evaluate(() => {
      const r = document.getElementById('chat-btn').getBoundingClientRect();
      return !!document.elementFromPoint(r.left + 2, r.top + r.height / 2)?.closest('#chat-btn');
    }), 'the chat button is covered');
    const r = await me.locator('#timer').boundingBox();
    const tap = () => me.touchscreen.tap(r.x + r.width / 2, r.y + r.height / 2);
    await tap();
    await me.locator('#notice').waitFor({ state: 'hidden' });
    assert.equal(await me.evaluate(() => document.body.dataset.phase), 'playing');
    await tap();
    await phase(me, 'paused');
  });

  await t.test('the clues and the cursor come together, once the board is in', async () => {
    const [me, pal] = await pair(15, { viewport: { width: 1440, height: 800 }, reducedMotion: 'no-preference' });
    await phase(me, 'playing');
    const now = () => me.evaluate(() => ({
      dealing: document.body.hasAttribute('data-dealing'),
      clues: [...document.querySelectorAll('#cluebar .clue, .main > .clues li')].filter((e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true })).length,
      label: document.getElementById('entry').getAttribute('aria-label'),
      at: ['x', 'y'].map((k) => document.querySelector('.cell.sel').dataset[k]).join(),
    }));
    await me.keyboard.type('B');
    await me.keyboard.press('ArrowDown');
    await square(me, 5, 5).click({ force: true });
    // A partner's letter still comes through.
    await pal.keyboard.type('C');
    await square(me, 0, 0).locator('.v', { hasText: 'C' }).waitFor({ state: 'attached' });
    assert.deepEqual(await now(), { dealing: true, clues: 0, label: 'Answer', at: '0,0' });
    await dealt(me);
    await me.waitForTimeout(300);
    const { clues, label } = await now();
    assert.equal(clues, 31);
    assert.match(label, /Row 0/);
    await me.keyboard.press('ArrowRight');
    await me.keyboard.type('D');
    assert.equal(await square(me, 1, 0).locator('.v').textContent(), 'D');
  });

  await t.test('a solve ends with the letters back and the clues under the results', async () => {
    const [me, pal] = await pair(5, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
    await dealt(me);
    for (let y = 0; y < 5; y++) {
      await square(me, 0, y).click();
      if (!(await me.locator(`.cell.word[data-x="1"][data-y="${y}"]`).count())) await me.keyboard.press('Space');
      await me.keyboard.type('AAAAA');
    }
    await me.locator('#results').waitFor();
    await me.waitForFunction(() => document.body.hasAttribute('data-told'), null, { timeout: 15_000 });
    const end = await me.evaluate(() => {
      const r = document.getElementById('results').getBoundingClientRect(), c = document.getElementById('clues').getBoundingClientRect();
      const letters = [...document.querySelectorAll('.cell .v')].map((v) => getComputedStyle(v));
      return { under: c.top >= r.bottom - 1 && c.height > 150, letters: letters.filter((s) => s.visibility === 'visible' && s.opacity === '1').length };
    });
    assert.deepEqual(end, { under: true, letters: 25 });
    await me.locator('#down li').nth(2).click();
    assert.match(await me.locator('#cluebar').textContent(), /Column 2/);
    await pal.locator('#results').waitFor();
    await me.addInitScript(() => {
      window.sockets = [];
      window.WebSocket = class extends WebSocket {
        constructor(...args) {
          super(...args);
          window.sockets.push(this);
          this.addEventListener('message', (e) => { if (JSON.parse(e.data).t === 'state') setTimeout(() => { this.heard = true; }); });
        }
      };
    });
    // Back later, on a wide screen or a phone: the results, all told.
    for (const viewport of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      await me.setViewportSize(viewport);
      await me.reload();
      await me.locator('#results').waitFor();
      assert.ok(await me.evaluate(() => document.body.hasAttribute('data-told') && !document.querySelector('.board.replaying, .board.wave')));
    }
    // Closed, they stay closed when the connection drops and returns.
    await me.keyboard.press('Escape');
    await me.evaluate(() => window.sockets[0].close());
    await me.waitForFunction(() => window.sockets[1]?.heard);
    assert.equal(await me.locator('#results').isVisible(), false);
  });

  await t.test('a pressed badge says what it was for, until something else is pressed', async () => {
    for (const screen of [
      { viewport: { width: 1440, height: 900 } },
      { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
      { viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true },
    ]) {
      const [me, pal] = await pair(5, screen);
      for (let y = 0; y < 5; y++) {
        await square(pal, 0, y).click();
        if (!(await pal.locator(`.cell.word[data-x="1"][data-y="${y}"]`).count())) await pal.keyboard.press('Space');
        await pal.keyboard.type(y === 4 ? 'AAAAB' : 'AAAAA');
      }
      await me.waitForFunction(() => [...document.querySelectorAll('.cell .v')].every((v) => v.textContent));
      await square(me, 4, 4).click();
      await me.keyboard.type('A');
      const stamp = me.locator('.stamp'), bar = me.locator('#badgebar');
      const board = () => me.locator('#board').boundingBox();
      await stamp.waitFor();
      const was = await board();
      assert.equal(await bar.isVisible(), false);
      await stamp.click();
      assert.match(await bar.textContent(), /^Fixed the last mistake, in \d+-Across$/);
      if (process.env.SHOTS) await me.screenshot({ path: path.join(process.env.SHOTS, `badge-${screen.viewport.width}.png`) });
      assert.deepEqual(await board(), was);
      // Every row can still be pressed, and the bar is all in view and on top.
      const [b, r] = [await bar.boundingBox(), await me.locator('#done-players li').first().boundingBox()];
      assert.ok(b.y + b.height <= r.y + 1 || b.x + b.width <= r.x, `${screen.viewport.width}: ${JSON.stringify([b, r])}`);
      assert.ok(await bar.evaluate((el) => { const q = el.getBoundingClientRect(); return el.contains(document.elementFromPoint(q.x + q.width / 2, q.y + q.height / 2)); }));
      await me.waitForTimeout(2700);
      assert.equal(await bar.isVisible(), true, 'it stays');
      await stamp.click();
      assert.equal(await bar.isVisible(), false);
      await stamp.click();
      await square(me, 1, 1).click();
      assert.equal(await bar.isVisible(), false);
      assert.equal(await me.locator('.board.spot').count(), 0);
      await stamp.click();
      await me.keyboard.press('Escape');
      assert.deepEqual([await bar.isVisible(), await me.locator('#results').isVisible()], [false, true]);
    }
  });

  await t.test('a puzzle’s picture grows into its board, but not while its grid is hidden', async () => {
    const errors = [];
    // Whether a picture ever stands in for the board, on the way in.
    const opens = async (page, id) => {
      await page.goto(w.base);
      await page.locator(`a[href="/r/${id}"]`).click();
      await page.waitForURL(`**/r/${id}`);
      await page.waitForFunction(() => document.body.dataset.phase !== 'connecting');
      await page.waitForFunction(() => !document.querySelector('.standin'));
      return page.evaluate(() => window.stood);
    };
    const [me, pal] = await pair(15, { viewport: { width: 1440, height: 800 }, reducedMotion: 'no-preference' }, async (page) => {
      page.on('pageerror', (e) => errors.push(e.message));
      await page.addInitScript(() => {
        window.stood = false;
        new MutationObserver(() => { window.stood ||= !!document.querySelector('.standin'); }).observe(document, { childList: true, subtree: true });
      });
    });
    const id = me.url().split('/').pop();
    await me.waitForTimeout(1200); // on the clock
    assert.equal(await opens(me, id), true);
    await pal.click('#timer');
    await phase(me, 'paused');
    assert.equal(await opens(me, id), false, 'paused');

    const { roomId } = await (await createRoom(w.base, open(15))).json();
    await me.goto(`${w.base}/r/${roomId}`);
    await phase(me, 'lobby');
    assert.equal(await opens(me, roomId), false, 'in its lobby');
    assert.deepEqual(errors, []);
  });

  // What the squares spell, _ for an empty one, the yellow one in brackets.
  const spelled = (page) => page.evaluate(() => {
    const squares = [...document.querySelectorAll('.plate .name-sq')].map((el) => {
      const r = el.getBoundingClientRect();
      const ch = el.matches('.next') ? '_' : el.matches('.k') ? ' ' : el.lastChild.textContent;
      return { ch: el.matches('.cur') ? `[${ch}]` : ch, x: r.left, y: Math.round(r.top / 8) };
    });
    return squares.sort((a, b) => a.y - b.y || a.x - b.x).map((q) => q.ch).join('');
  });
  // The browser says a moment later that its cursor has moved.
  const spells = async (page, want) => {
    for (let i = 0; i < 40 && (await spelled(page)) !== want; i++) await page.waitForTimeout(25);
    assert.equal(await spelled(page), want);
  };
  const gone = (page) => page.locator('.plate').waitFor({ state: 'detached' });
  const lobbyNames = (page) => page.locator('#seats li').allTextContents();

  await t.test('a name is written in squares, and joins the room', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const page = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true })).newPage();
    await page.goto(`${w.base}/r/${roomId}`);
    await page.locator('.plate').waitFor();
    await spells(page, '[_]');
    assert.equal(await page.evaluate(() => document.activeElement.id), 'plate-text');
    const hidden = await page.evaluate(() => ['.board-wrap', '.cluebar', '.clues', '#lobby', '.tools'].every((q) => !document.querySelector(q).checkVisibility({ visibilityProperty: true })));
    assert.ok(hidden, 'something of the room shows');

    // Nothing, or nothing it can use, goes nowhere.
    await page.click('#name-ok');
    await page.keyboard.insertText('🎉');
    assert.equal(await page.inputValue('#plate-text'), '');
    await page.keyboard.press('Enter');
    assert.equal(await page.evaluate(() => document.body.dataset.phase), 'connecting');

    // The yellow square is written over, and moves on.
    await page.keyboard.type('Derfk');
    await spells(page, 'DERFK[_]');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await spells(page, 'DER[F]K_');
    await page.keyboard.insertText('🎉');
    assert.equal(await page.inputValue('#plate-text'), 'Derfk', 'a letter went for what a name can’t have');
    await page.keyboard.type('e');
    await spells(page, 'DERE[K]_');
    // Emptied, it stays, until it's filled or left.
    await page.keyboard.press('Backspace');
    await spells(page, 'DERE[_]');
    await page.keyboard.press('Backspace');
    await spells(page, 'DER[_]');
    await page.keyboard.type('ek Fr');
    await spells(page, 'DEREK FR[_]');
    await page.keyboard.press('Home');
    await page.keyboard.press('ArrowRight');
    await page.keyboard.press('Backspace');
    await spells(page, 'D[_]REK FR_');
    await page.keyboard.press('ArrowRight');
    await spells(page, 'D[R]EK FR_');
    // A press goes to the square under it.
    const k = await page.locator('.plate .name-sq', { hasText: 'K' }).boundingBox();
    await page.touchscreen.tap(k.x + k.width * 0.9, k.y + 5);
    await spells(page, 'DRE[K] FR_');
    // All of it picked: the first is where a letter goes.
    await page.keyboard.press('Control+a');
    await spells(page, '[D]REK FR_');
    // As long as a name gets: no empty square is left, and all of it's on screen.
    await page.keyboard.insertText('Bartholomew Featherstonehaugh');
    await spells(page, 'BARTHOLOMEW FEATHERSTON[E]');
    assert.ok(await page.evaluate(() => [...document.querySelectorAll('.plate .name-sq')].every((el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.right <= innerWidth && r.width >= 20;
    })));
    await page.keyboard.press('Control+a');
    await page.keyboard.type('Ana’s');
    await page.keyboard.press('Enter');
    await phase(page, 'lobby');
    await gone(page);
    assert.deepEqual(await lobbyNames(page), ["Ana's (you)"]);
    assert.equal(await page.evaluate(() => JSON.parse(localStorage.getItem('xw.name'))), "Ana's");
  });

  await t.test('names fill as their players are ready, then the button starts it', async () => {
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const pages = [];
    const enter = async (name) => {
      const page = await (await b.newContext({ viewport: { width: 390, height: 780 } })).newPage();
      await page.addInitScript((n) => localStorage.setItem('xw.name', JSON.stringify(n)), name);
      await page.goto(`${w.base}/r/${roomId}`);
      await phase(page, 'lobby');
      pages.push(page);
      return page;
    };
    const says = (page, text) => page.locator('#seat-count', { hasText: text }).waitFor();
    const press = async (page, id, label) => {
      const button = page.locator(id, { hasText: label });
      await button.waitFor();
      await page.waitForTimeout(450); // a button that has just changed isn't pressed
      const y = (await button.boundingBox()).y;
      await button.click();
      return y;
    };
    // How many squares of each name are blank, by its first letter.
    const blank = (page) => page.evaluate(() => {
      const out = {};
      for (const t of document.querySelectorAll('.stage .name-sq[data-i="0"]')) {
        const all = [...document.querySelectorAll(`.stage .name-sq[data-peer="${t.dataset.peer}"]`)];
        out[t.lastChild.textContent] = all.filter((s) => s.matches('.blank-c.blank-d')).length;
      }
      return out;
    });
    const fox = await enter('Fox');
    await says(fox, '1 of 8');
    assert.equal(await fox.locator('#start').textContent(), 'Start puzzle');
    assert.deepEqual(await blank(fox), { F: 0 });
    const jay = await enter('Jay');
    await says(fox, '0 of 2 ready');
    assert.deepEqual(await blank(fox), { F: 3, J: 3 });
    const at = await press(fox, '#start', 'I’m ready');
    await says(jay, '1 of 2 ready');
    assert.deepEqual(await blank(jay), { F: 0, J: 3 });
    await says(fox, '1 of 2 ready');
    assert.equal(await fox.locator('#start').textContent(), 'Ready');
    assert.equal((await fox.locator('#start').boundingBox()).y, at, 'the button moved');
    await fox.waitForTimeout(450);
    await fox.locator('#start').press('Enter'); // does nothing
    await says(jay, '1 of 2 ready');
    await press(jay, '#start', 'I’m ready');
    await says(fox, '2 of 2 ready');
    await fox.waitForTimeout(3500);
    await says(fox, '2 of 2 ready'); // still waiting for someone
    await press(fox, '#start', 'Start puzzle');
    await says(jay, 'Starting in');
    await press(jay, '#start', 'Wait');
    await says(fox, '2 of 2 ready');
    await press(jay, '#start', 'Start puzzle');
    await says(fox, 'Starting in 3');
    await says(fox, 'Starting in 1');
    for (const page of pages) await phase(page, 'playing');
  });

  await t.test('a name changes the same way in the lobby and during play', async () => {
    const [me, pal] = await pair(5, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' }, async (page) => {
      await page.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await page.click('.my-name');
      await spells(page, 'ME[_]');
      await page.keyboard.type('Robin');
      await page.keyboard.press('Escape');
      await gone(page);
      assert.deepEqual((await lobbyNames(page)).sort(), ['Me (you)', 'Pal']);
      await page.click('.my-name');
      await page.keyboard.press('Home');
      await page.keyboard.type('Rob');
      await page.click('#name-ok');
      await gone(page);
      // Its letters are back in the crossword, in sight.
      assert.equal(await page.evaluate(() => [...document.querySelectorAll('.stage .name-sq')].filter((el) => el.checkVisibility({ visibilityProperty: true })).length), 6);
    });
    await pal.waitForFunction(() => document.querySelector('#players').textContent.includes('R'));
    await dealt(me);
    await me.click('#players [data-rename]');
    await spells(me, 'ROB[_]');
    await me.keyboard.press('Control+a');
    await me.keyboard.type('AB');
    await me.keyboard.press('Tab');
    await me.keyboard.press('Tab');
    await me.keyboard.press('Tab');
    assert.equal(await me.evaluate(() => document.activeElement.id), 'plate-text', 'Tab left the squares');
    await me.keyboard.press('Enter');
    await gone(me);
    assert.equal(await me.evaluate(() => [...document.querySelectorAll('.cell .v')].map((v) => v.textContent).join('')), '', 'the grid took the name');
    await me.keyboard.type('A');
    assert.equal(await square(me, 0, 0).locator('.v').textContent(), 'A');
    await pal.waitForFunction(() => document.querySelector('#who').textContent.includes('AB'));
  });
});
