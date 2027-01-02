// The home page's sections, in a real browser: as it is with only crosswords, and
// with acrostics in a section of their own. And one day's puzzle on its own page.
import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { EGGS, WORDS } from '../client/eggs.mjs';
import { dayBefore, today } from '../core/daily.mjs';
import { BLOCK, FILLED } from '../core/grid.mjs';
import { COLORS } from '../core/players.mjs';
import { blockSockets } from './browser.mjs';
import { dailyIpuz, fakeRepo, publish } from './repo.mjs';
import { start, tempDir } from './wrangler.mjs';

const days = [today()];
while (days.length < 12) days.push(dayBefore(days.at(-1)));

// A page on a site with these published. Fails on any error in it.
async function visit(t, crosswords, acrostics) {
  const dir = tempDir('xw-home-');
  const repo = await fakeRepo();
  publish(repo, crosswords, { acrostics });
  const w = await start(dir, { DAILY_SOURCE: repo.base });
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await w.stop(); await repo.close(); });
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  t.after(() => assert.deepEqual(errors, []));
  await page.goto(w.base);
  await page.waitForSelector('.lead-link');
  assert.equal(await page.locator('.plain').count(), 0, 'the lists for readers without scripts are gone');
  return page;
}
const sections = (page) => page.$$eval('.shelf:not([hidden]) h2', (e) => e.map((h) => h.textContent));
// The crossword archive's page with a day's.
const monthOf = (day) => `/crosswords/${day.slice(0, 7)}`;
// A date as the page says it, short and in full, with the year when it's another.
const said = (day, long) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', {
  ...(long ? { weekday: 'long', month: 'long' } : { weekday: 'short', month: 'short' }),
  day: 'numeric', year: day.slice(0, 4) === today().slice(0, 4) ? undefined : 'numeric', timeZone: 'UTC',
});
// The line under a large one's title, which never has the year.
const signed = (day) => `${said(day).replace(/, \d{4}$/, '')} · By Crossbot`;
const names = (page, at) => page.$$eval(at, (e) => e.map((x) => x.getAttribute('aria-label')));

// Where the page's parts are from the wordmark's first square, in squares:
// those that aren't on a line.
const adrift = (page) => page.evaluate(() => {
  // From the wordmark, or on the other pages from their bar: its arrow's square, and its line.
  const of = (at) => document.querySelector(at)?.getBoundingClientRect(), bar = of('.top'), back = of('.top .back'), wrong = [];
  const a = bar ? { left: back.left + 1, top: bar.bottom } : of('.wordmark span'); // a line is the pixel before a square
  const square = bar ? back.width : of('.wordmark span + span').left - a.left;
  const check = (at, sides, step = 1) => {
    for (const el of document.querySelectorAll(at)) {
      const r = el.getBoundingClientRect();
      for (const side of sides) {
        const n = (r[side] - (side === 'top' || side === 'bottom' ? a.top : a.left) + 1) / square / step;
        if (Math.abs(n - Math.round(n)) > 0.02) wrong.push(`${el.id || el.className} ${side} ${(n * step).toFixed(2)}`);
      }
    }
  };
  check('.home > .shelf:not([hidden])', ['top', 'bottom', 'left', 'right']);
  check('.lead-link .thumb-box', ['top', 'left', 'right']);
  check('.day .thumb-box', ['bottom']);
  check('.page-title', ['left']);
  check('.month-bar, .when', ['left', 'right']);
  check('.lead-link .row-state', ['top', 'bottom', 'left', 'right']);
  check('.row .thumb-box', ['top', 'bottom', 'left', 'right']);
  check('.near a', ['bottom']);
  check('.finds .emblem', ['top', 'left']);
  if (innerWidth >= 676) {
    check('.mark-clue', ['top', 'bottom']);
    check('.mark-clue b', ['left'], 0.5);
  }
  return wrong;
});
// Words of a big title that are broken in two, and text that runs into the
// picture beside it, or into the button under it, or out of the button.
const crowded = (page) => page.evaluate(() => {
  const wrong = [];
  const boxes = (node, from, to) => {
    const range = document.createRange();
    if (to === undefined) range.selectNodeContents(node);
    else { range.setStart(node, from); range.setEnd(node, to); }
    return [...range.getClientRects()];
  };
  for (const lead of document.querySelectorAll('.lead-link')) {
    const title = lead.querySelector('.row-title').firstChild;
    for (const word of title.data.matchAll(/\S+/g)) {
      if (new Set(boxes(title, word.index, word.index + word[0].length).map((r) => r.top)).size > 1) wrong.push(`${word[0]} is broken`);
    }
    const picture = lead.querySelector('.thumb-box').getBoundingClientRect(), button = lead.querySelector('.row-state')?.getBoundingClientRect();
    for (const r of button ? boxes(lead.querySelector('.row-state')) : []) if (r.left < button.left + 4 || r.right > button.right - 4) wrong.push('the button is too narrow for what it says');
    for (const el of lead.parentElement.querySelectorAll('.row-detail, .went > *')) {
      // What's cut short is as wide as what shows of it.
      const cut = getComputedStyle(el).overflow === 'hidden' && el.getBoundingClientRect();
      for (const r of cut ? [cut] : boxes(el)) {
        if (r.bottom > picture.top && r.top < picture.bottom && r.right > picture.left - 15) wrong.push(`${el.className} is ${Math.round(picture.left - r.right)}px from the picture`);
        if (button && r.left < button.right && r.top < button.top && r.bottom > button.top - 4) wrong.push(`${el.className} is on the button`);
      }
    }
  }
  return wrong;
});
// One that's called off is over too.
const still = (page) => page.evaluate(() => Promise.allSettled(document.getAnimations().map((a) => a.finished)).then(() => {}));

// Four at a time: each has a site and a browser to itself, and mostly waits.
describe('the home page', { concurrency: 4 }, () => {
  test('with only crosswords there’s no section for acrostics', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, []);
    assert.deepEqual(await sections(page), ['Daily crossword'], 'nor for puzzles of their own, before there are any');
    assert.deepEqual(await names(page, '.lead-link'), [`Play together: Puzzle for ${days[0]}. ${said(days[0], true)}`]);
    assert.ok(await page.isVisible('#open'));
  });

  test('a new puzzle’s picture grows into its room, and its lobby’s names come out of it', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    await page.addInitScript(() => {
      if (sessionStorage.getItem('named')) localStorage.setItem('xw.name', '"Robin"');
      window.seen = { stood: false, flew: 0, bars: [], rose: false, tools: false };
      const look = () => {
        const view = document.querySelector('.board-scroll.stood'), square = document.querySelector('.plate .name-sq'), first = document.querySelector('.standin');
        const bar = document.querySelector('.topbar')?.offsetHeight;
        if (view && !window.seen.bars.includes(bar)) window.seen.bars.push(bar);
        if (first && square) {
          const [a, b] = [first, square].map((e) => e.getBoundingClientRect());
          window.seen.rose ||= b.width > 0 && Math.hypot(b.left - a.left, b.top - a.top) < 40;
        }
        const tools = document.querySelector('.tools');
        window.seen.tools ||= !!tools && getComputedStyle(tools).visibility === 'visible';
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
      new MutationObserver(() => {
        window.seen.stood ||= !!document.querySelector('.standin');
        window.seen.flew = Math.max(window.seen.flew, [...document.querySelectorAll('.name-sq')].filter((e) => e.getAnimations().some((a) => a.effect.getTiming().direction === 'reverse')).length);
      }).observe(document, { childList: true, subtree: true, attributes: true });
    });
    const opens = async (path, at) => {
      await page.goto(new URL(path, page.url()).href);
      await page.locator(at).first().click();
      await page.waitForURL(/\/r\//);
      await page.waitForFunction(() => window.seen.stood && !document.querySelector('.standin'));
      assert.equal(await page.locator('#board').isVisible(), false);
      return page.evaluate(() => window.seen.flew);
    };
    // Someone new has a name to write first.
    assert.equal(await opens('/', '#crossword-lead .lead-link'), 0);
    assert.ok(await page.locator('.plate textarea').isVisible());
    // The square for it comes out of the picture's first. The bar over that
    // stays as high as it was when the picture was fitted under it, and there's
    // nothing of the room to press yet.
    assert.deepEqual(await page.evaluate(() => [window.seen.rose, window.seen.bars.length, window.seen.tools]), [true, 1, false]);
    // Nor for anyone who comes by its link.
    await page.reload();
    await page.waitForSelector('.plate textarea');
    assert.equal(await page.evaluate(() => window.seen.tools), false);
    // It's one of theirs already.
    await page.goto(new URL('/', page.url()).href);
    assert.match(await page.locator('#crossword-lead .lead-link').getAttribute('href'), /^\/r\//);

    await page.evaluate(() => sessionStorage.setItem('named', 'yes'));
    for (const [path, at] of [['/', '#acrostic-lead .lead-link'], [monthOf(days[3]), `[data-date="${days[3]}"] .row-link`], [`/crosswords/${days[5]}`, '.lead-link']]) {
      assert.equal(await opens(path, at), 5, path);
      assert.ok(await page.locator('#start').isVisible());
    }
    // Start, as they're still landing.
    await page.goto(new URL(`/crosswords/${days[6]}`, page.url()).href);
    await page.locator('.lead-link').click();
    await page.waitForFunction(() => window.seen?.flew);
    await page.locator('#start').click({ force: true });
    await page.waitForFunction(() => document.body.dataset.phase === 'playing' && !document.body.hasAttribute('data-dealing'));
    assert.equal(await page.locator('.standin, .stood, .dealt').count(), 0);
    assert.ok(await page.locator('#board').isVisible());
  });

  test('acrostics have their own section, and keep their rooms in it', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0], days[4], days[8], days[11]]);
    assert.deepEqual(await sections(page), ['Daily crossword', 'Daily acrostic']);
    assert.deepEqual(await names(page, '.lead-link'), [
      `Play together: Puzzle for ${days[0]}. ${said(days[0], true)}`,
      `Play together: Acrostic for ${days[0]}. ${said(days[0], true)}, acrostic`,
    ]);
    assert.equal(await page.locator('.home .row').count(), 0, 'earlier ones are in the archives');

    // Each kind has an archive of its own, a month at a time.
    const archive = async (link, title) => {
      await page.click(link);
      await page.waitForSelector('.archive .row');
      assert.equal(await page.textContent('h1'), title);
      const titles = [];
      for (let older = true; older;) {
        titles.push(...await page.$$eval('.archive .row-title', (e) => e.map((x) => x.textContent)));
        older = await page.$eval('#older', (a) => a.pathname);
        if (older) await Promise.all([page.waitForURL(`**${older}`), page.click('#older')]);
        await page.waitForSelector('.archive .row');
      }
      await page.goto(new URL('/', page.url()).href);
      await page.waitForSelector('.lead-link');
      return titles;
    };
    assert.deepEqual(await archive('#all-acrostics', 'Acrostic archive'), [0, 4, 8, 11].map((n) => `Acrostic for ${days[n]}`));
    assert.deepEqual(await archive('#all-crosswords', 'Crossword archive'), days.map((d) => `Puzzle for ${d}`));

    // It's a link to its own page, which opens no room when it goes to another tab.
    assert.equal(await page.getAttribute('#acrostic-lead .lead-link', 'href'), `/acrostics/${days[0]}`);
    const tab = page.context().waitForEvent('page');
    await page.click('#acrostic-lead .lead-link', { modifiers: ['ControlOrMeta'] });
    const other = await tab;
    await other.waitForSelector('.lead-link');
    assert.equal(new URL(other.url()).pathname, `/acrostics/${days[0]}`);
    assert.equal(await other.evaluate(() => localStorage.getItem('xw.rooms')), null);
    await other.close();

    // Played from there, it's resumed from there, and isn't listed again.
    await page.click('#acrostic-lead .lead-link');
    await page.waitForURL(/\/r\//);
    const room = new URL(page.url()).pathname;
    await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('acrostic'));
    await page.goto(new URL('/', page.url()).href);
    await page.waitForSelector(`#acrostic-lead a[href="${room}"]`);
    assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Resume');
    assert.equal(await page.textContent('#acrostic-lead .row-detail'), signed(days[0]));
    assert.equal(await page.textContent('#acrostic-lead .went'), '0:00 so far');
    assert.match((await names(page, '#acrostic-lead .lead-link'))[0], /^Resume: Acrostic for .*\. .*, acrostic\. 0%$/);
    assert.match((await names(page, '#crossword-lead .lead-link'))[0], /^Play together: /);
    assert.ok(await page.isHidden('#games-shelf'));
  });

  test('your puzzles are the unfinished ones not shown above, and then only the way to the solved', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, []);
    await page.goto(new URL(monthOf(days[3]), page.url()).href);
    await page.locator('.archive .row a', { hasText: days[3] }).click();
    await page.waitForURL(/\/r\//);
    await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('Puzzle for'));
    await page.goto(new URL('/', page.url()).href);
    await page.waitForSelector('#mine a.row-link');
    assert.deepEqual(await sections(page), ['Daily crossword', 'Your puzzles']);
    assert.equal(await page.textContent('#mine .row-title'), `Puzzle for ${days[3]}`);
    assert.ok(await page.isVisible('#all-mine span'));

    // Solved, long enough ago that its room is gone. Written from a page
    // without the list: the home page may still be asking how the room is doing,
    // and would write the answer over it.
    const home = page.url();
    await page.goto(new URL('/llms.txt', home).href);
    await page.evaluate(() => {
      const list = JSON.parse(localStorage.getItem('xw.rooms'));
      for (const r of list) Object.assign(r, { gone: true, solved: { at: Date.now(), seconds: 90, score: 400 } });
      localStorage.setItem('xw.rooms', JSON.stringify(list));
    });
    await page.goto(home);
    await page.waitForSelector('.shelf.bare h2');
    assert.equal(await page.locator('#mine .row').count(), 0);
    // The whole line is the way there.
    await page.locator('#games-shelf .shelf-head').click({ position: { x: 4, y: 20 } });
    await page.waitForURL(/my-puzzles/);
    await page.waitForSelector('.archive .row');

    // They're by the month they were solved in, whatever day's puzzles they are.
    const solvedAt = [Date.UTC(2026, 10, 15), Date.UTC(2026, 10, 3), Date.UTC(2025, 10, 15)];
    await page.evaluate((solvedAt) => {
      const [r] = JSON.parse(localStorage.getItem('xw.rooms'));
      localStorage.setItem('xw.rooms', JSON.stringify(solvedAt.map((at, i) => ({ ...r, id: `${r.id}${i}`, solved: { ...r.solved, at } }))));
    }, solvedAt);
    await page.reload();
    await page.waitForSelector('.archive .row');
    assert.deepEqual(await page.$$eval('.months .shelf', (e) => e.map((s) => [s.querySelector('h2').textContent, s.querySelectorAll('.row').length])), [['Solved in November 2026', 2], ['Solved in November 2025', 1]]);
  });

  test('in a list a long title is all there, and names are never cut short', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, []);
    await page.route('**/api/room/**', (r) => r.abort());
    await page.evaluate(() => {
      const room = (id, title, more) => ({ id, title, author: 'Pat Doe', w: 15, h: 15, grid: '.'.repeat(225), elapsedMs: 754000, openedAt: 1, seenAt: Date.now() - Number(id), ...more });
      const all = ['Alexandra', 'Theodore', 'Bernadette'], solved = { at: Date.now(), seconds: 1540, score: 4215 };
      localStorage.setItem('xw.rooms', JSON.stringify([
        room('1', 'NY Times, Saturday, December 26, 2026 Themeless', { with: all }),
        room('2', 'Sunday Stroll', { with: ['Ana', 'Theo'] }),
        room('3', 'Another', { with: all, solved }),
        room('4', 'LA Times', { with: ['Ana'] }),
        room('5', 'The New York Times, Saturday, December 26, 2026: A Themeless', { with: ['Ana'] }),
      ]));
    });
    await page.goto(new URL('/my-puzzles', page.url()).href);
    await page.waitForSelector('.archive .row');
    const rows = async (width) => {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(100);
      return page.$$eval('.row', (rows) => rows.map((r) => {
        const title = r.querySelector('.row-title'), who = r.querySelector('.solvers'), less = who.querySelector('.less');
        const top = who.getBoundingClientRect().top, wide = (e) => e && Math.abs(e.getBoundingClientRect().top - top) < 2 && e.getBoundingClientRect().width > 1;
        // What's on the one line that shows: every name, the first, or how many.
        const all = who.querySelector('.all');
        const says = !less || wide(all) ? who.textContent : less.dataset[parseFloat(getComputedStyle(less, '::before').width) > 1 ? 'count' : 'first'];
        return {
          says, over: who.classList.contains('one') && who.scrollWidth > who.clientWidth,
          cut: title.scrollWidth > title.clientWidth || title.scrollHeight > title.clientHeight + 1,
          squares: 2 * r.getBoundingClientRect().height / r.querySelector('.thumb-box').getBoundingClientRect().height,
        };
      }));
    };
    const said = (list) => list.map((r) => r.says);
    const sizes = (list) => list.map((r) => Math.round(r.squares * 100) / 100);
    const wide = await rows(1200), phone = await rows(430), small = await rows(320);
    for (const list of [wide, phone, small]) assert.ok(list.every((r) => !r.cut && !r.over), JSON.stringify(list));
    assert.deepEqual(said(wide), ['with Alexandra, Theodore, and Bernadette', 'with Ana and Theo', 'with Ana', 'with Ana', 'with Alexandra, Theodore, and Bernadette']);
    assert.deepEqual(said(phone), ['with Alexandra and 2 others', 'with Ana and Theo', 'with Ana', 'with Ana', 'with 3 others']);
    assert.deepEqual(said(small), ['with 3 others', 'with Ana and Theo', 'with Ana', 'with Ana', 'with 3 others']);
    // Whole squares, so the pictures under it stay in them.
    for (const list of [wide, phone, small]) assert.deepEqual(sizes(list), [3, 3, 3, 3, 3]);
    assert.equal(Math.round(await page.$eval('.row:nth-child(4) .row-title', (e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))), 3, 'one of them three lines');
  });

  test('a puzzle that can’t be opened says so in its own section', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    await page.route('**/api/daily/acrostic/*', (r) => r.fulfill({ status: 503, json: { error: 'Not now.' } }));
    await page.click('#acrostic-lead .lead-link');
    await page.waitForSelector('#acrostic-shelf #status:text-is("Not now.")');
    assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play together');
  });

  test('in an archive it says so on its own row, in sight, till another is pressed', { timeout: 60_000 }, async (t) => {
    const many = Array.from({ length: 31 }, (_, i) => `2026-10-${31 - i}`.replace(/-(\d)$/, '-0$1'));
    const page = await visit(t, many, []);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(new URL('/crosswords', page.url()).href);
    const row = (n) => page.locator(`.row[data-date="${many[n]}"]`);
    await row(30).scrollIntoViewIfNeeded();
    const why = 'That puzzle isn’t available right now. Try again in a minute.';
    let answer;
    await page.route('**/api/daily/crossword/*', async (r) => { await new Promise((done) => { answer = done; }); await r.fulfill({ status: 503, json: { error: why } }); });
    const before = await row(30).boundingBox();
    await row(30).locator('a').focus();
    await page.keyboard.press('Enter');
    await row(30).locator('.row-state:text-is("Opening…")').waitFor();
    assert.equal((await row(30).boundingBox()).height, before.height, 'nothing moves as one opens');
    while (!answer) await page.waitForTimeout(10);
    answer();
    await row(30).locator('.row-error').waitFor();
    assert.equal(await row(30).locator('.row-error').textContent(), why);
    const after = await row(30).boundingBox();
    assert.equal(after.y, before.y);
    assert.ok(after.y + after.height <= 844, 'all of it is in sight');
    assert.ok(await row(30).locator('a').evaluate((b) => b === document.activeElement), 'and whoever pressed it is still on it');
    assert.match(await row(30).locator('a').getAttribute('aria-label'), /isn’t available right now/);
    assert.equal(await page.textContent('#status'), '');

    // Pressed at the very bottom of the window, it's still all in sight.
    await row(29).evaluate((e) => scrollBy(0, e.getBoundingClientRect().bottom - innerHeight));
    answer = null;
    await row(29).locator('a').click();
    await row(29).locator('.row-state').waitFor();
    assert.equal(await page.locator('.row-error').count(), 0, 'it’s gone once another is pressed');
    while (!answer) await page.waitForTimeout(10);
    answer();
    await row(29).locator('.row-error').waitFor();
    assert.equal(await page.locator('.row-error').count(), 1);
    const low = await row(29).boundingBox();
    assert.ok(low.y + low.height <= 845, `${low.y + low.height}`);
  });

  test('a day without a new acrostic leads with the last one, and its date', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[9]]);
    assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play together');
    assert.equal(await page.textContent('#acrostic-lead .row-detail'), signed(days[9]));
    assert.ok(await page.isHidden('#all-acrostics'), 'the only one there is');
  });

  test('a day’s puzzle has a page that plays it, then goes back to its room', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[2]]);
    const base = new URL('/', page.url()).href;
    await page.goto(`${base}acrostics/${days[2]}`);
    await page.waitForSelector('.lead-link');
    assert.equal(await page.locator('.plain').count(), 0);
    assert.equal(await page.textContent('h1'), `Acrostic for ${days[2]}`);
    assert.equal(await page.textContent('#when'), `${said(days[2])} · Acrostic`);
    assert.equal(await page.textContent('.lead-link .row-state'), 'Play together');
    await page.setViewportSize({ width: 390, height: 844 });
    await page.click('.lead-link .row-state'); // the button itself, so nothing is over it
    await page.waitForURL(/\/r\//);
    const room = new URL(page.url()).pathname;
    await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('acrostic'));
    await page.goto(`${base}acrostics/${days[2]}`);
    await page.waitForSelector(`#lead a[href="${room}"]`);
    await page.click('.top .back');
    await page.waitForSelector('.archive .row');
    assert.equal(await page.textContent('h1'), 'Acrostic archive');

    // And the ways to the puzzles before and after it.
    await page.goto(`${base}crosswords/${days[1]}`);
    assert.equal(await page.textContent('.lead-link .row-state'), 'Play together');
    assert.equal(await page.textContent('h1'), `Puzzle for ${days[1]}`);
    assert.deepEqual(await page.$$eval('.near a', (e) => e.map((a) => [a.rel, a.pathname])), [['prev', `/crosswords/${days[2]}`], ['next', `/crosswords/${days[0]}`]]);
    await page.click('.near [rel="next"]');
    await page.waitForURL(`**/crosswords/${days[0]}`);
    await page.waitForSelector('.lead-link');
    assert.equal(await page.locator('.near a').count(), 1);

    // Where sockets are blocked it asks before there's a room, and there never is one.
    const posts = [];
    page.on('request', (r) => { if (r.method() === 'POST') posts.push(new URL(r.url()).pathname); });
    await page.evaluate(() => localStorage.setItem('xw.name', '"Me"'));
    const dealt = () => page.waitForFunction(() => document.body?.dataset.phase === 'playing' && !document.body.hasAttribute('data-dealing'));
    const ask = page.locator('dialog', { hasText: 'WebSocket connection failed. Play alone?' });
    await page.evaluate(blockSockets);
    await page.click('.lead-link');
    if (process.env.SHOTS) {
      for (const colorScheme of ['light', 'dark']) {
        for (const width of [390, 1180]) {
          await page.emulateMedia({ colorScheme });
          await page.setViewportSize({ width, height: 760 });
          await ask.waitFor();
          await page.waitForTimeout(400); // its colors change slowly
          await page.screenshot({ path: `${process.env.SHOTS}/alone-${colorScheme}-${width}.png` });
        }
      }
    }
    await ask.getByText('Cancel').click();
    await page.locator('.lead-link .row-state', { hasText: /^Play together$/ }).waitFor();
    await page.goto(new URL(monthOf(days[1]), base).href);
    await page.evaluate(blockSockets);
    await page.click(`[data-date="${days[1]}"] a`);
    await ask.waitFor();
    await page.keyboard.press('Escape');
    await page.getByText('Opening…').waitFor({ state: 'hidden' });
    await page.locator(`[data-date="${days[1]}"] a:focus`).waitFor();
    await page.click(`[data-date="${days[1]}"] a`);
    await ask.getByRole('button', { name: 'Play alone' }).click();
    await page.click('#start');
    await dealt();
    await page.keyboard.type('CAT');
    await page.waitForFunction(() => document.body.hasAttribute('data-solved'));
    assert.deepEqual(posts, ['/api/log', '/api/log']);
    // Finished, it's sent in from here too, and is still this browser's.
    const game = new URL(page.url()).pathname, sent = page.waitForResponse((r) => r.url().endsWith(`/api/rooms/${game.slice(3)}`));
    await page.goto(base);
    assert.equal((await sent).status(), 201);

    // A file, the same.
    await page.evaluate(blockSockets);
    await page.setInputFiles('#file', { name: 'mine.ipuz', mimeType: 'application/json', buffer: Buffer.from(dailyIpuz(days[3], { title: 'Mine' })) });
    await ask.getByRole('button', { name: 'Play alone' }).click();
    await page.click('#start');
    await dealt();
    assert.equal(await page.textContent('#title'), 'Mine');
    await page.goto(base);
    await page.locator('#mine', { hasText: 'Mine' }).waitFor();
  });

  test('the home page is on the wordmark’s squares, whatever is on it', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    await page.route('**/api/room/*/summary', (r) => r.abort()); // the rooms are as they're written here
    const { crossword, acrostic } = await page.evaluate(async () => {
      const { puzzles } = await (await fetch('/api/daily')).json();
      return Object.fromEntries(['crossword', 'acrostic'].map((k) => [k, puzzles.find((p) => p.kind === k)]));
    });
    const room = (id, { title, author, width: w, height: h, kind, date }, more) => ({ id, title, author, w, h, kind, daily: date, elapsedMs: 754_000, openedAt: 1, seenAt: Date.now() - 7_200_000, ...more });
    const mine = (id) => room(id, { ...crossword, title: 'One of mine', date: null });
    const friends = ['Bartholomew', 'Maximiliana', 'Alexandrina', 'Theo'], everyone = [...friends, 'Persephone', 'Konstantin', 'Wilhelmina'];
    // Solved with them, a square each in turn.
    const solved = (id, puzzle, others = [], more = {}) => room(id, puzzle, {
      grid: puzzle.blocks.replaceAll('.', FILLED).replaceAll('#', BLOCK), own: [...puzzle.blocks].map((c, i) => (c === '#' ? '-' : i % (others.length + 1))).join(''), with: others,
      solved: {
        at: Date.now() - 90_000_000, seconds: 7540, score: 85, revealedSquares: 12,
        players: ['Me', ...others].map((name, i) => ({ name, color: COLORS[i], squares: 1, you: !i })),
      }, ...more,
    });
    const states = {
      fresh: [],
      started: [room('a', crossword, { with: friends }), room('b', acrostic, {}), mine('c')],
      solved: [solved('a', crossword, friends), solved('b', acrostic), mine('c'), mine('d')],
      gone: [solved('a', crossword, friends.slice(0, 2), { gone: true }), solved('b', acrostic, everyone, { gone: true })],
    };
    for (const [state, list] of Object.entries(states)) {
      await page.evaluate((list) => localStorage.setItem('xw.rooms', JSON.stringify(list)), list);
      await page.reload();
      await page.waitForSelector('.lead-link');
      await still(page);
      for (const width of [320, 360, 390, 430, 520, 639, 640, 1200]) {
        await page.setViewportSize({ width, height: 900 });
        for (const title of ['Go', 'Passing Acquaintance', 'A Misunderstanding', 'It’s the Most Wonderful Time of the Year']) {
          await page.$$eval('.lead .row-title', (e, title) => e.forEach((x) => { x.textContent = title; }), title);
          assert.deepEqual(await adrift(page), [], `${state}, ${width}px, ${title}`);
          assert.deepEqual(await crowded(page), [], `${state}, ${width}px, ${title}`);
        }
        // Whoever solved it is named, or at least counted, whole. A key is fitted
        // to its width in the frame after that changes.
        await page.evaluate(() => new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok))));
        const keys = await page.$$eval('.key', (all) => all.map((k) => [k.textContent, k.scrollWidth <= k.clientWidth]));
        assert.equal(keys.length, { solved: 1, gone: 2 }[state] ?? 0);
        for (const [says, whole] of keys) assert.ok(whole && /^You.|^\d people$/.test(says), `${state}, ${width}px: ${says}`);
      }
    }
    // On a page of their own too, each is a line for its title, its date and how
    // it went, whoever it was with, and so every picture is in a square.
    await page.evaluate((list) => localStorage.setItem('xw.rooms', JSON.stringify(list)), [...states.started, ...states.solved.map((r) => ({ ...r, id: `${r.id}2` }))]);
    await page.goto(new URL('/my-puzzles', page.url()).href);
    await page.waitForSelector('.archive .row');
    for (const width of [320, 390, 480, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      const off = await page.$$eval('.archive .thumb-box, .archive .shelf', ([first, ...rest]) => rest
        .map((e) => 2 * (e.getBoundingClientRect().top - first.getBoundingClientRect().top) / document.querySelector('.thumb-box').getBoundingClientRect().height)
        .filter((n) => Math.abs(n - Math.round(n)) > 0.02));
      assert.deepEqual(off, [], `rows in a list, ${width}px`);
    }
    // A day's own page and an archive's are on the squares too, with a picture of
    // any shape, and a day's column is in the middle.
    for (const list of [[], states.started, states.solved, states.gone]) {
      await page.evaluate((list) => localStorage.setItem('xw.rooms', JSON.stringify(list)), list);
      for (const path of [`/acrostics/${acrostic.date}`, '/acrostics', `/crosswords/${crossword.date}`]) {
        await page.goto(new URL(path, page.url()).href);
        await page.waitForSelector('.lead-link, .archive .row');
        await still(page);
        for (const width of [320, 390, 520, 640, 1200]) {
          await page.setViewportSize({ width, height: 900 });
          assert.deepEqual(await adrift(page), [], `${path}, ${list.length}, ${width}px`);
        }
      }
    }
    for (const width of [320, 390, 520, 1200]) {
      await page.setViewportSize({ width, height: 900 });
      const [left, right] = await page.$eval('.lead-link', (e) => { const r = e.getBoundingClientRect(); return [r.left, document.body.getBoundingClientRect().right - r.right]; });
      assert.ok(Math.abs(left - right) <= 1, `${width}px: ${left} and ${right}`);
    }
  });

  // The wordmark's words are only for fun, so what each looks like is seen to by
  // eye, and one more needs no test here. These are for what could get in the way
  // of the page: that nothing under one can be pressed, and all of it can after
  // (cover() in eggs/stage.mjs, for most of them); a phone's keyboard; the one that moves
  // the page and is typed into; and the list of those found.
  test('nothing under FIREFLIES can be pressed until they’re gone', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    const link = await page.locator('.lead-link').first().boundingBox();
    const at = [link.x + link.width / 2, link.y + link.height / 2];
    const pressable = () => page.evaluate(([x, y]) => !!document.elementFromPoint(x, y).closest('.lead'), at);
    assert.ok(await pressable());
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    await page.keyboard.type('FIREFLIES');
    await page.waitForFunction(() => document.body.lastElementChild.childElementCount > 8); // the swarm
    assert.ok(!await pressable());
    const { href } = new URL(page.url());
    await page.mouse.click(...at);
    assert.equal(await page.evaluate(() => document.activeElement.className), 'wordmark-keys');
    await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED');
    assert.equal(page.url(), href);
    assert.ok(await pressable());
  });

  test('a phone’s keyboard is put away before an egg plays, and a real one is left alone', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    // A keyboard that takes 300px while the field has the focus, and a moment to go.
    await page.evaluate(() => {
      window.keyboard = 0;
      const real = innerHeight;
      Object.defineProperty(visualViewport, 'height', { get: () => real - window.keyboard });
      const keys = document.querySelector('.wordmark-keys');
      keys.addEventListener('focus', () => { if (window.phone) window.keyboard = 300; });
      keys.addEventListener('blur', () => setTimeout(() => { window.keyboard = 0; }, 200));
      new MutationObserver(() => { if (document.querySelector('body > canvas')) window.seen ??= window.keyboard; }).observe(document.body, { childList: true });
    });
    const play = async (phone) => {
      await page.evaluate((phone) => { window.phone = phone; window.seen = undefined; }, phone);
      await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
      await page.keyboard.type('GRIDLINES');
      await page.waitForFunction(() => window.seen !== undefined);
      const now = await page.evaluate(() => [window.seen, document.activeElement.className]);
      // Gone back into as soon as it's over, while PALAVERED is still being typed.
      await page.waitForFunction(() => {
        if (document.querySelector('.hero.busy')) return false;
        document.querySelector('.wordmark-keys').focus();
        return document.querySelector('.wordmark').textContent !== '1PALAVERED';
      });
      await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark').matches('.wave'));
      assert.equal(await page.locator('.hero.lit').count(), 1, 'they’re back in');
      await page.evaluate(() => document.activeElement.blur());
      await page.waitForFunction(() => !window.keyboard);
      return now;
    };
    assert.deepEqual(await play(true), [0, '']);
    assert.deepEqual(await play(false), [0, 'wordmark-keys']);
  });

  test('CROSSWORD is a crossword, and its answer is the wordmark', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    page.setDefaultTimeout(10_000);
    await page.setViewportSize({ width: 390, height: 844 });
    await still(page);
    const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden])', (e) => e.map((x) => x.getBoundingClientRect().top));
    const around = () => page.evaluate(() => [document.querySelector('.hero').children.length, document.querySelectorAll('.wordmark *').length]);
    const before = [await tops(), await around()];
    const grid = () => page.$$eval('.wordmark b', (e) => e.map((b) => b.textContent || '.').join(''));
    const at = () => page.evaluate(() => [[...document.querySelectorAll('.wordmark span')].findIndex((s) => s.matches('.sel')), document.querySelector('.mini-clues .active b').textContent]);
    // Solved, it's the wordmark before it's over: the wave comes last.
    const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark').matches('.wave') && !document.querySelector('.mini-clues'));
    const square = (k) => page.locator('.wordmark span').nth(k);
    const begin = async () => {
      await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
      await page.keyboard.type('CROSSWORD');
      await page.waitForSelector('.mini-clues .active');
    };

    // The page makes room for it in whole squares, and is still on them. A phone's
    // keyboard is left up, as it's typed into.
    await begin();
    assert.equal(await page.evaluate(() => document.activeElement.className), 'wordmark-keys');
    await page.waitForFunction((top) => {
      const shelf = document.querySelector('.home > .shelf:not([hidden])');
      return !shelf.getAnimations().length && Math.abs(shelf.getBoundingClientRect().top - top) < 1;
    }, before[0][1] + 2 * 39);
    assert.deepEqual(await adrift(page), []);
    assert.equal(await page.locator('.mini-clues li').count(), 6);
    const label = () => page.getAttribute('.wordmark-keys', 'aria-label');
    assert.equal(await label(), '1 Across: Mate, in America. Square 1 of 3, empty.');

    // By the keys, as on the board: over what's filled, and on to the next clue.
    assert.deepEqual(await at(), [0, '1A']);
    await page.keyboard.type('pal');
    assert.deepEqual(await at(), [3, '4A']);
    await page.keyboard.press('Backspace');
    assert.equal(await grid(), 'PA.......');
    assert.deepEqual(await at(), [2, '1A']);
    await page.keyboard.press('Tab');
    await page.keyboard.press('Space');
    assert.deepEqual(await at(), [3, '1D']);
    // And by what a phone that doesn't name its keys puts in the field.
    await page.keyboard.insertText('A');
    assert.equal(await grid(), 'PA.A.....');
    assert.deepEqual(await at(), [6, '1D']);
    // A press goes to a square, or again turns there; on a clue, to its first gap.
    await square(4).click();
    await square(4).click();
    assert.deepEqual(await at(), [4, '4A']);
    await page.locator('.mini-clues li').nth(5).click();
    assert.deepEqual(await at(), [2, '3D']);

    // Full, but not right.
    await page.keyboard.type('LED');
    await square(4).click();
    await page.keyboard.type('X');
    await square(6).click();
    await page.keyboard.type('RE');
    await page.waitForSelector('.wordmark.miss');
    await page.waitForSelector('.wordmark:not(.miss)');
    assert.equal(await grid(), 'PALAXERED');
    await square(4).click();
    await page.keyboard.type('V');
    await back();
    assert.deepEqual([await tops(), await around()], before);

    // Left, it leaves nothing either.
    for (const leave of [() => page.keyboard.press('Escape'), () => page.click('.home', { position: { x: 2, y: 2 } })]) {
      await begin();
      await page.keyboard.type('PO');
      await leave();
      await back();
      assert.deepEqual([await tops(), await around()], before);
      assert.equal(await label(), '1 Across: Talked and talked, 9 letters');
    }
  });

  // Going between them, only what's under the top changes.
  test('About opens under the same top, and closes from where it was opened', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, []);
    const way = page.locator('.mark-way');
    const top = () => page.evaluate(() => ['.wordmark', '.mark-clue', '.home > .shelf, .about section'].flatMap((at) => {
      const r = document.querySelector(at).getBoundingClientRect();
      return [r.left, r.top, r.right];
    }));
    for (const width of [320, 390, 675, 676, 1100]) {
      await page.setViewportSize({ width, height: 844 });
      await still(page);
      const home = await top(), { x, width: w } = await way.boundingBox();
      await way.click();
      await page.waitForURL('**/about');
      assert.deepEqual(await top(), home, `${width}px`);
      const back = await way.boundingBox();
      assert.ok(Math.abs(back.x + back.width - x - w) < 0.1, `${width}px`);
      await way.click();
      await page.waitForSelector('.lead-link');
      assert.equal(new URL(page.url()).pathname, '/');
    }
    // Who made a puzzle is pressed by itself, though the puzzle is all round it.
    for (const width of [320, 1100]) {
      await page.setViewportSize({ width, height: 844 });
      await page.click('.lead .maker');
      await page.waitForURL('**/about#Crossbot');
      const { top, off } = await page.evaluate(() => {
        const sq = document.querySelector('.wordmark span + span').getBoundingClientRect().left - document.querySelector('.wordmark span').getBoundingClientRect().left;
        return {
          top: document.querySelector(':target').getBoundingClientRect().top,
          off: [...document.querySelectorAll('.about section')].filter((s) => Math.abs(s.offsetHeight / sq - Math.round(s.offsetHeight / sq)) > 0.05).map((s) => `${s.querySelector('h2').textContent} ${s.offsetHeight / sq}`),
        };
      });
      assert.ok(Math.abs(top) < 1, `${width}px: ${top}`);
      assert.deepEqual(off, [], `${width}px`);
      await page.goBack();
      await page.waitForSelector('.lead-link');
    }
    // It's out of the way of a clue that may need the line.
    await page.click('.mark-text');
    assert.ok(!await way.isVisible());
    await page.keyboard.press('Escape');
    assert.ok(await way.isVisible());
  });

  test('the wordmark asks for CROSSWORD first, and then opens those found, and a way to the next one’s clue', { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    page.setDefaultTimeout(10_000);
    const clue = page.locator('.mark-text'), more = page.locator('.mark-more'), another = page.locator('.finds-next');
    const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark').matches('.wave') && !document.querySelector('.hero.busy'));
    const lit = () => page.evaluate(() => !!document.querySelector('.hero.lit'));
    const mark = () => page.$$eval('.wordmark b', (e) => e.map((b) => b.textContent).join(''));
    const at = () => page.evaluate(() => document.activeElement.className);
    const found = () => page.$$eval('.finds button.emblem', (e) => e.map((b) => b.textContent));
    const kept = () => page.evaluate(() => JSON.parse(localStorage.getItem('xw.wordmark')));
    const seed = (kept) => page.evaluate((kept) => localStorage.setItem('xw.wordmark', JSON.stringify(kept)), kept);
    const again = async () => { await page.reload(); await page.waitForSelector('.lead-link'); await still(page); };
    const asks = (word) => `1A${EGGS[word][0]}`, OWN = '1ATalked and talked';

    // Going in clears it, for the first word's clue, and leaving puts it back.
    assert.equal(await clue.textContent(), OWN);
    assert.ok(!await lit());
    await clue.click();
    assert.equal(await at(), 'wordmark-keys');
    assert.ok(await lit());
    assert.deepEqual([await clue.textContent(), await mark()], [asks('CROSSWORD'), '']);
    assert.equal(await page.getAttribute('.wordmark-keys', 'aria-label'), `1 Across: ${EGGS.CROSSWORD[0]}, 9 letters`);
    assert.ok(!await more.isVisible());
    // A word that isn't the answer is wrong, though it's a word.
    await page.waitForFunction(() => performance.getEntriesByName(new URL('/static/words.txt', location.href).href).length);
    await page.keyboard.type('PINEAPPLE');
    await page.waitForSelector('.wordmark.miss');
    await page.keyboard.press('Escape');
    assert.ok(!await lit());
    assert.deepEqual([await clue.textContent(), await mark()], [OWN, 'PALAVERED']);

    // Answered, it's left as it is from then on, and the clue's end opens those found.
    await seed({ found: ['CROSSWORD'] });
    await again();
    assert.ok(!await more.isVisible());
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    assert.deepEqual([await clue.textContent(), await mark()], [OWN, 'PALAVERED']);
    assert.ok(await more.isVisible());
    await page.waitForFunction(() => performance.getEntriesByName(new URL('/static/words.txt', location.href).href).length);
    await page.keyboard.type('PINEAPPLE');
    await page.waitForSelector('.wordmark.taken');
    await page.keyboard.press('Escape');

    // The next clue; that one again if it was left; and the one after it if it's still up.
    const ask = async () => { await more.click(); await another.click(); return [await clue.textContent(), await mark(), await at(), await page.locator('.finds').isVisible()]; };
    const posed = (word) => [asks(word), '', 'wordmark-keys', false];
    await clue.click();
    assert.deepEqual(await ask(), posed(WORDS[1]));
    await page.keyboard.press('Escape');
    assert.deepEqual([await clue.textContent(), await mark()], [OWN, 'PALAVERED']);
    await clue.click();
    assert.deepEqual(await ask(), posed(WORDS[1]));
    assert.deepEqual(await ask(), posed(WORDS[2]));
    // After the last, those passed over; and it's kept.
    await seed({ found: ['CROSSWORD', WORDS[3]], clue: WORDS.at(-1) });
    await again();
    await clue.click();
    assert.deepEqual(await ask(), posed(WORDS.at(-1)));
    assert.deepEqual(await ask(), posed(WORDS[1]));
    assert.deepEqual(await ask(), posed(WORDS[2]));
    assert.deepEqual(await ask(), posed(WORDS[4]));
    assert.deepEqual(await kept(), { found: ['CROSSWORD', WORDS[3]], clue: WORDS[4] });

    // The page makes room for them in whole squares, which they're on.
    for (const width of [390, 1100]) {
      await page.setViewportSize({ width, height: 844 });
      for (const [n, says] of [[1, '1 found'], [WORDS.length, `All ${WORDS.length} found`]]) {
        await seed({ found: WORDS.slice(0, n) });
        await again();
        const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden])', (e) => e.map((x) => x.getBoundingClientRect().top));
        const before = await tops();
        assert.ok(!await more.isVisible());
        await clue.click();
        await more.click();
        await still(page);
        assert.equal(await page.textContent('.finds-count'), says);
        assert.equal(await another.count(), n === WORDS.length ? 0 : 1);
        assert.deepEqual(await found(), WORDS.slice(0, n));
        assert.deepEqual(await adrift(page), [], `${width}px, ${n} found`);
        await more.click();
        await still(page);
        assert.deepEqual(await tops(), before);
      }
    }

    // Pressed, one plays again. What another tab finds meanwhile is kept too.
    await seed({ found: ['CROSSWIND'] });
    await again();
    await clue.click();
    await more.click();
    await still(page);
    await seed({ found: ['CROSSWIND', 'COUNTDOWN'] });
    await page.click('.finds .emblem');
    await page.waitForSelector('.hero.busy');
    assert.ok(!await page.locator('.finds').isVisible());
    await back();
    assert.deepEqual((await kept()).found, ['CROSSWIND', 'COUNTDOWN']);

    // By the keyboard too, and the place isn't lost.
    await more.click();
    await still(page);
    await page.focus('.finds .emblem');
    await page.keyboard.press('Enter');
    await page.waitForSelector('.hero.busy');
    await back();
    assert.equal(await at(), 'wordmark-keys');
    assert.ok(await more.isVisible());
  });
});
