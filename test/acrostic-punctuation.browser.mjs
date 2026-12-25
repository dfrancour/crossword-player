// An acrostic's punctuation in a real browser: what the page gets and shows of
// it, before the start, during play, at a pause and once it's solved. Where it
// goes is acrostic-punctuation.test.mjs's. Part of `npm run test:board`
// (board.browser.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { long } from './acrostics.mjs';
import { boards, dealt, open, phase, square } from './boards.mjs';

const SAID = '“Don’t go,” she said—and I didn’t. We sat, the two of us, till the last bus had gone; then we walked.';
const PHONE = { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true };
const label = (page) => page.locator('#entry').getAttribute('aria-label');
// The marks that can be seen, by their square.
const seen = (page) => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('#board .cell.block')]
  .map((el) => [`${el.dataset.x},${el.dataset.y}`, [...el.querySelectorAll('.p')].filter((p) => p.checkVisibility({ visibilityProperty: true, opacityProperty: true })).map((p) => p.textContent).join(' ')])
  .filter(([, signs]) => signs)));

test('an acrostic’s punctuation in a browser', { timeout: 120_000 }, async (t) => {
  const { w, pair } = await boards(t);
  // DON#T#GO#SHE, #SAID#AND#I#D and so on, 12 across.
  const puzzle = long(12, SAID, 6), cells = puzzle.solution.flatMap((row, y) => row.flatMap((v, x) => (v ? [[x, y, v]] : [])));
  const shown = { '3,0': '’', '8,0': ',”', '5,1': '—' };
  const has = (all, some) => { for (const [k, v] of Object.entries(some)) assert.equal(all[k], v, k); };

  await t.test('it’s there from the start, and nothing before it or at a pause', async () => {
    // Everything that reaches the page, until it's solved.
    const came = [];
    const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } }, async (page) => {
      assert.deepEqual(await seen(page), {}, 'in the lobby');
      page.on('response', async (r) => { if (r.url().includes('/api/')) came.push(await r.text().catch(() => '')); });
      page.on('websocket', (ws) => ws.on('framereceived', (f) => came.push(String(f.payload))));
      // Again, to hear it all.
      await page.reload();
      await phase(page, 'lobby');
    });
    const at = await seen(me);
    has(at, shown);
    assert.deepEqual(await seen(pal), at);

    // DON'T is one word, lit on both sides of its apostrophe, and typed over it.
    const DONT = 'A word of the quotation, apostrophe after square 3.';
    const lit = () => me.locator('#board .cell:is(.word, .sel)').evaluateAll((els) => els.map((el) => `${el.dataset.x},${el.dataset.y}`));
    await square(me, 0, 0).click();
    assert.equal(await label(me), `${DONT} Square 1 of 4, empty.`);
    assert.deepEqual(await lit(), ['0,0', '1,0', '2,0', '4,0']);
    await square(me, 4, 0).click();
    assert.deepEqual(await lit(), ['0,0', '1,0', '2,0', '4,0'], 'from the T too');
    await square(me, 0, 0).click();
    await me.keyboard.type('don');
    assert.equal(await label(me), `${DONT} Square 4 of 4, empty.`);
    await me.keyboard.type('t');
    assert.equal(await label(me), 'A word of the quotation, comma, close quote after. Square 1 of 2, empty.');
    await me.keyboard.press('Backspace');
    assert.equal(await label(me), `${DONT} Square 4 of 4, empty.`);
    await me.keyboard.type('t');
    assert.equal(await square(me, 3, 0).getAttribute('aria-label'), 'apostrophe');

    // A black square is as it was to press, and Pal's outline goes round all of DON'T.
    const was = await label(me);
    await square(me, 3, 0).click();
    assert.equal(await label(me), was);
    await square(pal, 4, 0).click();
    await me.waitForFunction(() => {
      const boxes = document.querySelectorAll('#board .pword:not(.gone)');
      const [from, to] = [0, 4].map((x) => document.querySelector(`.cell[data-x="${x}"][data-y="0"]`).getBoundingClientRect());
      return boxes.length === 1 && Math.abs(boxes[0].getBoundingClientRect().width - (to.right - from.left)) < 4;
    });
    if (process.env.SHOT) await me.screenshot({ path: process.env.SHOT });

    await me.click('#timer');
    await phase(me, 'paused');
    assert.deepEqual(await seen(me), {}, 'at a pause');
    await me.click('#timer');
    await phase(me, 'playing');
    assert.deepEqual(await seen(me), at);

    const html = await me.content();
    assert.ok(came.length > 5 && came.some((m) => m.includes('"punctuation"')));
    for (const text of [...came, html]) assert.doesNotMatch(text, /Don.?t go|she said|walked/i);

    // Solved, it's all still there, and the quotation is as it was written.
    await square(me, cells[4][0], cells[4][1]).click();
    await me.keyboard.type(cells.slice(4).map(([, , v]) => v).join('').toLowerCase());
    await me.waitForFunction(() => document.body.hasAttribute('data-solved'));
    await me.locator('#done-quote').waitFor();
    assert.deepEqual(await seen(me), at);
    assert.equal(await me.locator('#done-quote-text .sr-only').textContent(), `“${SAID}”`);
    assert.equal(await me.locator('#done-quote-text [aria-hidden]').textContent(), `“${SAID}”`);
  });

  await t.test('marks sit on the letters’ line, inside their squares, at any size', async () => {
    for (const screen of [PHONE, { viewport: { width: 1440, height: 860 } }]) {
      const [me] = await pair(puzzle, screen);
      await dealt(me);
      await square(me, 0, 0).click();
      await me.keyboard.type('dont');
      const off = await me.evaluate(async () => {
        await document.fonts.ready;
        // Where the line is: an empty inline block stands on it.
        const line = (el) => { const i = document.createElement('i'); i.style.cssText = 'display:inline-block'; const s = document.createElement('span'); s.append(...el.childNodes, i); el.append(s); return i.getBoundingClientRect().bottom; };
        const cell = (x) => document.querySelector(`#board .cell[data-x="${x}"][data-y="0"]`);
        const out = [...document.querySelectorAll('#board .p')].flatMap((p) => {
          const r = document.createRange(), c = p.parentElement.getBoundingClientRect();
          r.selectNodeContents(p);
          const b = r.getBoundingClientRect();
          return b.left < c.left - 0.5 || b.right > c.right + 0.5 ? [p.textContent] : [];
        });
        const size = (el) => parseFloat(getComputedStyle(el).fontSize) / cell(3).clientWidth;
        return { size: size(cell(3).querySelector('.p')), line: Math.abs(line(cell(2).querySelector('.v')) - line(cell(3).querySelector('.p'))), out };
      });
      assert.ok(off.size > 0.6 && off.size < 0.7, `${off.size} of its square`);
      assert.ok(off.line < 0.6, `${off.line} px off the line`);
      assert.deepEqual(off.out, [], 'over the edge');
    }
  });

  await t.test('none for a quotation that isn’t the grid’s, or in a crossword', async () => {
    const other = { ...puzzle, explanation: puzzle.explanation.replace('walked', 'waited') };
    for (const p of [other, open(5)]) {
      const [me] = await pair(p, PHONE);
      assert.equal(await me.locator('#board .p, #board .block[aria-label]').count(), 0);
      const sent = await (await fetch(`${w.base}/api/room/${me.url().split('/').pop()}`)).text();
      assert.doesNotMatch(sent, /punctuation|waited/);
    }
  });
});
