// The board's scrolling in a real browser: a grid that shows whole stays put
// whatever is drawn over its edges, and one that doesn't follows the player.
// The clues follow the player too, and only them.
// Also that Start deals the names in without the board blinking after, with
// the clues and the cursor coming together once it's done, that
// nothing of the puzzle shows in the lobby or while it's paused, that a press
// on a notice stays on it and the icons beside it can still be pressed, that a
// solve ends with its letters back and the clues under the results, that a
// badge pressed there says what it was for, that a dialog keeps the keys, that
// only someone else's letter is pushed out of its square, and that a puzzle's
// picture grows into its board, though never a hidden one's.
// Layout can't run in Node, so this and names.browser.mjs are the only
// automated checks of it. They need a browser, from `npx playwright-core
// install chromium`. Part of `npm run test:board`.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { boards, dealt, open, phase, square } from './boards.mjs';
import { createRoom } from './wrangler.mjs';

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

test('the board in a browser', { timeout: 300_000, concurrency: 3 }, async (t) => {
  const { w, pair } = await boards(t);

  await Promise.all([
    t.test('a grid that shows whole never scrolls', async () => {
      const [me, pal] = await pair(15, { viewport: { width: 1440, height: 800 } });
      // To a screen reader it's a grid of rows of squares.
      const rows = me.getByRole('grid').getByRole('row');
      assert.equal(await rows.count(), 15);
      assert.equal(await rows.nth(14).getByRole('gridcell').count(), 15);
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
      // The clues come to the player's own moves. Scrolled, they stay there while
      // someone else moves and types.
      await me.setViewportSize({ width: 1180, height: 560 });
      const lists = () => me.evaluate(() => ['across', 'down'].map((id) => document.getElementById(id).scrollTop));
      await square(me, 14, 14).click();
      assert.ok((await lists()).every((top) => top > 50), 'at the last clues');
      await me.evaluate(() => { for (const id of ['across', 'down']) document.getElementById(id).scrollTop = 0; });
      await square(pal, 3, 4).click();
      await pal.keyboard.type('Q');
      await square(me, 3, 4).locator('.v', { hasText: 'Q' }).waitFor();
      assert.deepEqual(await lists(), [0, 0]);
    }),

    t.test('a grid too big for a phone follows the player', async () => {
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
    }),

    t.test('on a phone, squares and keys are tapped, and what’s typed while cut off gets there after', async () => {
      const [me, pal] = await pair(5, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      let up = true, line = null;
      await me.routeWebSocket(/./, (ws) => {
        if (!up) return ws.close();
        const server = ws.connectToServer();
        ws.onMessage((m) => { if (up) server.send(m); });
        line = ws;
      });
      await me.reload();
      await dealt(me);
      const key = async (...keys) => { for (const k of keys) await me.locator(`#kbd [data-key="${k}"]`).tap(); };
      const has = (page, x, y, v) => square(page, x, y).locator('.v', { hasText: v }).waitFor();
      await square(me, 1, 2).tap();
      await key('Q', 'X', 'back', 'W');
      await has(pal, 1, 2, 'Q');
      await has(pal, 2, 2, 'W');
      // A second tap turns to the word down, and so does the clue in the bar, there and back.
      await square(me, 4, 0).tap();
      await square(me, 4, 0).tap();
      for (const way of ['across', 'down']) {
        await me.locator('#cluebar').tap();
        assert.match(await me.locator('#entry').getAttribute('aria-label'), new RegExp(`^\\d+ ${way}`));
      }
      await key('E', 'R');
      await has(pal, 4, 1, 'R');
      await square(pal, 0, 4).click();
      await pal.keyboard.type('P');
      await has(me, 0, 4, 'P');

      up = false;
      await me.click('#chat-btn');
      await me.fill('#chat-input', 'lost');
      await me.press('#chat-input', 'Enter');
      await me.click('[data-close]:visible');
      await line.close();
      // Z goes where the other then puts a letter.
      await key('T', 'Y', 'Z');
      await has(me, 4, 4, 'Z');
      await pal.keyboard.type('O');
      await square(pal, 4, 4).click();
      await pal.keyboard.type('M');
      await pal.waitForTimeout(300);
      const all = (page) => page.locator('#board .cell').evaluateAll((e) => e.map((c) => c.querySelector('.v').textContent || '.').join(''));
      assert.equal(await all(pal), '....E....R.QW.......PO..M');
      // It says so, and what would need the room can't be pressed.
      const bar = me.locator('#notice.stay:not([hidden])'), off = me.locator('#timer[aria-disabled="true"]');
      await bar.getByText('Reconnecting…').waitFor();
      await off.waitFor();
      up = true;
      await has(me, 1, 4, 'O');
      await has(pal, 4, 3, 'Y');
      for (const page of [me, pal]) assert.equal(await all(page), '....E....R.QW.T....YPO..M');
      assert.deepEqual([await bar.count(), await off.count(), await me.inputValue('#chat-input')], [0, 0, 'lost']);
      // And from a page that's gone before the connection is back.
      up = false;
      await line.close();
      await square(me, 2, 0).tap();
      await key('N');
      await has(me, 2, 0, 'N');
      up = true;
      await me.reload();
      await has(pal, 2, 0, 'N');
    }),

    t.test('Start deals the names in, the board stays up, and it pauses and resumes', async () => {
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

      // A press on the clock counts even if a second goes by in it.
      // Its digits are new ones each second, so one is found and measured at once.
      const digit = await pal.evaluate(() => { const r = [...document.querySelectorAll('#clock i')].at(-1).getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; });
      await pal.mouse.move(...digit);
      await pal.mouse.down();
      await pal.evaluate(() => new Promise((ticked) => { new MutationObserver(ticked).observe(document.getElementById('clock'), { childList: true }); }));
      await pal.mouse.up();
      await phase(me, 'paused');
      await me.waitForTimeout(1500); // the squares are all face down
      for (const page of [me, pal]) assert.equal(await showing(page), 0, 'squares or clues show while paused');
      // The whole board is to play with, its message too: none of it resumes.
      const board = await pal.locator('#board').boundingBox();
      for (const x of [0.5, 0.62, 0.72]) await pal.mouse.click(board.x + board.width * x, board.y + board.height / 2);
      await pal.waitForTimeout(300);
      for (const page of [me, pal]) assert.equal(await page.evaluate(() => document.body.dataset.phase), 'paused', 'a press on the board resumed it');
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
    }),

    t.test('the clues and the cursor come together, once the board is in', async () => {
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
    }),

    t.test('a check says what it found to a screen reader, and shows nothing new', async () => {
      const [me, pal] = await pair(5, { viewport: { width: 1280, height: 800 } });
      const label = (says) => me.waitForFunction((says) => document.getElementById('entry').getAttribute('aria-label') === says, says);
      const said = (page, says) => page.waitForFunction((says) => document.getElementById('announce').textContent === says, says);
      const help = async (act, scope) => {
        await me.click('[data-menu="help-menu"]');
        await me.locator('#help label', { has: me.locator(`[value="${scope}"]`) }).click();
        await me.click(`#${act}-btn`);
        if (scope === 'puzzle') await me.click('#confirm-yes');
      };
      await dealt(me);
      await me.keyboard.type('AXA');
      await help('check', 'word');
      await said(me, '1 across: 2 right, 1 wrong, square 2');
      await said(pal, 'Me checked 1A.');
      assert.equal(await me.locator('#notice').isVisible(), false);
      // On the way round, each square says so too.
      await square(me, 1, 0).click();
      await label('1 across: Row 0. Square 2 of 5, X, wrong.');
      await square(me, 0, 0).click();
      await label('1 across: Row 0. Square 1 of 5, A, right.');
      // The same again is said again: it went in between.
      await me.evaluate(() => {
        window.said = [];
        new MutationObserver(() => window.said.push(document.getElementById('announce').textContent)).observe(document.getElementById('announce'), { childList: true });
      });
      await help('check', 'word');
      await said(me, '1 across: 2 right, 1 wrong, square 2');
      assert.deepEqual(await me.evaluate(() => window.said), ['', '1 across: 2 right, 1 wrong, square 2']);
      await help('check', 'puzzle');
      await said(me, 'The puzzle: 2 right, 1 wrong');
      await square(me, 1, 0).click();
      await help('check', 'square');
      await said(me, 'X, wrong');
      await help('reveal', 'square');
      await label('1 across: Row 0. Square 2 of 5, A, revealed.');
    }),

    t.test('a solve ends with the letters back and the clues under the results', async () => {
      const [me, pal] = await pair(5, { viewport: { width: 1440, height: 900 }, reducedMotion: 'no-preference' });
      await dealt(me);
      for (let y = 0; y < 5; y++) {
        await square(me, 0, y).click();
        if (!(await me.locator(`.cell.word[data-x="1"][data-y="${y}"]`).count())) await me.keyboard.press('Space');
        await me.keyboard.type('AAAAA');
      }
      await me.locator('#results').waitFor();
      // The finale is over the page, and a key has it over with.
      await me.locator('#finale canvas').waitFor({ timeout: 15_000 });
      await me.keyboard.press('Shift');
      assert.equal(await me.locator('.board.covered').count(), 0);
      await me.locator('#finale canvas').waitFor({ state: 'detached', timeout: 1500 });
      assert.equal(await me.evaluate(() => document.body.hasAttribute('data-ending')), false, 'the others’ badges are back');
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
    }),

    t.test('a ping is seen and gone to, and any number of them leave the bar to the rest', async () => {
      const [me, pal] = await pair(15, { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
      await Promise.all([dealt(me), dealt(pal)]);
      const notice = (page) => page.locator('#notice > span').textContent();
      const says = (page, text) => page.waitForFunction((text) => document.querySelector('#notice span').textContent === text, text);
      await square(pal, 4, 3).click();
      await pal.keyboard.press('.');
      await says(me, 'Pal pinged #18A');
      await me.waitForTimeout(450); // what has just come up isn't pressed
      await me.locator('#notice').tap();
      await me.locator('.cell.sel[data-y="3"]').waitFor();

      await me.locator('[data-menu="more-menu"]').tap();
      await me.locator('#more-menu [data-act="ping"]').tap();
      await says(pal, 'Me pinged #18A');

      // One word and then the next, ten a second, around something said.
      const spam = (page, ms) => page.evaluate(async (ms) => {
        const entry = document.querySelector('#entry'), press = (key) => entry.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
        for (const end = performance.now() + ms; performance.now() < end;) {
          press('.');
          press(' ');
          await new Promise((r) => setTimeout(r, 110));
        }
      }, ms);
      await me.evaluate(() => {
        window.said = [];
        new MutationObserver(() => window.said.push(document.querySelector('#announce').textContent)).observe(document.querySelector('#announce'), { childList: true, characterData: true, subtree: true });
      });
      await spam(pal, 2000);
      const said = await me.evaluate(() => window.said);
      assert.ok(said.length <= 3, `read out ${said.length} times`);
      await pal.locator('#chat-btn').click();
      await pal.locator('#chat-input').fill('dinner');
      await pal.keyboard.press('Enter');
      await says(me, 'Pal: dinner');
      await spam(pal, 1000);
      assert.equal(await notice(me), 'Pal: dinner');
      await pal.click('[data-menu="help-menu"]');
      await pal.click('#reveal-btn');
      await me.waitForFunction(() => document.querySelector('#notice span').textContent.startsWith('Pal revealed #') && !document.querySelector('.pings'));
      await square(pal, 6, 6).click();
      await pal.keyboard.press('.');
      await me.locator('.pings').waitFor({ state: 'attached' });
      assert.match(await notice(me), /^Pal revealed #/);

      // What a message names is a chip there too, and a way to it, on its second
      // line as well; the rest opens the chat.
      const on = await pal.locator('#chat-tag').textContent();
      await pal.locator('#chat-tag').click();
      await pal.locator('#chat-input').pressSequentially('and #1a #16a #17a #19a #12d?');
      await pal.keyboard.press('Enter');
      await says(me, `Pal: ${on} and #1A #16A #17A #19A #12D?`);
      await me.waitForTimeout(450);
      await me.locator('#notice .ref', { hasText: '#12D' }).tap({ position: { x: 20, y: 3 } });
      await me.locator('.cell.sel[data-x="11"]').waitFor();
      assert.equal(await me.locator('#chat-sheet').isVisible(), false);
    }),
    t.test('a letter over someone else’s pushes it out, and never one over your own', async () => {
      const [me, pal] = await pair(5, { viewport: { width: 1280, height: 800 } });
      await Promise.all([dealt(me), dealt(pal)]);
      await me.emulateMedia({ reducedMotion: 'no-preference' });
      // What has moved on my page since: the letter that goes, then the one that comes.
      await me.evaluate(() => {
        window.moved = [];
        new MutationObserver(() => {
          for (const s of document.querySelectorAll('.shove:not([data-seen])')) { s.dataset.seen = ''; window.moved.push([...s.children].map((m) => m.textContent).join('')); }
        }).observe(document.getElementById('board'), { childList: true, subtree: true });
      });
      const moved = () => me.evaluate(() => window.moved.splice(0));
      const has = (x, y, v, page = me) => page.waitForFunction(([x, y, v]) => document.querySelector(`.cell[data-x="${x}"][data-y="${y}"] .v`).textContent === v, [x, y, v]);
      const over = () => me.waitForFunction(() => !document.querySelector('.shove'));

      await me.keyboard.type('QX');
      await square(me, 0, 0).click();
      await me.keyboard.type('W');
      assert.deepEqual(await moved(), [], 'my own, put right');
      // Typing goes on to an empty square, so each is gone to. Nobody types over
      // what they haven't seen (core/room.mjs, setEntries).
      await has(0, 0, 'W', pal);
      await has(1, 0, 'X', pal);
      await pal.keyboard.type('K');
      await square(pal, 1, 0).click();
      await pal.keyboard.type('L');
      await has(1, 0, 'L');
      assert.deepEqual(await moved(), ['WK', 'XL']);
      await square(pal, 1, 0).click();
      await pal.keyboard.press('Backspace');
      await has(1, 0, '');
      await pal.keyboard.type('N');
      await has(1, 0, 'N');
      assert.deepEqual(await moved(), [], 'a partner’s own, put right');
      await square(me, 1, 0).click();
      await me.keyboard.press('Backspace');
      assert.deepEqual(await moved(), ['N'], 'theirs, erased by me');
      await me.keyboard.type('R');
      await has(1, 0, 'R', pal);
      await square(pal, 1, 0).click();
      await pal.keyboard.press('Backspace');
      await has(1, 0, '');
      assert.deepEqual(await moved(), ['R'], 'mine, erased by them');
      await over();

      // Paused in the middle of one, none of it shows on the board's back.
      await square(me, 0, 0).click();
      await me.keyboard.type('Z');
      assert.deepEqual(await moved(), ['KZ']);
      await me.click('#timer');
      await phase(me, 'paused');
      assert.equal(await me.locator('.shove').count(), 0);
    }),

    t.test('a dialog has the keys to itself, and gives them back', async () => {
      const [me] = await pair(5, { viewport: { width: 1440, height: 800 } });
      const focused = () => me.evaluate(() => document.activeElement.id || document.activeElement.dataset.menu);
      const more = me.locator('[data-menu="more-menu"]'), item = me.locator('[data-act="delete"]'), dialog = me.locator('#confirm-modal');
      await more.focus();
      await me.keyboard.press('Enter');
      await item.focus();
      await me.keyboard.press('Enter');
      await dialog.waitFor();
      assert.equal(await focused(), 'confirm-no');
      // Never to anything on the page behind.
      for (let i = 0; i < 6; i++) {
        await me.keyboard.press('Tab');
        assert.ok(await me.evaluate(() => document.activeElement === document.body || !!document.activeElement.closest('#confirm-modal')), `Tab ${i + 1}`);
      }
      await me.keyboard.press('Escape');
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(await focused(), 'more-menu', 'back where it was asked');
      // Asked with the mouse, the keys go to the grid after.
      await more.click();
      await item.click();
      await me.locator('#confirm-no').click();
      await me.keyboard.type('Q');
      assert.equal(await square(me, 0, 0).locator('.v').textContent(), 'Q');
    }),

    t.test('a pressed badge says what it was for, until something else is pressed', async () => {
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
        assert.deepEqual(await me.locator('#board-scroll').evaluate((e) => [e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]), [0, 0], `${screen.viewport.width}: a finished grid scrolls`);
        await stamp.click();
        assert.match(await bar.textContent(), /^Fixed the last mistake, in \d+-Across$/);
        if (process.env.SHOTS) await me.screenshot({ path: path.join(process.env.SHOTS, `badge-${screen.viewport.width}.png`) });
        assert.deepEqual(await board(), was);
        // Over the board in the clue's place, from the board's edge, or else in the
        // player's row; nothing in the results is under it, and it's all in view.
        const [b, r] = [await bar.boundingBox(), await me.locator('#done-players li', { has: me.locator('.stamp') }).boundingBox()];
        if (screen.viewport.width > 899) {
          assert.ok(b.y + b.height <= was.y + 1 && Math.abs(b.x - was.x) < 1, JSON.stringify([b, was]));
          assert.equal(await me.locator('#cluebar').isVisible(), false);
        } else {
          const s = await stamp.boundingBox();
          assert.ok(b.y >= s.y + s.height && b.y + b.height <= r.y + r.height + 1, `${screen.viewport.width}: ${JSON.stringify([b, s, r])}`);
        }
        assert.deepEqual(await me.evaluate(() => ['.done-num .score', '#done-again', '#done-players .n'].filter((q) => {
          const e = document.querySelector(q), at = e.getBoundingClientRect();
          return ![at.top + 3, at.bottom - 3].every((y) => e.contains(document.elementFromPoint(at.x + at.width / 2, y)));
        })), [], `${screen.viewport.width}: covered`);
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
    }),

    t.test('a puzzle’s picture grows into its board, but not while its grid is hidden', async () => {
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
      assert.equal(await opens(me, roomId), true, 'in its lobby');
      assert.ok(await me.locator('#start').isVisible());
      assert.equal(await me.locator('#board').isVisible(), false, 'only its picture was there');
      // From a lobby nothing shrinks into the list.
      assert.equal(await me.evaluate(() => { dispatchEvent(new Event('pageswap')); return sessionStorage.getItem('xw.left'); }), '');
      assert.deepEqual(errors, []);
    }),

    t.test('on a phone the title is said whole or not at all, and never beside the clock', async () => {
      const title = 'The Importance of Being Earnest';
      const seen = (page) => page.evaluate(() => {
        const box = (q) => { const e = document.querySelector(q); return e.getClientRects().length ? e.getBoundingClientRect() : null; };
        const says = (q) => { const e = document.querySelector(q), r = box(q); return r && r.width > 1 ? (e.scrollWidth > e.clientWidth || e.scrollHeight > e.clientHeight + 1 ? 'cut' : e.textContent) : ''; };
        const last = [...document.querySelectorAll('#players .dot')].at(-1).getBoundingClientRect();
        return { bar: says('#title'), paused: says('#paused-name'), done: says('#done-name'), clock: box('#timer') && box('#timer').left >= last.right };
      });
      for (const width of [320, 390, 600]) {
        const [me, pal] = await pair({ ...open(5), title }, { viewport: { width, height: 760 }, hasTouch: true }, async (page) => {
          assert.deepEqual(await seen(page), { bar: title, paused: '', done: '', clock: null }, `${width}: in the lobby`);
        });
        await dealt(me);
        const board = () => me.locator('#board').boundingBox(), at = await board();
        assert.deepEqual(await seen(me), { bar: '', paused: '', done: '', clock: true }, `${width}: playing`);
        assert.equal(await me.getByRole('heading', { name: title }).count(), 1, 'it’s still read out');
        await pal.click('#timer');
        await phase(me, 'paused');
        assert.deepEqual(await seen(me), { bar: '', paused: title, done: '', clock: true }, `${width}: paused`);
        assert.equal(await me.textContent('#paused-title'), 'Paused by Pal');
        assert.deepEqual(await board(), at, 'and the board stays where it is');
        await pal.click('#timer');
        await Promise.all([me, pal].map((p) => phase(p, 'playing')));
        await pal.keyboard.type('A'.repeat(25));
        await me.waitForSelector('#results:not([hidden])', { timeout: 8000 });
        assert.deepEqual(await seen(me), { bar: '', paused: '', done: title, clock: true }, `${width}: solved`);
        await Promise.all([me, pal].map((p) => p.context().close()));
      }
      const [wide] = await pair({ ...open(5), title }, { viewport: { width: 1000, height: 760 } });
      assert.deepEqual(await seen(wide), { bar: title, paused: '', done: '', clock: true }, 'with room for it, in the bar');
    }),
  ]);
});
