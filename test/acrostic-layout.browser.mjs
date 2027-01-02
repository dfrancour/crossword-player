// Where an acrostic's parts go in a real browser, window by window: the clues
// beside the board, all in view where they can be, the bar over it, and what
// others' letters and outlines do there. How it's played is in
// acrostic.browser.mjs and acrostic-places.browser.mjs. Part of `npm run
// test:acrostic`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrosticWords } from '../core/acrostic.mjs';
import { acrostic, long, sample } from './acrostics.mjs';
import { boards, dealt, square } from './boards.mjs';

const label = (page) => page.locator('#entry').getAttribute('aria-label');
const press = (page, [x, y]) => square(page, x, y).click();
const words = (puzzle, dir) => puzzle.words.filter((w) => w.dir === dir);
// The player on a square, going along the quotation.
async function read(page, at) {
  await press(page, at);
  assert.match(await label(page), /^A word of the quotation/);
}
// And along its clue's answer.
async function answer(page, at) {
  await read(page, at);
  await page.keyboard.press('Space');
  assert.match(await label(page), /^Clue/);
}
const box = (page, q) => page.locator(q).evaluate((e) => { const { top, bottom, left, right } = e.getBoundingClientRect(); return { top, bottom, left, right }; });
// What washes or lands in someone's color, by the letter it's on.
const inking = (page, q) => page.evaluate((q) => [...document.querySelectorAll(q)].filter((e) => e.getAnimations().length && e.style.getPropertyValue('--pc')).map((e) => [e.textContent, e.style.getPropertyValue('--pc')]), q);

test('an acrostic’s parts, window by window', { timeout: 300_000, concurrency: 3 }, async (t) => {
  const { b, pair } = await boards(t);

  await Promise.all([
    t.test('beside the board: every clue in view, as large as that lets them be', async () => {
      const puzzle = sample(), solution = ([x, y]) => puzzle.solution[y][x], quote = words(puzzle, 'across'), answers = words(puzzle, 'down');
      const [me, pal] = await pair(puzzle, { viewport: { width: 1440, height: 860 }, reducedMotion: 'no-preference' });
      await dealt(me);
      // Nothing scrolls, there's no hole under a clue where the other column has one
      // that wraps, and each answer's squares are on one line, all of a size.
      const layout = () => me.evaluate(() => {
        const view = document.querySelector('.columns'), r = (e) => e.getBoundingClientRect();
        const lis = [...document.querySelectorAll('#down li')], left = Math.min(...lis.map((li) => r(li).left));
        const holes = [true, false].flatMap((first) => { const col = lis.filter((li) => (r(li).left === left) === first); return col.slice(1).map((li, k) => r(li).top - r(col[k].querySelector('.blanks')).bottom); });
        const broken = [...document.querySelectorAll('#down .blanks')].filter((e) => e.lastChild.offsetTop > e.firstChild.offsetTop).length;
        return { scrolls: view.scrollHeight > view.clientHeight, end: Math.max(...lis.map((li) => r(li).bottom)), columns: new Set(lis.map((li) => r(li).left)).size, hole: Math.max(...holes.map(Math.abs)), size: parseFloat(getComputedStyle(lis[0]).fontSize), square: r(document.querySelector('#down .blanks i')).width, broken };
      });
      const wide = await layout();
      assert.deepEqual([wide.scrolls, wide.columns, wide.broken], [false, 2, 0]);
      assert.ok(wide.hole < 10, `a gap of ${wide.hole}px in a column`);
      assert.ok(wide.end <= 860 && wide.square >= 24);

      // Whichever way the player goes, the bar has their square's clue and its squares.
      const bar = () => me.locator('#cluebar').evaluate((e) => [e.querySelector('.num').textContent, e.classList.contains('cross'), [...e.querySelectorAll('.blanks i')].findIndex((i) => i.matches('.sel, .at'))]);
      await answer(me, answers[2].cells[3]);
      assert.deepEqual(await bar(), ['C', false, 3]);
      await me.keyboard.press('Space');
      assert.match(await label(me), /^A word of the quotation/);
      assert.deepEqual(await bar(), ['C', true, 3]);
      await me.locator('#acrostic .cell').nth(4).click();
      assert.deepEqual(await bar(), ['E', true, 0]);

      // A partner's letter lands by its clue, in their color; the player's own is
      // only there.
      await answer(me, answers[2].cells[0]);
      await me.keyboard.type(solution(answers[2].cells[0]));
      assert.deepEqual(await inking(me, '#down .blanks i, #cluebar .blanks i'), []);
      const mine = await me.evaluate(() => document.querySelector('#players [data-rename]').style.getPropertyValue('--pc'));
      await press(pal, answers[6].cells[2]);
      await pal.keyboard.type(solution(answers[6].cells[2]));
      await me.waitForFunction(() => document.querySelectorAll('#down li:nth-child(7) .blanks i')[2].getAnimations().length > 0);
      const [[letter, theirs]] = await inking(me, '#down .blanks i');
      assert.equal(letter, solution(answers[6].cells[2]));
      assert.notEqual(theirs, mine);
      // Their badge is by their own clue's letter, in either column.
      for (const k of [7, 15]) {
        await pal.locator(`#down li:nth-child(${k})`).click();
        await me.waitForFunction((k) => {
          const badge = document.querySelector('#down .here')?.getBoundingClientRect(), li = document.querySelector(`#down li:nth-child(${k})`).getBoundingClientRect();
          return badge && Math.abs(badge.top - li.top) < 6 && badge.right <= li.left + 1 && li.left - badge.right < 6;
        }, k);
      }

      // The chat takes the panel's lower part, and the clues scroll over it; they're
      // as they were once it's closed.
      await me.click('#chat-btn');
      await me.waitForFunction(() => { const v = document.querySelector('.columns'); return v.scrollHeight > v.clientHeight; });
      await me.click('#chat-sheet .close');
      await me.waitForFunction(() => document.querySelector('#clues').hasAttribute('data-whole'));
      assert.deepEqual(await layout(), wide);

      // The type is larger in a larger window.
      await me.setViewportSize({ width: 2560, height: 1300 });
      await me.waitForFunction(() => parseFloat(getComputedStyle(document.querySelector('#down li')).fontSize) > 20);
      const big = await layout();
      assert.equal(big.scrolls, false);
      assert.ok(big.size > 1.3 * wide.size);
    }),

    t.test('the board has its size in a squarer window, and never jumps as one is resized', async () => {
      const at = (page, width, height) => page.setViewportSize({ width, height }).then(() => page.evaluate(async () => {
        for (let i = 0; i < 3; i++) await new Promise((r) => requestAnimationFrame(r));
        return [document.querySelector('#board .cell').getBoundingClientRect().width, new Set([...document.querySelectorAll('#down li')].map((li) => li.offsetLeft)).size];
      }));
      // Two columns of clues where the board gives up little for them.
      const [me] = await pair(sample(), { viewport: { width: 1440, height: 860 } });
      await dealt(me);
      for (const [width, height, least, columns] of [[1280, 720, 31, 2], [1440, 860, 41, 2], [1280, 960, 48, 1], [1440, 1000, 51, 1], [1600, 1100, 57, 1]]) {
        const [square, on] = await at(me, width, height);
        assert.ok(square > least && on === columns, `${width}x${height}: squares of ${square}, ${on} columns`);
      }
      // Through the clues going to one column, and the row to one line.
      const [other] = await pair(long(), { viewport: { width: 1440, height: 860 } });
      await dealt(other);
      for (const [page, sizes] of [[me, Array.from({ length: 21 }, (_, i) => [1200 + 8 * i, 800])], [me, Array.from({ length: 21 }, (_, i) => [1280, 720 + 8 * i])], [other, Array.from({ length: 31 }, (_, i) => [1280, 780 + 8 * i])]]) {
        let was = 0;
        for (const [width, height] of sizes) {
          const [square] = await at(page, width, height);
          assert.ok(!was || Math.abs(square - was) < 2, `${width}x${height}: squares of ${square}, from ${was}`);
          was = square;
        }
      }
    }),

    t.test('the clues are in one column where most answers would break in two', async () => {
      const [me] = await pair(long(19, undefined, 16), { viewport: { width: 1440, height: 860 } });
      await dealt(me);
      const layout = () => me.evaluate(() => [new Set([...document.querySelectorAll('#down li')].map((li) => li.offsetLeft)).size, [...document.querySelectorAll('#down .blanks')].filter((e) => e.lastChild.offsetTop > e.firstChild.offsetTop).length]);
      assert.deepEqual(await layout(), [1, 0]);
      // The chat takes height, not width, so it's still one.
      await me.click('#chat-btn');
      await me.waitForTimeout(200);
      assert.deepEqual(await layout(), [1, 0]);
      await me.setViewportSize({ width: 1920, height: 1080 });
      await me.waitForTimeout(200);
      assert.deepEqual(await layout(), [2, 0]);
    }),

    t.test('a clue in full view stays where it is when it’s pressed', async () => {
      const [me] = await pair(long(), { viewport: { width: 1280, height: 720 } });
      await dealt(me);
      // One that ends just over where the list fades out, from the one before it:
      // whenever the page is drawn, the list goes back to the player's own clue if
      // that's out of view.
      const k = await me.evaluate(() => {
        const end = document.querySelector('.columns').getBoundingClientRect().bottom - 30;
        return [...document.querySelectorAll('#down li')].findIndex((li) => li.getBoundingClientRect().bottom > end);
      });
      await me.locator('#down li').nth(k - 1).click({ position: { x: 60, y: 10 } });
      await me.locator('#down li').nth(k).evaluate((li) => {
        const view = li.closest('.columns');
        view.scrollTop += li.getBoundingClientRect().bottom - (view.getBoundingClientRect().bottom - 30);
      });
      const at = () => me.locator('.columns').evaluate((e) => e.scrollTop), was = await at();
      assert.ok(was > 0);
      await me.locator('#down li').nth(k).click({ position: { x: 60, y: 10 } });
      assert.match(await label(me), new RegExp(`^Clue ${String.fromCharCode(65 + k)}: `));
      assert.equal(await at(), was);
    }),

    t.test('nothing moves as the player goes from place to place', async () => {
      const puzzle = long(), quote = words(puzzle, 'across'), answers = words(puzzle, 'down');
      const [me] = await pair(puzzle, { viewport: { width: 820, height: 1180 }, hasTouch: true, isMobile: true });
      await dealt(me);
      const fixed = () => Promise.all(['#board', '.acrostic', '.cluebar', '#cluebar', '#kbd'].map((q) => box(me, q)));
      const was = await fixed();
      // The bar's squares are in one line of it, whatever the clue.
      const across = async () => { const { top, bottom } = await box(me, '#cluebar .blanks'); return [top, bottom]; };
      const at = await across();
      for (const go of [() => read(me, quote[20].cells[0]), () => me.locator('#acrostic .cell').nth(7).click(), ...[3, 4, 7].map((k) => () => answer(me, answers[k].cells[0]))]) {
        await go();
        assert.deepEqual(await fixed(), was);
        assert.deepEqual(await across(), at);
      }
      // Face down, the row's lines are the board's: its own ground, between its squares.
      await me.click('#timer');
      await me.waitForFunction(() => document.body.dataset.phase === 'paused');
      const [drawn, line] = await me.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('i')), of = (q) => getComputedStyle(document.querySelector(q));
        probe.style.color = 'var(--grid-line)';
        return [of('.acrostic .back').opacity === '1' && of('.acrostic').backgroundColor, getComputedStyle(probe).color];
      });
      assert.equal(drawn, line);
    }),

    t.test('a long answer is whole in a phone’s bar, and the letters in the corners can be read', async () => {
      const text = 'WEHEARDALOTOFITANDTHENNOMORE'.split(''), solution = [text.slice(0, 14), text.slice(14)], cells = (from, to) => text.map((_, i) => [i % 14, Math.floor(i / 14)]).slice(from, to);
      const answers = [cells(0, 15), cells(15, 21), cells(21)].map((c, k) => ({ num: 'ABC'[k], clue: 'Where a letter from home might be waiting for you, long after it was written and sent (2)', cells: c }));
      const [me] = await pair({ ...acrostic(), w: 14, h: 2, solution, words: acrosticWords(solution, answers) }, { viewport: { width: 360, height: 600 }, hasTouch: true, isMobile: true });
      await dealt(me);
      const bar = await box(me, '.cluebar');
      for (const k of [0, 14]) {
        const { left, right, top, bottom } = await box(me, `#cluebar .blanks i:nth-child(${k + 1})`);
        assert.ok(left >= bar.left && right <= bar.right && top >= bar.top && bottom <= bar.bottom, `square ${k + 1}`);
        assert.ok(right - left > 20, `${right - left}px`);
      }
      // The clue, on as many lines as it needs, ends over them.
      assert.ok((await box(me, '#cluebar .words')).bottom <= (await box(me, '#cluebar .blanks')).top + 1);
      const [full] = await pair(long(15), { viewport: { width: 360, height: 600 }, hasTouch: true, isMobile: true });
      const corner = await full.locator('#board .cell .n').first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
      assert.ok(corner >= 8, `${corner}px`);
    }),

    t.test('the row is on two lines where one’s squares would be small, if the board stays about as large', async () => {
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
    }),

    t.test('on a phone the board and the row make way for the keys as the room opens', async () => {
      const [me] = await pair(sample(), { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
      await me.addInitScript(() => {
        window.late = [];
        addEventListener('error', (e) => window.late.push(e.message));
      });
      for (const [width, height] of [[390, 664], [412, 732]]) {
        await me.setViewportSize({ width, height });
        await me.reload();
        await dealt(me);
        // Two frames: the browser says so at the end of the one it was in.
        await me.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
        assert.deepEqual(await me.evaluate(() => window.late), [], `${width}x${height}`);
        assert.ok((await box(me, '.acrostic')).bottom <= (await box(me, '.cluebar')).top, `${width}x${height}`);
      }
    }),

    t.test('others’ outlines: one color round each part of an answer, and only theirs once it’s solved', async () => {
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
      await answer(pal, scattered.cells[1]);
      await answer(third, scattered.cells[2]);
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
      await answer(me, answers[2].cells[0]);
      const mine = await me.evaluate(() => document.querySelector('#players [data-rename]').style.getPropertyValue('--pc'));
      const after = await lines();
      assert.deepEqual(after.filter((l) => l.by !== mine).map((l) => l.at).sort(), [scattered.cells[1], scattered.cells[2]].map(String).sort());
      assert.equal(after.filter((l) => l.by === mine).reduce((n, l) => n + l.squares, 0), answers[2].cells.length);
    }),

    t.test('once it’s solved the quotation is in the results, over the board their square’s clue', async () => {
      const puzzle = sample(), quote = words(puzzle, 'across');
      const pages = await pair(puzzle, { viewport: { width: 1920, height: 1400 } });
      const [me, pal] = pages;
      const errors = [];
      for (const page of pages) page.on('pageerror', (e) => errors.push(e.message));
      await pal.setViewportSize({ width: 1280, height: 720 });
      // Both are going along it as it ends.
      await read(pal, quote[8].cells[0]);
      await read(me, quote[0].cells[0]);
      await me.keyboard.type(quote.flatMap((w) => w.cells).map(([x, y]) => puzzle.solution[y][x]).join(''));
      for (const page of pages) {
        await page.waitForFunction(() => document.querySelector('#done-quote')?.checkVisibility());
        await read(page, quote[8].cells[2]);
        const clue = words(puzzle, 'down').find((w) => w.cells.some((c) => String(c) === String(quote[8].cells[2])));
        assert.deepEqual(await page.locator('#cluebar').evaluate((e) => [e.querySelector('.num').textContent, e.classList.contains('cross')]), [clue.num, true]);
      }
      // The clues come back under the results where there's height for both, and
      // when they're closed.
      assert.equal(await me.locator('#down').isVisible(), true);
      await pal.keyboard.press('Escape');
      await pal.locator('#down').waitFor();
      assert.deepEqual(errors, []);
    }),

    t.test('the bar is out of the way of the replay, and the quotation is written as it was', async () => {
      const puzzle = acrostic(), answers = words(puzzle, 'down');
      const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 }, reducedMotion: 'no-preference' });
      await dealt(me);
      for (const w of answers) for (const [x, y] of w.cells) { await press(me, [x, y]); await me.keyboard.type(puzzle.solution[y][x]); }
      await me.waitForFunction(() => document.querySelector('#board.replaying'), null, { polling: 'raf' });
      assert.equal(await me.locator('#cluebar').isVisible(), false);
      await me.waitForFunction(() => !document.querySelector('.covered'));
      assert.equal(await me.locator('#cluebar').isVisible(), true);

      // Markup in it is only text, an accent is on its letter, and a "ß", which is
      // two squares, is one letter that comes with the second.
      const wrote = await me.evaluate(async () => {
        const { createQuotation } = await import('/static/quotation.mjs');
        const el = Object.fromEntries(['done-quote', 'done-quote-text', 'done-quote-source'].map((id) => [id, document.createElement('p')]));
        const letters = [...'CAFEFUSSB'], cells = letters.map((_, x) => [x, 0]);
        const puzzle = { w: letters.length, words: [{ dir: 'across', cells }, { dir: 'acrostic', cells: cells.slice(0, 1) }] };
        const quotation = createQuotation({ $: (id) => el[id], puzzle, now: { cells: [letters.map((v) => ({ v }))] } });
        const rest = quotation.show('“Café, Fuß: <b>” — C\n\nMore.'), text = el['done-quote-text'];
        const come = (t) => { quotation.replayAt(t); return [...text.querySelectorAll('.in')].map((i) => i.textContent).join(''); };
        quotation.replay(letters.map((_, x) => [[100 * x, null]]));
        return { rest, whole: text.querySelector('.sr-only').textContent, parts: text.lastChild.textContent, letters: [...text.querySelectorAll('i')].map((i) => i.textContent).join(''), bold: text.querySelectorAll('b').length, came: [550, 650, 750].map(come) };
      });
      assert.deepEqual(wrote, { rest: 'More.', whole: '“Café, Fuß: <b>”', parts: '“Café, Fuß: <b>”', letters: 'CaféFußb', bold: 0, came: ['CaféFu', 'CaféFu', 'CaféFuß'] });
    }),
  ]);
});
