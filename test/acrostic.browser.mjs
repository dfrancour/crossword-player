// An acrostic in a real browser, by two players: one square shown in three
// places, moving between them, what others see of it, and that a pause, the
// lobby and the replay treat all three as they do the board. The rules of
// moving are nav.test.mjs's. Part of `npm run test:acrostic`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrosticWords } from '../core/acrostic.mjs';
import { acrostic, sample } from './acrostics.mjs';
import { boards, dealt, square } from './boards.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const row = (page, k) => page.locator('#acrostic .cell').nth(k);
const blank = (page, clue, k) => page.locator(`#down li:nth-child(${clue + 1}) .blanks i`).nth(k);
const label = (page) => page.locator('#entry').getAttribute('aria-label');
// The letters that can be seen: on the board, by the clues, in the row and in the results.
const letters = (page) => page.evaluate(() => [...document.querySelectorAll('.cell .v, .blanks i, .done-quote i, .acrostic .n')]
  .filter((e) => e.textContent && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !/, 0\)$|^transparent$/.test(getComputedStyle(e).color)).length);
// Writes down every glow over the board in window.glowed: how long it was to be
// there, and how long it was. With window.hold they stop as they come, so that a
// busy computer can take its time to look at them, till release().
const watchGlows = (page) => page.evaluate(() => {
  const glowed = window.glowed = [];
  new MutationObserver((all) => {
    for (const { addedNodes, removedNodes } of all) {
      for (const el of addedNodes) {
        const [a] = el.getAnimations();
        if (window.hold) a.pause();
        glowed.push({ el, a, at: performance.now(), ms: a.effect.getComputedTiming().endTime });
      }
      for (const el of removedNodes) { const g = glowed.find((g) => g.el === el); g.lasted = performance.now() - g.at; }
    }
  }).observe(document.querySelector('#board .glows'), { childList: true });
  window.release = () => { window.hold = false; for (const g of glowed) if (g.lasted === undefined) g.a.finish(); };
});
const says = (page, el, text) => page.waitForFunction(([el, text]) => (typeof el === 'string' ? document.querySelector(el) : el).textContent === text, [el, text]);

test('an acrostic in a browser', { timeout: 300_000, concurrency: 3 }, async (t) => {
  const { pair } = await boards(t);
  const puzzle = acrostic(), answers = puzzle.words.filter((w) => w.dir === 'down');
  const solution = ([x, y]) => puzzle.solution[y][x];

  await Promise.all([
    t.test('a letter shows on the board, by its clue and in the row, for everyone', async () => {
      const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } }, async (page) => {
        assert.equal(await letters(page), 0, 'letters show in the lobby');
      });
      assert.equal(await me.locator('#byline').textContent(), 'By Me');
      assert.equal(await me.locator('#across').isVisible(), false);
      assert.equal(await label(me), 'Clue A: In favor of. Square 1 of 3, empty.');

      await me.keyboard.type('FO');
      const [x, y] = answers[0].cells[0];
      for (const page of [me, pal]) {
        for (const at of [square(page, x, y).locator('.v'), blank(page, 0, 0), row(page, 0).locator('.v')]) await says(page, await at.elementHandle(), 'F');
      }
      // Pal sees each of its squares outlined: no two are side by side here.
      await pal.waitForFunction(() => document.querySelectorAll('#board .pword').length === 2);

      // A check says what it found to a screen reader: both are right.
      await me.click('[data-menu="help-menu"]');
      await me.click('#check-btn');
      await says(me, await me.locator('#announce').elementHandle(), 'Clue A: 2 right');
      await square(me, x, y).click();
      await me.keyboard.press('Space');
      await me.waitForFunction(() => document.getElementById('entry').getAttribute('aria-label') === 'Clue A: In favor of. Square 1 of 3, F, right.');
      await me.keyboard.press('ArrowRight');
      await me.keyboard.press('ArrowRight');

      // Space turns to the quotation.
      await me.keyboard.press('Space');
      assert.equal(await label(me), 'A word of the quotation. Square 8 of 9, empty.');

      // Along the row, and once it's full, on to the first clue with a gap; from
      // there to the next one's.
      await row(me, 1).click();
      assert.equal(await label(me), 'The acrostic. Square 2 of 5, empty.');
      await pal.locator('#acrostic .pword').waitFor();
      await me.keyboard.type('AIT');
      assert.equal(await label(me), 'The acrostic. Square 5 of 5, empty.');
      assert.equal(await me.locator('#board .cell.word').count(), 0, 'only its own square is lit on the board');
      await me.keyboard.type('H');
      assert.equal(await label(me), 'Clue A: In favor of. Square 3 of 3, empty.');
      await me.keyboard.type('R');
      assert.equal(await label(me), 'Clue B: Chatbot’s field. Square 2 of 2, empty.');
      await me.keyboard.type('I');
      assert.equal(await label(me), 'Clue C: Bury. Square 2 of 5, empty.');
      assert.equal(await me.locator('#acrostic .v').allTextContents().then((v) => v.join('')), 'FAITH');
      // From the row Space turns to the square's answer.
      await row(me, 1).click();
      await me.keyboard.press('Space');
      assert.equal(await label(me), 'Clue B: Chatbot’s field. Square 1 of 2, A.');

      // A message names a clue by its letter.
      await pal.click('#chat-btn');
      await pal.fill('#chat-input', '#D? not D');
      await pal.keyboard.press('Enter');
      await me.click('#chat-btn');
      await me.locator('#chat-log .ref', { hasText: '#D' }).click();
      assert.match(await label(me), /^Clue D: Those people\. /);
      assert.equal(await me.locator('#chat-log .ref').count(), 1);
    }),

    t.test('a ping of a clue lights the clue, or what says so where there’s none', async () => {
      const [me, pal] = await pair(puzzle, PHONE);
      await Promise.all([dealt(me), dealt(pal)]);
      // What has been lit, by what it's in, or what the notice says. A ring on the
      // board would be in .board-wrap.
      for (const page of [me, pal]) await page.evaluate(() => {
        window.lit = [];
        new MutationObserver((all) => {
          for (const { addedNodes, target } of all) for (const n of addedNodes) if (/^(pings|struck)$/.test(n.className)) window.lit.push(target.id === 'notice' ? target.textContent : target.className);
        }).observe(document.body, { childList: true, subtree: true });
      });
      const lit = async (page) => {
        await page.waitForFunction(() => window.lit.length);
        return page.evaluate(() => { const was = window.lit.sort(); window.lit = []; return was; });
      };
      await pal.locator('#down li').nth(1).locator('span').first().click({ position: { x: 5, y: 5 } });
      await pal.locator('#chat-btn').click();
      await pal.locator('#chat-input').fill('dinner');
      await pal.keyboard.press('Enter');
      await says(me, '#notice span', 'Pal: dinner');
      await pal.locator('#entry').focus();
      await pal.keyboard.press('.');
      assert.deepEqual(await lit(pal), ['cluebar', 'clues']);
      assert.ok(await pal.evaluate(() => document.documentElement.scrollHeight <= innerHeight), 'the page doesn’t scroll for it');
      assert.deepEqual(await lit(me), ['Pal pinged #B'], 'a ping, once the bar is free');
      for (const page of [me, pal]) await page.waitForFunction(() => !document.querySelector('.struck, .pings'));
      await pal.locator('#chat-tag').click();
      await pal.locator('#chat-input').pressSequentially('a pun?');
      await pal.keyboard.press('Enter');
      await says(me, '#notice span', 'Pal: #B a pun?');
      assert.deepEqual([await lit(pal), await lit(me)], [['cluebar', 'clues'], ['Pal: #B a pun?']], 'something said about it');
    }),
    t.test('typing is as in a crossword: only what’s missing, each letter in the yellow square', async () => {
      const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
      await dealt(me);
      await me.evaluate(() => {
        const { send } = WebSocket.prototype;
        window.sent = [];
        WebSocket.prototype.send = function (m) { window.sent.push(JSON.parse(m)); return send.call(this, m); };
      });
      const on = (page, k) => page.locator(`#down li:nth-child(${k + 1}) .blanks i`).allTextContents().then((all) => all.map((v) => v || '.').join(''));
      // A letter, from someone else.
      const put = async (c, v = solution(c)) => {
        await square(pal, ...c).click();
        await pal.keyboard.type(v);
        await says(me, await square(me, ...c).locator('.v').elementHandle(), v);
      };
      const [, , inter, , hike] = answers;
      for (const c of [inter.cells[0], inter.cells[3]]) await put(c);
      // Chosen, the player is on its first gap, and goes from gap to gap.
      await me.locator('#down li:nth-child(3) > span').click({ position: { x: 5, y: 5 } });
      assert.match(await label(me), /^Clue C: Bury\. Square 2 of 5, empty/);
      const lit = () => me.locator('#board .glows').evaluate((e) => e.childElementCount);
      const dark = () => me.waitForFunction(() => !document.querySelector('#board .glows').childElementCount);
      await dark(); // what has just come in washes
      await watchGlows(me);
      await me.keyboard.type('NTR');
      assert.deepEqual([await on(me, 2), await on(me, 3)], ['INTER', '....']);
      // Its squares stay lit on the board, with the player on the next: for over a
      // second, but not two.
      assert.match(await label(me), /^Clue D/);
      await me.waitForFunction(() => window.glowed.length);
      await dark();
      const glowed = await me.evaluate(() => window.glowed.map(({ ms, lasted }) => ({ ms, lasted })));
      assert.equal(glowed.length, 5);
      assert.ok(glowed.every(({ ms, lasted }) => lasted > 1000 && ms < 1700), JSON.stringify(glowed));

      // Backspace goes back to where typing came from, and then along the answer.
      // What's emptied while the answer is still lit goes dark.
      const [x, y] = inter.cells[4];
      const over = () => me.locator('#board .glows').evaluate((e, [x, y]) => [...e.children].filter((s) => s.style.getPropertyValue('--x') === `${x}` && s.style.getPropertyValue('--y') === `${y}` && s.getAnimations().length).length, [x, y]);
      await me.keyboard.press('Backspace');
      assert.equal(await on(me, 2), 'INTE.');
      await me.evaluate(() => { window.hold = true; });
      await me.keyboard.type('R');
      assert.ok(await over());
      await me.keyboard.press('Backspace');
      assert.ok(await lit());
      assert.equal(await over(), 0);
      await me.evaluate(() => window.release());
      await me.keyboard.press('Backspace');
      assert.equal(await on(me, 2), 'INT..');
      await me.keyboard.type('ER');

      // A letter that's pressed is typed over, and then it's on to the next gap.
      await put(hike.cells[0], 'X'); await put(hike.cells[1]);
      await blank(me, 4, 0).click();
      await me.keyboard.type('HKE');
      assert.deepEqual([await on(me, 4), await on(me, 0)], ['HIKE', '...']);
      assert.match(await label(me), /^Clue A: .* Square 1 of 3/);

      // The room is told which way each letter was typed: the acrostic's last, and
      // then the clue's.
      await put(answers[1].cells[0]);
      await put(answers[3].cells[0]);
      await row(me, 0).click();
      await me.evaluate(() => { window.sent.length = 0; });
      await me.keyboard.type('FO');
      const ways = await me.evaluate(() => window.sent.filter((m) => m.cells?.length).map((m) => [m.cells[0].v ?? m.cells[0][2], m.dir]));
      assert.deepEqual(ways, [['F', 'acrostic'], ['O', 'down']]);
    }),

    t.test('on a slow line, with someone else typing, a letter only ever goes in the square that was yellow', async () => {
      const full = sample(), [me, pal] = await pair(full, { viewport: { width: 1280, height: 800 } });
      // Everything takes a fifth of a second each way.
      await me.routeWebSocket(/./, (ws) => {
        const room = ws.connectToServer();
        ws.onMessage((m) => setTimeout(() => room.send(m), 200));
        room.onMessage((m) => setTimeout(() => ws.send(m), 200));
      });
      await me.addInitScript(() => {
        Object.assign(window, { sent: [], yellow: [] });
        const { WebSocket: Line } = window;
        window.WebSocket = class extends Line {
          send(m) { for (const [x, y, v] of JSON.parse(m).cells ?? []) window.sent.push([`${x},${y}`, v]); return super.send(m); }
        };
        addEventListener('keydown', (e) => { const { x, y } = document.querySelector('#board .cell.sel').dataset; window.yellow.push([`${x},${y}`, e.key]); }, true);
      });
      await me.reload();
      await dealt(me);
      // Both go along the same words, in letters that are never what's there.
      const [first, quote] = ['down', 'across'].map((dir) => full.words.find((w) => w.dir === dir));
      let n = 0;
      const next = (from) => String.fromCharCode(from + (n++ % 12));
      const type = async (page, from, k, ms) => { for (let i = 0; i < k; i++) { await page.keyboard.press(next(from)); await page.waitForTimeout(ms); } };
      for (const [press, theirs] of [[blank(me, 0, 0), first.cells[4]], [square(me, ...quote.cells[0]), quote.cells.at(-1)], [row(me, 0), full.words.at(-1).cells[5]]]) {
        await square(pal, ...theirs).click();
        await press.click();
        await Promise.all([type(me, 65, 25, 45), type(pal, 78, 20, 60)]);
      }
      await me.waitForTimeout(700);
      const { sent, yellow } = await me.evaluate(() => ({ sent: window.sent, yellow: window.yellow }));
      assert.equal(yellow.length, 75);
      assert.deepEqual(sent, yellow);
      // And both have the same board in the end.
      const all = (page) => page.locator('#board .cell .v').allTextContents().then((v) => v.join('|'));
      assert.equal(await all(me), await all(pal));
    }),

    t.test('a full-size one: every clue in view, and still while the quotation is typed', async () => {
      const full = sample(), quote = full.words.filter((w) => w.dir === 'across');
      const [me, pal] = await pair(full, { viewport: { width: 1280, height: 720 } });
      // In two columns, each clue's squares clear of the end of the list.
      const [list, last] = [await me.locator('#down').boundingBox(), await me.locator('#down li').evaluateAll((all) => Math.max(...all.map((li) => li.getBoundingClientRect().bottom)))];
      assert.ok(last <= list.y + list.height, `the last clue ends at ${last}, the list at ${list.y + list.height}`);

      // In a window too short for that, the list doesn't move for each letter,
      // nor for the room's answer to it.
      await pal.setViewportSize({ width: 1000, height: 560 });
      const [x, y] = quote[0].cells[0];
      await square(pal, x, y).click();
      const top = () => pal.evaluate(() => document.querySelector('.columns').scrollTop);
      const before = await top();
      for (const w of quote.slice(0, 4)) for (const [x, y] of w.cells) {
        await pal.keyboard.type(full.solution[y][x]);
        await says(me, await square(me, x, y).locator('.v').elementHandle(), full.solution[y][x]);
        await pal.waitForTimeout(40);
        assert.equal(await top(), before);
      }
      // Nor for each word gone through.
      for (let k = 0; k < 8; k++) {
        await pal.keyboard.press('Tab');
        assert.match(await label(pal), /^A word of the quotation/);
        assert.equal(await top(), before);
      }
    }),

    t.test('whoever comes late or comes back starts at the first gap', async () => {
      const wide = { viewport: { width: 1280, height: 800 } }, [me, pal] = await pair(puzzle, wide);
      assert.equal(await label(pal), 'Clue A: In favor of. Square 1 of 3, empty.');
      await me.keyboard.type('FO');
      const late = await (await me.context().browser().newContext({ reducedMotion: 'reduce', ...wide })).newPage();
      await late.addInitScript(() => localStorage.setItem('xw.name', '"Late"'));
      await late.goto(me.url());
      await dealt(late);
      assert.equal(await label(late), 'Clue A: In favor of. Square 3 of 3, empty.');
      await me.keyboard.type('R');
      // With that one full, at the next, and what they type is over nobody's letter.
      await late.reload();
      await dealt(late);
      assert.equal(await label(late), 'Clue B: Chatbot’s field. Square 1 of 2, empty.');
      await late.keyboard.type('X');
      const has = (page) => page.locator('#down li:nth-child(-n + 2) .blanks i').allTextContents().then((all) => all.map((v) => v || '.').join(''));
      assert.equal(await has(late), 'FORX.');
      // Paused as they come: once it goes on.
      await me.click('#timer');
      await late.reload();
      await late.waitForFunction(() => document.body.dataset.phase === 'paused');
      await me.click('#timer');
      await late.waitForFunction(() => document.body.dataset.phase === 'playing');
      assert.equal(await label(late), 'Clue B: Chatbot’s field. Square 2 of 2, empty.');
      await late.context().close();
    }),

    t.test('typing goes on through a dropped connection, and all of it is there once it’s back', async () => {
      const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      let up = true;
      const lines = new Set();
      await me.routeWebSocket(/./, (ws) => {
        if (!up) return ws.close();
        ws.connectToServer();
        lines.add(ws);
      });
      await me.reload();
      await dealt(me);
      const drop = async () => { up = false; for (const ws of lines) await ws.close(); lines.clear(); };
      const has = (page) => page.locator('#down li .blanks i').allTextContents().then((all) => all.map((v) => v || '.').join(''));
      // In the middle of an answer, with someone else typing meanwhile.
      await blank(me, 2, 0).click();
      await me.keyboard.type('IN');
      await pal.waitForFunction(() => document.querySelectorAll('#down li:nth-child(3) .blanks i')[1].textContent === 'N');
      await drop();
      await me.keyboard.type('TE');
      assert.match(await label(me), /^Clue C: .* Square 5 of 5, empty/);
      await blank(pal, 0, 0).click();
      await pal.keyboard.type('FO');
      assert.equal(await has(pal), 'FO...IN...........');
      up = true;
      await me.waitForFunction(() => document.querySelectorAll('#down li:nth-child(1) .blanks i')[1].textContent === 'O', null, { timeout: 15_000 });
      await pal.waitForFunction(() => document.querySelectorAll('#down li:nth-child(3) .blanks i')[3].textContent === 'E');
      assert.match(await label(me), /^Clue C: .* Square 5 of 5, empty/);
      await me.keyboard.type('R');
      await pal.waitForFunction(() => document.querySelectorAll('#down li:nth-child(3) .blanks i')[4].textContent === 'R');
      for (const page of [me, pal]) assert.equal(await has(page), 'FO...INTER........');
      // And of a word of the quotation.
      await square(me, 1, 1).click();
      await drop();
      await me.keyboard.type('X');
      up = true;
      await pal.waitForFunction(() => document.querySelector('#board .cell[data-x="1"][data-y="1"] .v').textContent === 'X', null, { timeout: 15_000 });
      assert.match(await label(me), /^A word of the quotation\. /);
    }),

    t.test('the last letter, wrong and then right', async () => {
      const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      await me.keyboard.type('FORAIINTERTHEMHIKX');
      assert.equal(await label(me), 'Clue E: Walk in the hills. Square 4 of 4, X.');
      await me.keyboard.type('E');
      await me.waitForFunction(() => document.body.hasAttribute('data-solved'));
    }),

    t.test('an answer of 40 letters is lit, like any other', async () => {
      const text = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMN'];
      const solution = [text.slice(0, 20), text.slice(20), [null, 'A', 'B', ...Array(17).fill(null)]];
      const words = acrosticWords(solution, [{ num: 'A', clue: 'Long', cells: text.map((_, i) => [i % 20, Math.floor(i / 20)]) }, { num: 'B', clue: 'Short', cells: [[1, 2], [2, 2]] }]);
      const [me] = await pair({ ...puzzle, w: 20, h: 3, solution, words }, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
      const errors = [];
      me.on('pageerror', (e) => errors.push(e.message));
      await dealt(me);
      await watchGlows(me);
      await me.evaluate(() => { window.hold = true; });
      await me.keyboard.type(text.join(''));
      assert.deepEqual(errors, []);
      assert.equal(await label(me), 'Clue B: Short. Square 1 of 2, empty.');
      assert.ok(await me.locator('#board .glows > *').count() >= 40);
    }),

    t.test('it all fits a phone, goes face down at a pause, and is replayed as it ends', async () => {
      const said = 'I think, therefore I am.';
      const [me, pal] = await pair({ ...puzzle, explanation: `“${said}” — Faith\n\nIt’s Latin.` }, { ...PHONE, reducedMotion: 'no-preference' });
      await me.waitForFunction(() => !document.body.hasAttribute('data-dealing'));
      const boxes = await me.evaluate(() => ['#board', '.acrostic', '.cluebar', '#kbd'].map((q) => {
        const { top, bottom, left, right } = document.querySelector(q).getBoundingClientRect();
        return { top, bottom, left, right };
      }));
      boxes.forEach(({ top, bottom, left, right }, i) => {
        assert.ok(left >= 0 && right <= 390 && bottom <= 844, `${i} is on the screen`);
        if (i) assert.ok(top >= boxes[i - 1].bottom - 1, `${i} is under the last`);
      });

      // The keys have one to turn between the clue and the quotation.
      await me.locator('#mode-key', { hasText: 'Quote' }).tap();
      assert.match(await label(me), /^A word of the quotation/);
      await me.locator('#mode-key', { hasText: 'Clue' }).tap();
      assert.match(await label(me), /^Clue A/);

      await me.keyboard.type('FOR');
      assert.ok(await letters(me));
      // Once they're all there: one that gets to the room after the pause is dropped.
      await dealt(pal);
      await pal.waitForFunction(() => [...document.querySelectorAll('#board .cell .v')].filter((v) => v.textContent).length === 3);
      await pal.click('#timer');
      await me.waitForFunction(() => document.body.dataset.phase === 'paused' && !document.querySelector('.turning, .turning-down'));
      assert.equal(await letters(me), 0, 'letters show while it’s paused');
      await pal.click('#timer');
      await me.waitForFunction(() => document.body.dataset.phase === 'playing' && !document.querySelector('.turning, .turning-up'));

      for (const w of answers.slice(1)) await me.keyboard.type(w.cells.map(solution).join(''));
      // The row empties for the replay, and has its letters back after it.
      for (const shown of ['', 'FAITH']) {
        await me.waitForFunction((shown) => [...document.querySelectorAll('.acrostic .v')].map((v) => v.textContent).join('') === shown, shown, { polling: 'raf' });
      }
      await me.waitForFunction(() => !document.querySelector('.covered'));
      // Left to itself, the finale goes, and leaves nothing on the row.
      await me.locator('#finale canvas').waitFor({ state: 'detached' });
      assert.equal(await me.evaluate(() => document.querySelector('.acrostic').getAnimations({ subtree: true }).length), 0);
      assert.equal(await me.locator('.acrostic .cell[style*="--own:"]').count(), 5);
      // The quotation heads the results, whole again, over what else there is to say.
      assert.equal(await me.locator('#done-quote-text .sr-only').textContent(), `“${said}”`);
      assert.equal(await me.locator('#done-quote-text > [aria-hidden]').textContent(), `“${said}”`);
      assert.equal(await me.locator('#done-quote-source > [aria-hidden]').textContent(), 'Faith');
      assert.equal(await me.locator('#done-quote i.in').count(), 18 + 5);
      assert.equal(await me.locator('#done-note-text').textContent(), 'It’s Latin.');
    }),

    t.test('badges are for what only an acrostic has, and light their squares on the board and in the row, and their words in the quotation', async () => {
      const puzzle = sample(), acrostic = puzzle.words.at(-1), inRow = new Set(acrostic.cells.map(String));
      const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      await row(me, 0).click();
      await me.keyboard.type(acrostic.cells.map(([x, y]) => puzzle.solution[y][x]).join(''));
      await pal.waitForFunction((n) => [...document.querySelectorAll('.acrostic .v')].filter((v) => v.textContent).length === n, inRow.size);
      // The rest by reading it, from the first square there's nothing in: typing
      // goes on past what's there.
      const rest = puzzle.words.filter((w) => w.dir === 'across').flatMap((w) => w.cells).filter((q) => !inRow.has(String(q)));
      await square(pal, ...rest[0]).click();
      await pal.keyboard.type(rest.map(([x, y]) => puzzle.solution[y][x]).join(''));

      await me.locator('.stamp').nth(1).waitFor();
      assert.deepEqual((await me.locator('.stamp').allTextContents()).sort(), ['Byline', 'Read ahead']);
      // The one color on the page then: the clues' squares let go of theirs.
      const tint = () => me.locator('#down .blanks i').first().evaluate((e) => getComputedStyle(e).backgroundColor);
      const own = await tint();
      const lit = () => me.evaluate(() => ['#board .cell.on', '.acrostic .cell.on'].map((q) => document.querySelectorAll(q).length));
      await me.locator('.stamp', { hasText: 'Byline' }).click();
      assert.equal(await me.locator('#badgebar').textContent(), 'Got 19 letters of the acrostic with nothing filled in');
      assert.deepEqual(await lit(), [19, 19]);
      assert.notEqual(await tint(), own);
      // The source is lit, and of the quotation, only words that are lit whole:
      // here its first.
      const words = () => me.locator('#done-quote.spot i.on').allTextContents().then((all) => all.join(''));
      assert.equal(await words(), 'ItMarkTwainRoughingIt');
      await me.locator('.stamp', { hasText: 'Read ahead' }).click();
      assert.match(await me.locator('#badgebar').textContent(), /^Read \d+ words ahead of the clues with \d+ of \d+ letters filled in$/);
      assert.match(await words(), /^[A-Za-z]{15,}$/);
      await me.keyboard.press('Escape');
      assert.equal(await words(), '');
      // Each has a mark of its own on the page.
      assert.ok(await me.evaluate(() => [...document.querySelectorAll('.stamp use, #badgebar use')].every((u) => document.querySelector(u.getAttribute('href')))));
    }),
  ]);
});
