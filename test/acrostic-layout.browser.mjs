// Where an acrostic's parts go in a real browser, window by window: the clues
// and the whole quotation beside the board, or the quotation in the bar over
// it, and what others' letters and outlines do there. How it's played is in
// acrostic.browser.mjs. Part of `npm run test:board`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrostic, long, sample } from './acrostics.mjs';
import { boards, dealt, square } from './boards.mjs';

const label = (page) => page.locator('#entry').getAttribute('aria-label');
const press = (page, [x, y]) => square(page, x, y).click();
const words = (puzzle, dir) => puzzle.words.filter((w) => w.dir === dir);
// The player on a square, going along the quotation.
async function read(page, at) {
  await press(page, at);
  if (/^Clue/.test(await label(page))) await page.keyboard.press('Space');
  assert.match(await label(page), /^A word of the quotation/);
}
const where = (page) => page.evaluate(() => document.querySelector('.passage')?.closest('#clues, #cluebar')?.id ?? null);
const box = (page, q) => page.locator(q).evaluate((e) => { const { top, bottom, left, right } = e.getBoundingClientRect(); return { top, bottom, left, right }; });
// What washes or lands in someone's color, by the letter it's on.
const inking = (page, q) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getAnimations().length && e.style.getPropertyValue('--pc')).map((e) => [e.textContent, e.style.getPropertyValue('--pc')]), q);

test('an acrostic’s parts, window by window', { timeout: 120_000 }, async (t) => {
  const { b, pair } = await boards(t);

  await t.test('beside the board: every clue, and the whole quotation under them', async () => {
    const puzzle = sample(), solution = ([x, y]) => puzzle.solution[y][x], quote = words(puzzle, 'across'), answers = words(puzzle, 'down');
    const [me, pal] = await pair(puzzle, { viewport: { width: 1440, height: 860 }, reducedMotion: 'no-preference' });
    await dealt(me);
    assert.equal(await where(me), 'clues');
    // Both whole, nothing scrolls, and no hole under a clue where the other column has one that wraps.
    const layout = () => me.evaluate(() => {
      const view = document.querySelector('.columns'), r = (e) => e.getBoundingClientRect();
      const lis = [...document.querySelectorAll('#down li')], left = Math.min(...lis.map((li) => r(li).left));
      const holes = [true, false].flatMap((first) => { const col = lis.filter((li) => (r(li).left === left) === first); return col.slice(1).map((li, k) => r(li).top - r(col[k].querySelector('.blanks')).bottom); });
      return { scrolls: view.scrollHeight > view.clientHeight, end: Math.max(...lis.map((li) => r(li).bottom)), columns: new Set(lis.map((li) => r(li).left)).size, hole: Math.max(...holes.map(Math.abs)), size: parseFloat(getComputedStyle(lis[0]).fontSize) };
    });
    const wide = await layout();
    assert.equal(wide.scrolls, false);
    assert.equal(wide.columns, 2);
    assert.ok(wide.hole < 8, `a gap of ${wide.hole}px in a column`);
    const text = await box(me, '.passage');
    assert.ok(text.top >= wide.end && text.bottom <= 860, 'the quotation is under the clues, all on the screen');
    assert.equal(await me.locator('.passage').evaluate((e) => e.scrollHeight <= e.clientHeight + 1), true);

    // Whichever way the player goes, the bar has their square's clue and its squares.
    const bar = () => me.locator('#cluebar').evaluate((e) => [e.querySelector('.num').textContent, e.classList.contains('cross'), [...e.querySelectorAll('.blanks i')].findIndex((i) => i.classList.contains('sel'))]);
    await press(me, answers[2].cells[3]);
    assert.deepEqual(await bar(), ['C', false, 3]);
    await me.keyboard.press('Space');
    assert.match(await label(me), /^A word of the quotation/);
    assert.deepEqual(await bar(), ['C', true, 3]);
    assert.equal(await where(me), 'clues');
    await me.locator('#acrostic .cell').nth(4).click();
    assert.deepEqual(await bar(), ['E', true, 0]);
    // Pressed there, it's that clue. Pressed in the quotation, it's the
    // quotation; pressed again, nothing.
    await me.locator('#cluebar .blanks i').nth(1).click();
    assert.match(await label(me), /^Clue E: .* Square 2 of/);
    const at = me.locator('.passage > span').nth(5).locator('i').nth(2);
    for (let i = 0; i < 2; i++) {
      await at.click();
      assert.match(await label(me), /^A word of the quotation\. Square 3 of 3, empty\./);
    }

    // A letter typed into an answer washes where it lands in the quotation, in
    // its player's color. Along the quotation, it's where they're looking.
    const mine = await me.evaluate(() => document.querySelector('#players [data-rename]').style.getPropertyValue('--pc'));
    await press(me, answers[2].cells[0]);
    if (!/^Clue/.test(await label(me))) await me.keyboard.press('Space');
    await me.keyboard.type(solution(answers[2].cells[0]));
    assert.deepEqual(await inking(me, '.passage i'), [[solution(answers[2].cells[0]), mine]]);
    assert.deepEqual(await inking(me, '#down .blanks i, #cluebar .blanks i'), []);
    await read(me, quote[8].cells[0]);
    await me.waitForTimeout(1000);
    await me.keyboard.type(solution(quote[8].cells[0]));
    assert.deepEqual(await inking(me, '.passage i'), []);
    // A partner's lands by its clue as well.
    await press(pal, answers[6].cells[2]);
    await pal.keyboard.type(solution(answers[6].cells[2]));
    await me.waitForFunction(() => document.querySelectorAll('#down li:nth-child(7) .blanks i')[2].getAnimations().length > 0);
    const [[letter, theirs]] = await inking(me, '#down .blanks i');
    assert.equal(letter, solution(answers[6].cells[2]));
    assert.notEqual(theirs, mine);
    assert.deepEqual(await inking(me, '.passage i'), [[letter, theirs]]);

    // The chat takes the panel's lower part: the quotation goes to the bar while
    // the player is going along it, and comes back with the room.
    await me.click('#chat-btn');
    await me.waitForFunction(() => document.querySelector('#cluebar .passage'));
    await me.click('#chat-sheet .close');
    await me.waitForFunction(() => document.querySelector('#clues > .passage'));

    // Face down, none of it can be read.
    await me.click('#timer');
    await me.waitForFunction(() => document.body.dataset.phase === 'paused');
    assert.equal(await where(me), 'clues');
    assert.equal(await me.locator('.passage i').evaluateAll((all) => all.filter((e) => e.checkVisibility({ visibilityProperty: true })).length), 0);
    await me.click('#timer');
    await dealt(me);
    await me.waitForFunction(() => document.querySelector('.passage i').checkVisibility({ visibilityProperty: true }));

    // The type is larger in a larger window.
    await me.setViewportSize({ width: 2560, height: 1300 });
    await me.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('#down li')).fontSize) > 20);
    const big = await layout();
    assert.equal(big.scrolls, false);
    assert.ok(big.size > 1.3 * wide.size);
    // In narrow columns each answer's squares are still on one line.
    await me.setViewportSize({ width: 1600, height: 1100 });
    await me.waitForFunction(() => document.querySelector('.columns').clientWidth < 600);
    await me.waitForTimeout(100);
    assert.equal((await layout()).columns, 2);
    assert.equal(await me.evaluate(() => [...document.querySelectorAll('#down .blanks')].filter((e) => e.lastChild.offsetTop > e.firstChild.offsetTop).length), 0);
    // And in a small one the quotation is in the bar.
    await me.setViewportSize({ width: 1280, height: 720 });
    await me.waitForFunction(() => document.querySelector('#cluebar .passage'));
  });

  await t.test('a clue in full view stays where it is when it’s pressed', async () => {
    const [me] = await pair(long(), { viewport: { width: 1280, height: 720 } });
    await dealt(me);
    // One that ends just over where the list fades out.
    const k = await me.evaluate(() => {
      const view = document.querySelector('.columns'), end = () => view.getBoundingClientRect().bottom - 30;
      const all = [...document.querySelectorAll('#down li')], bottom = (li) => li.getBoundingClientRect().bottom;
      const k = all.findIndex((li) => bottom(li) > end());
      view.scrollTop += bottom(all[k]) - end();
      return k;
    });
    const at = () => me.locator('.columns').evaluate((e) => e.scrollTop), was = await at();
    assert.ok(was > 0);
    await me.locator('#down li').nth(k).click({ position: { x: 60, y: 10 } });
    assert.match(await label(me), new RegExp(`^Clue ${String.fromCharCode(65 + k)}: `));
    assert.equal(await at(), was);
  });

  await t.test('in the bar it has the room there is, in whole lines, and nothing else moves', async () => {
    const puzzle = sample(), quote = words(puzzle, 'across');
    const [me] = await pair(puzzle, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
    await dealt(me);
    const fixed = () => Promise.all(['#board', '.acrostic', '#kbd'].map((q) => box(me, q)));
    const was = await fixed(), short = await box(me, '.cluebar');
    await read(me, quote[20].cells[0]);
    assert.deepEqual(await fixed(), was);
    const tall = await box(me, '.cluebar');
    assert.equal(tall.bottom, short.bottom);
    assert.ok(tall.top < short.top && tall.top > was[1].bottom, `from ${short.top} to ${tall.top}, under ${was[1].bottom}`);
    // All of this one fits.
    assert.equal(await me.locator('.passage').evaluate((e) => e.scrollHeight - e.clientHeight), 0);
    await me.keyboard.press('Space');
    assert.deepEqual(await box(me, '.cluebar'), short);
    // Face down, the row's lines are the board's.
    await me.click('#timer');
    await me.waitForFunction(() => document.body.dataset.phase === 'paused');
    const [drawn, line] = await me.evaluate(() => {
      const probe = document.body.appendChild(document.createElement('i')), of = (q) => getComputedStyle(document.querySelector(`#acrostic ${q}`));
      probe.style.color = 'var(--pause-line)';
      return [of('.back').opacity === '1' && of('.cell').boxShadow, getComputedStyle(probe).color];
    });
    assert.ok(drawn && drawn.startsWith(line), `${drawn}, not ${line}`);
  });

  await t.test('a word longer than a line goes on to the next, and the player’s square is always in view', async () => {
    const puzzle = long(15, 'We heard about electroencephalograph and then nothing more of it was said by anyone at the table until the plates had been cleared away and the lamps were lit again in the hall.');
    const word = words(puzzle, 'across').find((w) => w.cells.length === 21);
    for (const height of [600, 844]) {
      const [me] = await pair(puzzle, { viewport: { width: 360, height }, hasTouch: true, isMobile: true });
      await dealt(me);
      // The letters in the corners are small here, but can be read.
      const corner = await me.locator('#board .cell .n').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      assert.ok(corner >= 8, `${corner}px`);
      await read(me, word.cells[0]);
      // One at a time, as it's typed along.
      for (const [x, y] of word.cells) {
        await me.keyboard.type(puzzle.solution[y][x]);
        await me.waitForTimeout(20);
        const cut = await me.evaluate(() => {
          const text = document.querySelector('.passage'), r = text.getBoundingClientRect();
          const inside = (e) => { const s = e.getBoundingClientRect(); return [s.left >= r.left - 0.5 && s.right <= r.right + 0.5, Math.max(0, r.top - s.top), Math.max(0, s.bottom - r.bottom), s.height]; };
          const all = [...text.querySelectorAll('i')].map(inside);
          const sel = inside(text.querySelector('i.sel'));
          return { wide: all.filter(([across]) => !across).length, sel: sel[1] + sel[2], part: all.filter(([, over, under, h]) => [over, under].some((c) => c > 1 && c < h - 1)).length };
        });
        assert.deepEqual({ ...cut, sel: cut.sel > 1 }, { wide: 0, sel: false, part: 0 });
      }
    }
  });

  await t.test('the row is on two lines where one’s squares would be small, if the board stays about as large', async () => {
    const [me] = await pair(long(), { viewport: { width: 1024, height: 768 } });
    // A browser says so, as an error, if a size is given to something too late
    // for this frame: here the row's follows the board's, and the board's the row's.
    await me.addInitScript(() => {
      window.late = [];
      addEventListener('error', (e) => window.late.push(e.message));
    });
    await me.reload();
    await dealt(me);
    const at = () => me.evaluate(() => ['#board .cell', '#acrostic .cell'].map((q) => document.querySelector(q).getBoundingClientRect().width).concat(new Set([...document.querySelectorAll('#acrostic .cell')].map((e) => Math.round(e.getBoundingClientRect().top))).size));
    const [board, small, lines] = await at();
    assert.equal(lines, 2);
    assert.ok(board > 28 && Math.abs(small - board) < 0.5, `squares of ${board} and ${small}`);
    assert.ok((await box(me, '.acrostic')).bottom <= 768);
    for (const [width, height, on] of [[1440, 860, 1], [1280, 720, 2], [1920, 1080, 1]]) {
      await me.setViewportSize({ width, height });
      await me.waitForFunction((on) => getComputedStyle(document.documentElement).getPropertyValue('--row-lines') === String(on), on);
      await me.waitForTimeout(50);
      assert.ok((await at())[1] > 26, `${width}x${height}: squares of ${(await at())[1]}`);
    }
    await me.setViewportSize({ width: 1100, height: 560 });
    await me.click('#chat-btn');
    await me.waitForTimeout(300);
    assert.deepEqual(await me.evaluate(() => window.late), []);
  });

  await t.test('others’ outlines: one color round each part of an answer, and only theirs once it’s solved', async () => {
    const puzzle = acrostic(), answers = words(puzzle, 'down'), solution = ([x, y]) => puzzle.solution[y][x];
    const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
    const third = await (await b.newContext({ reducedMotion: 'reduce', viewport: { width: 1280, height: 800 } })).newPage();
    await third.addInitScript(() => localStorage.setItem('xw.name', '"Tess"'));
    await third.goto(me.url());
    await dealt(third);
    // What's drawn: where, in whose color, how much of the line.
    const lines = () => me.evaluate(() => [...document.querySelectorAll('#board .pword:not(.gone)')].map((e) => ({
      at: `${e.style.getPropertyValue('--x')},${e.style.getPropertyValue('--y')}`, by: e.style.getPropertyValue('--pc'),
      squares: e.style.getPropertyValue('--cols') * e.style.getPropertyValue('--rows'), share: parseFloat(e.firstChild.style.strokeDasharray),
    })).filter((l) => l.share > 0));
    const settled = (n) => me.waitForFunction((n) => [...document.querySelectorAll('#board .pword:not(.gone)')].filter((e) => parseFloat(e.firstChild.style.strokeDasharray) > 0).length === n, n);
    // Both on a word in one piece share the line round it.
    const flat = words(puzzle, 'across')[1];
    await read(pal, flat.cells[0]);
    await read(third, flat.cells[1]);
    await me.waitForFunction(() => document.querySelectorAll('#board .pword.shared').length === 2);
    assert.deepEqual((await lines()).map((l) => l.share), [50, 50]);
    // On a scattered one each part is one of theirs, the one they're at if they're
    // at one, and what was round the last word has gone.
    const scattered = answers[3]; // THEM: four parts
    await press(pal, scattered.cells[1]);
    await pal.keyboard.press('Space');
    await press(third, scattered.cells[2]);
    await third.keyboard.press('Space');
    await settled(4);
    const parts = await lines(), colors = new Set(parts.map((l) => l.by));
    assert.deepEqual(parts.map((l) => l.at).sort(), scattered.cells.map(String).sort());
    assert.ok(parts.every((l) => l.share === 100));
    assert.equal(colors.size, 2);
    for (const page of [pal, third]) {
      const own = await page.evaluate(() => document.querySelector('#players [data-rename]').style.getPropertyValue('--pc'));
      const at = scattered.cells[page === pal ? 1 : 2];
      assert.equal(parts.find((l) => l.at === String(at)).by, own);
    }
    // Solved, each of theirs is only where they are, and the player's own is whole.
    for (const w of answers) for (const c of w.cells) { await press(me, c); await me.keyboard.type(solution(c)); }
    await me.waitForFunction(() => document.body.hasAttribute('data-solved'));
    await press(me, answers[2].cells[0]);
    if (!/^Clue/.test(await label(me))) await me.keyboard.press('Space');
    const mine = await me.evaluate(() => document.querySelector('#players [data-rename]').style.getPropertyValue('--pc'));
    const after = await lines();
    assert.deepEqual(after.filter((l) => l.by !== mine).map((l) => l.at).sort(), [scattered.cells[1], scattered.cells[2]].map(String).sort());
    assert.equal(after.filter((l) => l.by === mine).reduce((n, l) => n + l.squares, 0), answers[2].cells.length);
  });

  await t.test('once it’s solved the quotation is in the results, and nowhere else while they’re up', async () => {
    const puzzle = sample(), quote = words(puzzle, 'across');
    const pages = await pair(puzzle, { viewport: { width: 1920, height: 1400 } });
    const [me, pal] = pages;
    const errors = [];
    for (const page of pages) page.on('pageerror', (e) => errors.push(e.message));
    await pal.setViewportSize({ width: 1280, height: 720 });
    assert.equal(await where(me), 'clues');
    // Both are going along it as it ends.
    await read(me, quote[0].cells[0]);
    await read(pal, quote[8].cells[0]);
    assert.equal(await where(pal), 'cluebar');
    await me.keyboard.type(quote.flatMap((w) => w.cells).map(([x, y]) => puzzle.solution[y][x]).join(''));
    for (const page of pages) {
      await page.waitForFunction(() => document.querySelector('#done-quote')?.checkVisibility());
      assert.equal(await where(page), null);
      // Over the board is their square's clue; going along the quotation still.
      await press(page, quote[8].cells[2]);
      assert.match(await label(page), /^A word of the quotation/);
      const clue = words(puzzle, 'down').find((w) => w.cells.some((c) => String(c) === String(quote[8].cells[2])));
      assert.deepEqual(await page.locator('#cluebar').evaluate((e) => [e.querySelector('.num').textContent, e.classList.contains('cross')]), [clue.num, true]);
    }
    // The clues come back under the results where there's height for both.
    assert.equal(await me.locator('#down').isVisible(), true);
    // Closed, it's all as it was during play; opened again, not.
    for (const [page, place] of [[me, 'clues'], [pal, 'cluebar']]) {
      await page.keyboard.press('Escape');
      await page.waitForFunction((place) => document.querySelector('.passage')?.closest('#clues, #cluebar')?.id === place, place);
      await page.click('#timer');
      await page.waitForFunction(() => !document.querySelector('.passage'));
    }
    assert.deepEqual(errors, []);
  });

  await t.test('the bar is out of the way of the replay, and the quotation is written as it was', async () => {
    const puzzle = acrostic(), answers = words(puzzle, 'down');
    const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
    await dealt(me);
    for (const w of answers) for (const [x, y] of w.cells) { await press(me, [x, y]); await me.keyboard.type(puzzle.solution[y][x]); }
    await me.waitForFunction(() => document.querySelector('#board.replaying'), null, { polling: 'raf' });
    assert.equal(await me.locator('#cluebar').isVisible(), false);
    // Nor is there any of it in the text, but what the replay has got to.
    assert.equal(await me.evaluate(() => [...document.querySelectorAll('.passage i')].filter((e) => e.checkVisibility({ visibilityProperty: true })).length), 0);
    await me.waitForFunction(() => !document.querySelector('.covered'));
    assert.equal(await me.locator('#cluebar').isVisible(), true);

    // Markup in it is only text, an accent is on its letter, and a "ß", which is
    // two squares, is written whole.
    const wrote = await me.evaluate(async () => {
      const { createQuotation } = await import('/static/quotation.mjs');
      const el = Object.fromEntries(['done-quote', 'done-quote-text', 'done-quote-source'].map((id) => [id, document.createElement('p')]));
      const letters = [...'CAFEFUSSB'], cells = letters.map((_, x) => [x, 0]);
      const puzzle = { w: letters.length, words: [{ dir: 'across', cells }, { dir: 'acrostic', cells: cells.slice(0, 1) }] };
      const quotation = createQuotation({ $: (id) => el[id], puzzle, now: { cells: [letters.map((v) => ({ v }))] } });
      const rest = quotation.show('“Café, Fuß: <b>” — C\n\nMore.'), text = el['done-quote-text'];
      return { rest, whole: text.querySelector('.sr-only').textContent, parts: text.lastChild.textContent, letters: [...text.querySelectorAll('i')].map((i) => i.textContent).join(''), bold: text.querySelectorAll('b').length };
    });
    assert.deepEqual(wrote, { rest: 'More.', whole: '“Café, Fuß: <b>”', parts: '“Café, Fuß: <b>”', letters: 'CaféFub', bold: 0 });
  });
});
