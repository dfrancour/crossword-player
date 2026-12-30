// The three places an acrostic is typed in, in a real browser: the board, a
// clue (in the list, the phone's sheet or the bar) and the acrostic's row. Each
// is pressed from each, by mouse and by touch, and gone along with the arrows,
// with someone else looking on. Part of `npm run test:acrostic`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { acrostic, long, sample } from './acrostics.mjs';
import { boards, dealt, square } from './boards.mjs';

const label = (page) => page.locator('#entry').getAttribute('aria-label');
const row = (page, k) => page.locator('#acrostic .cell').nth(k);
const li = (page, clue) => page.locator(`#down li:nth-child(${clue + 1})`);
const blank = (page, clue, k) => li(page, clue).locator('.blanks i').nth(k);
const arrows = (page) => page.locator('.cluebar > button').evaluateAll((all) => all.map((e) => e.getAttribute('aria-label')));
const inBar = (page, k) => page.locator('#cluebar .blanks i').nth(k);
// The squares that are yellow, and those lit with them, on the board, in the
// list, in the bar and in the row; whether the bar's clue is the one gone along;
// and what's drawn: whether each place has the tile (the board, the list, the bar and the row), and how strongly
// the squares lit on the board and in the row are; and the list's (list), with
// whether its clue's chip is solid.
const shown = (page) => page.evaluate(() => {
  const probe = document.querySelector('.app').appendChild(document.createElement('i'));
  probe.style.background = 'var(--word)';
  const word = getComputedStyle(probe).backgroundColor;
  probe.remove();
  const strong = (q) => [...document.querySelectorAll(q)].filter((e) => getComputedStyle(e).backgroundColor === word).length;
  const count = (q) => ['#board .cell', '#down .blanks i', '#cluebar .blanks i', '#acrostic .cell'].map((at) => document.querySelectorAll(`${at}${q}`).length);
  return { yellow: count('.sel'), lit: count('.word'), bar: !document.querySelector('#cluebar').classList.contains('cross'), row: document.querySelectorAll('#down li.active').length, tile: ['#board .tile', '#down .blanks i.sel', '#cluebar .tile', '#acrostic .tile'].map((at) => { const e = document.querySelector(at); return +!!(e?.checkVisibility() && getComputedStyle(e, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)'); }), full: strong('#board .cell.word') + strong('#acrostic .cell.word'), list: strong('#down .blanks i'), solid: getComputedStyle(document.querySelector('#down li:is(.active, .cross)'), '::before').backgroundColor === getComputedStyle(document.querySelector('.btn.primary')).backgroundColor };
});
const CLUE = /^Clue C: Bury\. /, WORD = /^A word of the quotation\. /, ROW = /^The acrostic\. /;

test('an acrostic’s three places', { timeout: 120_000, concurrency: 3 }, async (t) => {
  const { pair } = await boards(t);
  const puzzle = acrostic(), [, , inter] = puzzle.words, therefore = puzzle.words.find((w) => w.dir === 'across' && w.cells.length === 9);

  // Types a letter and takes it back: it goes in the square that was pressed, and
  // typing goes on along the same word.
  async function typesAlong(page, way, k, said) {
    const word = way === CLUE ? inter : way === WORD ? therefore : puzzle.words.at(-1), [x, y] = word.cells[k], n = word.cells.length;
    assert.match(await label(page), way, said);
    assert.match(await label(page), new RegExp(`Square ${k + 1} of ${n}, empty`), said);
    await page.keyboard.type('X');
    assert.equal(await square(page, x, y).locator('.v').textContent(), 'X', said);
    assert.match(await label(page), way, said);
    assert.match(await label(page), new RegExp(`Square ${k + 2} of ${n}`), said);
    await page.keyboard.press('Backspace');
    assert.equal(await square(page, x, y).locator('.v').textContent(), '', said);
    assert.match(await label(page), new RegExp(`Square ${k + 1} of ${n}, empty`), said);
  }

  // A clue's words leave the player in their square, if it's one of its answer's.
  const kept = (from, to) => (from === 'a square by its clue' && to === 'a clue’s words' ? 3 : null);

  await Promise.all([
    t.test('each pressed from each, with a mouse: it’s typed along where it was pressed', async () => {
      const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      // T is a square of all three: clue D's first, in THINK, and in the row.
      const presses = {
        'a clue’s words': [() => li(me, 2).locator('b').click(), CLUE, 0],
        'a square by its clue': [() => blank(me, 2, 3).click(), CLUE, 3],
        'a tile of the board': [() => square(me, ...therefore.cells[4]).click(), WORD, 4],
        'the row': [() => row(me, 1).click(), ROW, 1],
      };
      const lit = { [CLUE]: { yellow: [1, 1, 1, 0], lit: [4, 0, 4, 1], bar: true, row: 1, tile: [0, 1, 1, 0], full: 0, list: 5, solid: true }, [WORD]: { yellow: [1, 0, 0, 0], bar: false, row: 0, tile: [1, 0, 0, 0], full: 8, list: 0, solid: false }, [ROW]: { yellow: [1, 0, 0, 1], bar: false, row: 0, tile: [0, 0, 0, 1], full: 4, list: 0, solid: false } };
      for (const [from, [go]] of Object.entries(presses)) for (const [to, [press, way, k]] of Object.entries(presses)) {
        await go();
        await press();
        await typesAlong(me, way, kept(from, to) ?? k, `${to}, from ${from}`);
        // Only that place is lit in full: the board's marks are pale when it isn't it.
        const is = await shown(me), want = lit[way];
        assert.deepEqual({ ...is, lit: want.lit ? is.lit : 0 }, { lit: 0, ...want }, `${to}, from ${from}`);
        if (way === WORD) assert.deepEqual(is.lit.slice(0, 3), [8, 0, 0], `${to}, from ${from}`);
        if (way === ROW) assert.deepEqual(is.lit, [0, 0, 0, 4], `${to}, from ${from}`);
        // In the other two it's marked.
        if (way !== CLUE) assert.equal(await me.locator('#cluebar .blanks i.at').count(), 1);
      }
      // The bar has the clue of the square the player is on: pressed, it's that.
      // Its words turn, there and back, in their square, and a square of it takes them there.
      const [tx, ty] = therefore.cells[4], own = puzzle.words.find((w) => w.dir === 'down' && w.cells.some(([x, y]) => x === tx && y === ty));
      const nth = own.cells.findIndex(([x, y]) => x === tx && y === ty) + 1;
      assert.ok(nth > 1, 'not where its first gap is');
      for (const [go, n, back] of [[presses['a tile of the board'][0], nth, 5], [presses['the row'][0], 1, null]]) {
        await go();
        await inBar(me, 1).click();
        assert.match(await label(me), /^Clue \w: .* Square 2 of/);
        await go();
        await me.locator('#cluebar .num').click();
        assert.match(await label(me), new RegExp(`^Clue \\w: .* Square ${n} of`));
        await me.locator('#cluebar .num').click();
        assert.match(await label(me), back ? new RegExp(`${WORD.source}Square ${back} of 9`) : WORD);
        await me.locator('#cluebar .num').click();
        assert.match(await label(me), new RegExp(`^Clue \\w: .* Square ${n} of`));
      }
    }),

    t.test('the same square, in one place after another, and pressed twice', async () => {
      const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      // T: clue D's first letter, THINK's first, and the row's fourth.
      const d = puzzle.words[3], [x, y] = d.cells[0];
      const places = [[blank(me, 3, 0), /^Clue D/], [square(me, x, y), WORD], [row(me, 3), ROW], [inBar(me, 0), /^Clue D/], [square(me, x, y), WORD], [blank(me, 3, 0), /^Clue D/], [row(me, 3), ROW], [square(me, x, y), WORD]];
      for (const [at, way] of places) {
        await at.click();
        assert.match(await label(me), way);
        await at.click();
        assert.match(await label(me), way);
        await at.dblclick();
        assert.match(await label(me), way);
      }
      // A square typing has come to from its clue reads the board's word at one press.
      await blank(me, 2, 0).click();
      await me.keyboard.type('I');
      await square(me, ...inter.cells[1]).click();
      assert.match(await label(me), WORD);
      // Space turns, there and back, in the square.
      await me.keyboard.press('Space');
      assert.match(await label(me), /^Clue C: Bury\. Square 2 of 5/);
      await me.keyboard.press('Space');
      assert.match(await label(me), WORD);
      // So does the clue pressed, and not at its first gap.
      await square(me, ...inter.cells[3]).click();
      await li(me, 2).locator('b').click();
      assert.match(await label(me), /^Clue C: Bury\. Square 4 of 5, empty/);
      await me.keyboard.press('Space');
      assert.match(await label(me), WORD);
      await me.keyboard.press('Space');
      assert.match(await label(me), /^Clue C: Bury\. Square 4 of 5, empty/);
      await me.keyboard.press('Space');
      assert.equal(await me.evaluate(() => String(getSelection())), '', 'no text is selected by it');
    }),

    t.test('each pressed from each, by touch', async () => {
      const [me] = await pair(puzzle, { viewport: { width: 390, height: 664 }, hasTouch: true, isMobile: true });
      const inSheet = (at) => async () => {
        await me.locator('#clues-btn').tap();
        await me.locator(`#sheet-down li:nth-child(3) ${at}`).tap();
        await me.locator('#clue-sheet').waitFor({ state: 'hidden' });
      };
      const presses = {
        'a clue’s words': [inSheet('b'), CLUE, 0],
        'a square by its clue': [inSheet('.blanks i:nth-child(4)'), CLUE, 3],
        'a tile of the board': [() => square(me, ...therefore.cells[4]).tap(), WORD, 4],
        'the row': [() => row(me, 1).tap(), ROW, 1],
      };
      for (const [from, [go]] of Object.entries(presses)) for (const [to, [press, way, k]] of Object.entries(presses)) {
        await go();
        await press();
        await press();
        await typesAlong(me, way, kept(from, to) ?? k, `${to}, from ${from}`);
      }
      await presses['a tile of the board'][0]();
      // Their square is marked in the sheet too, which is outside the rest of the page.
      await me.locator('#clues-btn').tap();
      assert.notEqual(await me.locator('#sheet-down .blanks i.at').evaluate((e) => getComputedStyle(e, '::before').boxShadow), 'none');
      await me.locator('#clue-sheet .close').tap();
      await me.locator('#clue-sheet').waitFor({ state: 'hidden' });
      await inBar(me, 2).tap();
      assert.match(await label(me), /^Clue \w: .* Square 3 of/);
      // The key turns, and says where to.
      for (const [says, way] of [['Quote', WORD], ['Clue', /^Clue/]]) {
        await me.locator('#mode-key', { hasText: says }).tap();
        assert.match(await label(me), way);
      }
      // So does the bar.
      await presses['a square by its clue'][0]();
      for (const way of [/^A word of the quotation\. /, /^Clue C: Bury\. Square 4 of 5/]) {
        await me.locator('#cluebar .words').tap();
        assert.match(await label(me), way);
      }
      // The bar's arrows go where Tab does, and say so.
      const steps = async (id, says, to) => { await me.locator(id).and(me.getByRole('button', { name: says, exact: true })).tap(); assert.match(await label(me), to); };
      await presses['a tile of the board'][0]();
      await steps('#prev-clue', 'Previous word', /^A word of the quotation\. Square 1 of 5/);
      await steps('#next-clue', 'Next word', /^A word of the quotation\. Square 1 of 9/);
      await presses['the row'][0]();
      await steps('#next-clue', 'Next clue', /^Clue C: /);
      await steps('#prev-clue', 'Previous clue', /^Clue B: /);
    }),

    t.test('arrows go by the place', async () => {
      const [me] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      const go = async (key, says) => { await me.keyboard.press(key); assert.match(await label(me), says, key); };
      // Along an answer, and over its ends into the clue beside it; up and down, the
      // clue before and after, at its first gap.
      await blank(me, 2, 1).click();
      await go('ArrowRight', /^Clue C: .* Square 3 of 5/);
      await go('ArrowRight', /^Clue C: .* Square 4 of 5/);
      await go('ArrowRight', /^Clue C: .* Square 5 of 5/);
      await go('ArrowRight', /^Clue D: .* Square 1 of 4/);
      await go('ArrowLeft', /^Clue C: .* Square 5 of 5/);
      for (const k of [4, 3, 2, 1]) await go('ArrowLeft', new RegExp(`^Clue C: .* Square ${k} of 5`));
      await go('ArrowLeft', /^Clue B: .* Square 2 of 2/);
      await go('ArrowRight', /^Clue C: .* Square 1 of 5/);
      await me.keyboard.type('I');
      await go('ArrowDown', /^Clue D: .* Square 1 of 4/);
      await go('ArrowDown', /^Clue E: .* Square 1 of 4/);
      await go('ArrowDown', /^Clue E: /);
      await go('ArrowUp', /^Clue D: /);
      await go('ArrowUp', /^Clue C: .* Square 2 of 5/);
      await go('ArrowUp', /^Clue B: /);
      await go('ArrowUp', /^Clue A: /);
      await go('ArrowUp', /^Clue A: /);
      await go('Tab', /^Clue B: /);
      // On the board, the tile beside, over a block, and always the quotation's.
      await square(me, 4, 0).click();
      await go('ArrowRight', /^A word of the quotation\. Square 4 of 5/);
      await go('ArrowLeft', /^A word of the quotation\. Square 3 of 5/);
      await go('ArrowDown', /^A word of the quotation\. Square 4 of 9/);
      await go('ArrowDown', /^A word of the quotation\. Square 1 of 1/);
      await go('ArrowLeft', /^A word of the quotation\. Square 9 of 9/);
      // And over the end of a row, on along the word and back.
      await square(me, ...therefore.cells[5]).click();
      await go('ArrowRight', /^A word of the quotation\. Square 7 of 9/);
      await go('ArrowLeft', /^A word of the quotation\. Square 6 of 9/);
      // Tab and Enter, through the quotation's words with a gap: the first, I, and the last, AM, are full.
      await square(me, 0, 0).click();
      await me.keyboard.type('I');
      await square(me, 6, 2).click();
      await me.keyboard.type('AM');
      await square(me, ...therefore.cells[4]).click();
      await go('Shift+Tab', /^A word of the quotation\. Square 1 of 5, empty/);
      await go('Shift+Tab', /^A word of the quotation\. Square 1 of 1, empty/);
      await go('Enter', /^A word of the quotation\. Square 1 of 5, empty/);
      await go('Tab', /^A word of the quotation\. Square 1 of 9, empty/);
      // All of it follows: the squares lit, and the arrows' names.
      assert.deepEqual((await shown(me)).lit.slice(0, 3), [8, 0, 0]);
      assert.deepEqual(await arrows(me), ['Previous word', 'Next word']);
      // Along the row; up from it, onto the board.
      await row(me, 0).click();
      await go('ArrowLeft', /^The acrostic\. Square 1 of 5/);
      await go('ArrowRight', /^The acrostic\. Square 2 of 5/);
      assert.deepEqual(await arrows(me), ['Previous clue', 'Next clue']);
      await go('Tab', /^Clue C: /);
      await row(me, 1).click();
      await go('ArrowUp', WORD);
      await row(me, 2).click();
      await go('ArrowDown', WORD);
    }),

    t.test('someone else sees which, and their letters don’t move the player', async () => {
      const [me, pal] = await pair(puzzle, { viewport: { width: 1280, height: 800 } });
      const lines = (n, where) => pal.waitForFunction(([n, where]) => [...document.querySelectorAll('.pword:not(.gone)')].filter((e) => parseFloat(e.firstChild.style.strokeDasharray) > 0 && e.closest(where)).length === n, [n, where]);
      const here = (k) => pal.waitForFunction((k) => { const all = [...document.querySelectorAll('#down .here')]; return k === null ? !all.length : all.length === 1; }, k);
      await blank(me, 3, 1).click(); // THEM, in four parts
      await lines(4, '#board');
      await here(3);
      await square(me, ...puzzle.words[3].cells[1]).click(); // the same square, on the board: THINK
      await lines(1, '#board');
      await here(null);
      await me.keyboard.press('Tab'); // THEREFORE, on two rows
      await lines(2, '#board');
      await here(null);
      await row(me, 1).click();
      await lines(1, '#acrostic');
      await lines(0, '#board');
      // Pal fills all round them, their own square too.
      await square(me, ...therefore.cells[1]).click();
      await square(pal, ...therefore.cells[0]).click();
      await pal.keyboard.type('THE');
      // All of it, as the player goes on past what's there.
      await me.waitForFunction(([x, y]) => document.querySelector(`#board .cell[data-x="${x}"][data-y="${y}"] .v`).textContent === 'E', therefore.cells[2]);
      assert.match(await label(me), /Square 2 of 9, H/);
      await me.keyboard.type('X');
      assert.equal(await square(me, ...therefore.cells[1]).locator('.v').textContent(), 'X');
      assert.match(await label(me), /^A word of the quotation\. Square 4 of 9, empty/);
    }),

    t.test('squares are large enough to press, just beside them too, and nothing moves under the pointer', async () => {
      for (const [made, width, height] of [[sample(), 1440, 860], [long(), 1280, 720]]) {
        const [me] = await pair(made, { viewport: { width, height } });
        await dealt(me);
        const least = await me.evaluate(() => Math.min(...[...document.querySelectorAll('#down .blanks i, #cluebar .blanks i')].map((e) => e.getBoundingClientRect()).flatMap((r) => [r.width, r.height])));
        assert.ok(least >= 24, `${width}x${height}: ${least}px`);
        const at = () => me.evaluate(() => [...document.querySelectorAll('#down li, #down .blanks i, #board, #acrostic, #cluebar')].map((e) => { const r = e.getBoundingClientRect(); return [r.x, r.y, r.width, r.height].map(Math.round).join(); }));
        const was = await at();
        // Every clue in view, pressed a little under one of its squares.
        const n = await me.locator('#down li').count();
        let pressed = 0;
        for (let k = 0; k < n; k += 3) {
          const r = await blank(me, k, 2).boundingBox(), end = await me.locator('.columns').boundingBox();
          if (r.y + r.height + 4 > end.y + end.height) continue;
          pressed++;
          await me.mouse.click(r.x + 5, r.y + r.height + 2.5);
          assert.match(await label(me), new RegExp(`^Clue ${String.fromCharCode(65 + k)}: .* Square 3 of`));
          assert.deepEqual(await at(), was);
        }
        assert.ok(pressed >= 5);
      }
    }),
  ]);
});
