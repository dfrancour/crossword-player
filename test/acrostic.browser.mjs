// An acrostic in a real browser, by two players: one square shown in three
// places, moving between them, what others see of it, and that a pause, the
// lobby and the replay treat all three as they do the board. The rules of
// moving are nav.test.mjs's. Part of `npm run test:board` (board.browser.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrosticWords } from '../core/acrostic.mjs';
import { acrostic, sample } from './acrostics.mjs';
import { boards, dealt, square } from './boards.mjs';

const PHONE = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const row = (page, k) => page.locator('#acrostic .cell').nth(k);
const blank = (page, clue, k) => page.locator(`#down li:nth-child(${clue + 1}) .blanks i`).nth(k);
const label = (page) => page.locator('#entry').getAttribute('aria-label');
// The letters that can be seen: on the board, by the clues, in the row and in the quotation.
const letters = (page) => page.evaluate(() => [...document.querySelectorAll('.cell .v, .blanks i, .passage i, .done-quote i, .acrostic .n')]
  .filter((e) => e.textContent && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && !/, 0\)$|^transparent$/.test(getComputedStyle(e).color)).length);
const says = (page, el, text) => page.waitForFunction(([el, text]) => el.textContent === text, [el, text]);

test('an acrostic in a browser', { timeout: 120_000 }, async (t) => {
  const { pair } = await boards(t);
  const puzzle = acrostic(), answers = puzzle.words.filter((w) => w.dir === 'down');
  const solution = ([x, y]) => puzzle.solution[y][x];

  await t.test('a letter shows on the board, by its clue and in the row, for everyone', async () => {
    const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } }, async (page) => {
      assert.equal(await letters(page), 0, 'letters show in the lobby');
    });
    assert.equal(await me.locator('#byline').textContent(), 'Me · 18 letters');
    assert.equal(await me.locator('#across').isVisible(), false);
    assert.equal(await label(me), 'Clue A: In favor of. Square 1 of 3, empty.');

    await me.keyboard.type('FO');
    const [x, y] = answers[0].cells[0];
    for (const page of [me, pal]) {
      for (const at of [square(page, x, y).locator('.v'), blank(page, 0, 0), row(page, 0).locator('.v')]) await says(page, await at.elementHandle(), 'F');
    }
    // Pal sees each of its squares outlined: no two are side by side here.
    await pal.waitForFunction(() => document.querySelectorAll('#board .pword').length === 2);

    // Space turns to the quotation, and pressing a clue's square goes there.
    await me.keyboard.press('Space');
    assert.equal(await label(me), 'A word of the quotation. Square 8 of 9, empty.');
    // The quotation is running text too, whole words, and a square of it is pressed.
    assert.deepEqual(await me.locator('.passage > span').evaluateAll((all) => all.map((e) => [e.childElementCount, e.className])), [[1, ''], [5, ''], [9, 'on'], [1, ''], [2, '']]);
    await me.locator('.passage > span').nth(1).locator('i').nth(2).click();
    assert.equal(await label(me), 'A word of the quotation. Square 3 of 5, empty.');
    await blank(me, 2, 3).click();
    assert.equal(await label(me), 'Clue C: Bury. Square 4 of 5, empty.');
    // Pressed again, there or over the board, it's still that clue: a player may
    // press the square that typing has already brought them to.
    for (const again of [blank(me, 2, 3), me.locator('#cluebar .blanks i').nth(3)]) {
      await again.click();
      assert.equal(await label(me), 'Clue C: Bury. Square 4 of 5, empty.');
    }

    // Along the row, and once it's full, on to the first clue with a gap; from
    // there to the next, where typing all of it steps over the letter it had.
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
    await me.keyboard.type('AI');
    assert.equal(await label(me), 'Clue C: Bury. Square 2 of 5, empty.');
    assert.equal(await me.locator('#acrostic .v').allTextContents().then((v) => v.join('')), 'FAITH');
    // The same press again turns to the square's answer.
    await row(me, 1).click();
    await row(me, 1).click();
    assert.equal(await label(me), 'Clue B: Chatbot’s field. Square 1 of 2, A.');

    // A message names a clue by its letter.
    await pal.click('#chat-btn');
    await pal.fill('#chat-input', 'clue D? not D');
    await pal.keyboard.press('Enter');
    await me.click('#chat-btn');
    await me.locator('#chat-log .ref', { hasText: 'clue D' }).click();
    assert.match(await label(me), /^Clue D: Those people\. /);
    assert.equal(await me.locator('#chat-log .ref').count(), 1);
  });

  await t.test('typing: what’s there already, a mistake, and what someone else fills', async () => {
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
    const [, , inter, them, hike] = answers;
    for (const c of [inter.cells[0], inter.cells[1], inter.cells[4]]) await put(c);
    // Chosen, the player is on its first gap, and may type all of it: what's
    // there lights up, by the clue too, and nothing goes on into the next.
    await me.locator('#down li:nth-child(3) > span').click({ position: { x: 5, y: 5 } });
    assert.match(await label(me), /^Clue C: Bury\. Square 3 of 5, empty/);
    await me.waitForTimeout(900); // what has just come in washes
    const lit = () => me.locator('#board .glows').evaluate((e) => e.childElementCount);
    assert.equal(await lit(), 0);
    await me.keyboard.type('I');
    assert.equal(await lit(), 1);
    assert.equal(await me.locator('.passage i').evaluateAll((all) => all.filter((e) => e.getAnimations().length).length), 1);
    await me.keyboard.type('NTER');
    assert.deepEqual([await on(me, 2), await on(me, 3)], ['INTER', '....']);
    // Its squares stay lit on the board, in the quotation too, with the player
    // on the next: over the one that fills it, those of the R stepped over last.
    assert.match(await label(me), /^Clue D/);
    await me.waitForTimeout(1000);
    assert.equal(await lit(), 5);
    assert.equal(await me.locator('.passage i').evaluateAll((all) => all.filter((e) => e.getAnimations().length).length), 5);
    await me.waitForTimeout(700);
    assert.equal(await lit(), 0);

    // Backspace takes back what was typed, and no more: the R was there. What's
    // emptied while the answer is still lit goes dark, on the board and in the
    // quotation.
    await me.keyboard.press('Backspace');
    await me.keyboard.press('Backspace');
    const [x, y] = inter.cells[3];
    const over = () => me.locator('#board .glows').evaluate((e, [x, y]) => [...e.children].filter((s) => s.style.getPropertyValue('--x') === `${x}` && s.style.getPropertyValue('--y') === `${y}` && s.getAnimations().length).length, [x, y]);
    await me.keyboard.type('ER');
    assert.ok(await over());
    await me.keyboard.press('Backspace');
    await me.keyboard.press('Backspace');
    assert.equal(await on(me, 2), 'INT.R');
    assert.ok(await lit());
    assert.equal(await over(), 0);
    assert.equal(await me.locator('.passage i').evaluateAll((all) => all.filter((e) => !e.textContent && e.getAnimations().length).length), 0);
    for (let n = 0; n < 3; n++) await me.keyboard.press('Backspace');
    assert.equal(await on(me, 2), 'IN..R');
    // By Tab, or the arrows over the board, it's the same as by the clue.
    await me.locator('#down li:nth-child(2) > span').click({ position: { x: 5, y: 5 } });
    await me.keyboard.press('Tab');
    await me.keyboard.type('INT');
    assert.equal(await on(me, 2), 'INT.R');
    await me.keyboard.press('Backspace');
    await me.click('#prev-clue');
    await me.click('#next-clue');
    await me.keyboard.type('INTER');
    assert.deepEqual([await on(me, 2), await on(me, 3)], ['INTER', '....']);

    // A mistake pressed is typed over, and so is what follows it, square by square.
    await put(them.cells[0], 'T'); await put(them.cells[1], 'X'); await put(them.cells[2], 'Y');
    await square(me, ...them.cells[1]).click();
    if (!/^Clue/.test(await label(me))) await me.keyboard.press('Space');
    await me.keyboard.type('HEM');
    assert.equal(await on(me, 3), 'THEM');

    // Someone else fills the last square first: the next letter isn't put over it.
    await blank(me, 4, 0).click();
    await me.keyboard.type('HIK');
    await put(hike.cells[3]);
    await me.keyboard.type('EF');
    assert.deepEqual([await on(me, 4), await on(me, 0)], ['HIKE', 'F..']);

    // Stopped as soon as it's full, and then all of the next, which has its T: a
    // partner finishes the first while the player waits.
    for (const c of inter.cells.slice(2, 5)) { await square(me, ...c).click(); if (!/^Clue/.test(await label(me))) await me.keyboard.press('Space'); await me.keyboard.press('Delete'); }
    for (const c of them.cells.slice(1)) { await square(me, ...c).click(); if (!/^Clue/.test(await label(me))) await me.keyboard.press('Space'); await me.keyboard.press('Delete'); }
    assert.deepEqual([await on(me, 2), await on(me, 3)], ['IN...', 'T...']);
    await blank(me, 2, 2).click();
    await me.keyboard.type('T');
    await put(inter.cells[3]); await put(inter.cells[4]);
    await me.keyboard.type('THEM');
    assert.deepEqual([await on(me, 2), await on(me, 3)], ['INTER', 'THEM']);

    // The room is told which way each letter was typed: one that goes on from the
    // acrostic, full, to a clue is that clue's.
    await blank(me, 0, 0).click();
    await me.keyboard.press('Delete');
    await row(me, 0).click();
    if (!/^The acrostic/.test(await label(me))) await row(me, 0).click();
    await put(answers[1].cells[0]);
    await me.evaluate(() => { window.sent.length = 0; });
    await me.keyboard.type('FO');
    const ways = await me.evaluate(() => window.sent.filter((m) => m.cells?.length).map((m) => [m.cells[0].v ?? m.cells[0][2], m.dir]));
    assert.deepEqual(ways, [['F', 'acrostic'], ['O', 'down']]);
  });

  await t.test('a full-size one: every clue in view, and still while the quotation is typed', async () => {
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
    await pal.keyboard.press('Space');
    const top = () => pal.evaluate(() => document.querySelector('#down').scrollTop);
    const before = await top();
    for (const w of quote.slice(0, 4)) for (const [x, y] of w.cells) {
      await pal.keyboard.type(full.solution[y][x]);
      await says(me, await square(me, x, y).locator('.v').elementHandle(), full.solution[y][x]);
      await pal.waitForTimeout(40);
      assert.equal(await top(), before);
    }
  });

  await t.test('where a player starts, their own Check, and the last letter', async () => {
    const wide = { viewport: { width: 1280, height: 800 } };
    const [me, pal] = await pair(puzzle, wide);
    const on = (page, k) => page.locator(`#down li:nth-child(${k + 1}) .blanks i`).allTextContents().then((all) => all.map((v) => v || '.').join(''));
    const choose = (page, k) => page.locator(`#down li:nth-child(${k + 1}) > span`).click({ position: { x: 5, y: 5 } });
    const seen = (page, k, text) => page.waitForFunction(([k, text]) => [...document.querySelectorAll(`#down li:nth-child(${k + 1}) .blanks i`)].map((e) => e.textContent || '.').join('') === text, [k, text]);
    // Someone else types in the first answer before the player's first key.
    await pal.keyboard.type('FO');
    await seen(me, 0, 'FO.');
    const late = await (await me.context().browser().newContext({ reducedMotion: 'reduce', ...wide })).newPage();
    await late.addInitScript(() => localStorage.setItem('xw.name', '"Late"'));
    await late.goto(me.url());
    await dealt(late);
    assert.equal(await label(late), 'Clue A: In favor of. Square 3 of 3, empty.');
    await me.keyboard.type('R');
    assert.deepEqual([await on(me, 0), await on(me, 1)], ['FOR', '..']);
    // Whoever has come since, or comes back, may type the answer they find from its start.
    await pal.keyboard.press('Backspace');
    await seen(late, 0, 'F.R');
    await late.reload();
    await dealt(late);
    assert.equal(await label(late), 'Clue A: In favor of. Square 2 of 3, empty.');
    await late.keyboard.type('FOR');
    assert.deepEqual([await on(late, 0), await on(late, 1)], ['FOR', '..']);
    // With that one full, they come to the next with a gap.
    await late.reload();
    await dealt(late);
    assert.equal(await label(late), 'Clue B: Chatbot’s field. Square 1 of 2, empty.');
    await late.context().close();

    // A Check goes to the first square it marks in the player's word, but only
    // for whoever asked.
    await choose(pal, 2);
    await pal.keyboard.type('IX');
    await seen(me, 2, 'IX...');
    await choose(me, 2);
    assert.match(await label(me), /Square 3 of 5/);
    await me.click('.help-menu > button, [data-menu="help-menu"]');
    await me.locator('[name="scope"][value="word"]').check({ force: true });
    await me.click('#check-btn');
    await me.waitForFunction(() => /Square 2 of 5/.test(document.querySelector('#entry').getAttribute('aria-label')));
    assert.match(await label(pal), /Square 3 of 5/);
    await me.keyboard.press('Escape');
    await me.keyboard.type('INTER');
    assert.deepEqual([await on(me, 2), await on(me, 3)], ['INTER', '....']);

    // The last letter, wrong and then right.
    await choose(me, 1);
    await me.keyboard.type('AITHEMHIKX');
    assert.equal(await on(me, 4), 'HIKX');
    await me.keyboard.type('E');
    await me.waitForFunction(() => document.body.hasAttribute('data-solved'));
  });

  await t.test('an answer of 40 letters is typed, and lit, like any other', async () => {
    const text = [...'ABCDEFGHIJKLMNOPQRSTUVWXYZABCDEFGHIJKLMN'];
    const solution = [text.slice(0, 20), text.slice(20), [null, 'A', 'B', ...Array(17).fill(null)]];
    const words = acrosticWords(solution, [{ num: 'A', clue: 'Long', cells: text.map((_, i) => [i % 20, Math.floor(i / 20)]) }, { num: 'B', clue: 'Short', cells: [[1, 2], [2, 2]] }]);
    const [me] = await pair({ ...puzzle, w: 20, h: 3, solution, words }, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    const errors = [];
    me.on('pageerror', (e) => errors.push(e.message));
    await dealt(me);
    await me.keyboard.type(text.join(''));
    assert.deepEqual(errors, []);
    assert.equal(await label(me), 'Clue B: Short. Square 1 of 2, empty.');
    assert.ok(await me.locator('#board .glows > *').count() >= 40);
  });

  await t.test('it all fits a phone, goes face down at a pause, and is replayed as it ends', async () => {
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
    assert.equal(await me.locator('.acrostic .cell.owned').count(), 5);
    // The quotation heads the results, whole again, over what else there is to say.
    assert.equal(await me.locator('#done-quote-text .sr-only').textContent(), `“${said}”`);
    assert.equal(await me.locator('#done-quote-text > [aria-hidden]').textContent(), `“${said}”`);
    assert.equal(await me.locator('#done-quote-source > [aria-hidden]').textContent(), 'Faith');
    assert.equal(await me.locator('#done-quote i.in').count(), 18 + 5);
    assert.equal(await me.locator('#done-note-text').textContent(), 'It’s Latin.');
  });

  await t.test('badges are for what only an acrostic has, and light their squares on the board and in the row, and their words in the quotation', async () => {
    const puzzle = sample(), acrostic = puzzle.words.at(-1), inRow = new Set(acrostic.cells.map(String));
    const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
    await row(me, 0).click();
    await me.keyboard.type(acrostic.cells.map(([x, y]) => puzzle.solution[y][x]).join(''));
    await pal.waitForFunction((n) => [...document.querySelectorAll('.acrostic .v')].filter((v) => v.textContent).length === n, inRow.size);
    // The rest by reading it, from the first square there's nothing in: typing
    // goes on past what's there.
    const rest = puzzle.words.filter((w) => w.dir === 'across').flatMap((w) => w.cells).filter((q) => !inRow.has(String(q)));
    await square(pal, ...rest[0]).click();
    if (/^Clue/.test(await label(pal))) await pal.keyboard.press('Space');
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
  });
});
