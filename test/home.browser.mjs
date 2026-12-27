// The home page's sections, in a real browser: as it is with only crosswords, and
// with acrostics in a section of their own. And one day's puzzle on its own page.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { dayBefore, today } from '../core/daily.mjs';
import { fakeRepo, publish } from './repo.mjs';
import { start } from './wrangler.mjs';

const days = [today()];
while (days.length < 12) days.push(dayBefore(days.at(-1)));

// A page on a site with these published. Fails on any error in it.
async function visit(t, crosswords, acrostics) {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-home-'));
  const repo = await fakeRepo();
  publish(repo, crosswords, { acrostics });
  const w = await start(dir, { DAILY_SOURCE: repo.base });
  const browser = await chromium.launch();
  t.after(async () => { await browser.close(); await w.stop(); await repo.close(); await rm(dir, { recursive: true, force: true }); });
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
// A date as the page says it, short and in full.
const said = (day, long) => new Date(`${day}T12:00:00Z`).toLocaleDateString('en-US', long
  ? { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' }
  : { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
const names = (page, at) => page.$$eval(at, (e) => e.map((x) => x.getAttribute('aria-label')));

test('with only crosswords there’s no section for acrostics', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, []);
  assert.deepEqual(await sections(page), ['Crosswords'], 'nor for puzzles of their own, before there are any');
  assert.deepEqual(await names(page, '.lead-link'), [`Play: Puzzle for ${days[0]}. ${said(days[0], true)}`]);
  assert.ok(await page.isVisible('#open'));
});

test('a new puzzle’s picture grows into its room, and its lobby’s names come out of it', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.addInitScript(() => {
    if (sessionStorage.getItem('named')) localStorage.setItem('xw.name', '"Robin"');
    window.seen = { stood: false, flew: 0 };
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
  // It's one of theirs already.
  await page.goto(new URL('/', page.url()).href);
  assert.match(await page.locator('#crossword-lead .lead-link').getAttribute('href'), /^\/r\//);

  await page.evaluate(() => sessionStorage.setItem('named', 'yes'));
  for (const [path, at] of [['/', '#acrostic-lead .lead-link'], ['/crosswords', `[data-date="${days[3]}"] .row-link`], [`/crosswords/${days[5]}`, '.lead-link']]) {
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
  assert.deepEqual(await sections(page), ['Crosswords', 'Acrostics']);
  assert.deepEqual(await names(page, '.lead-link'), [
    `Play: Puzzle for ${days[0]}. ${said(days[0], true)}`,
    `Play: Acrostic for ${days[0]}. ${said(days[0], true)}, acrostic`,
  ]);
  assert.equal(await page.locator('.home .row').count(), 0, 'earlier ones are in the archives');

  // Each kind has an archive of its own.
  const archive = async (link, title) => {
    await page.click(link);
    await page.waitForSelector('.archive .row');
    assert.equal(await page.textContent('h1'), title);
    const titles = await page.$$eval('.archive .row-title', (e) => e.map((x) => x.textContent));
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
  assert.equal(await page.textContent('#acrostic-lead .row-detail'), said(days[0]));
  assert.equal(await page.textContent('#acrostic-lead .went'), '0:00 so far');
  assert.match((await names(page, '#acrostic-lead .lead-link'))[0], /^Resume: Acrostic for .*\. .*, acrostic\. 0%$/);
  assert.match((await names(page, '#crossword-lead .lead-link'))[0], /^Play: /);
  assert.ok(await page.isHidden('#games-shelf'));
});

test('your puzzles are the unfinished ones not shown above, and then only the way to the solved', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, []);
  await page.click('#all-crosswords');
  await page.locator('.archive .row a', { hasText: days[3] }).click();
  await page.waitForURL(/\/r\//);
  await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('Puzzle for'));
  await page.goto(new URL('/', page.url()).href);
  await page.waitForSelector('#mine a.row-link');
  assert.deepEqual(await sections(page), ['Crosswords', 'Your puzzles']);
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
  assert.deepEqual(await page.$$eval('.archive .shelf', (e) => e.map((s) => [s.querySelector('h2').textContent, s.querySelectorAll('.row').length])), [['Solved in November 2026', 2], ['Solved in November 2025', 1]]);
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
        squares: r.getBoundingClientRect().height / r.querySelector('.thumb-box').getBoundingClientRect().height,
      };
    }));
  };
  const said = (list) => list.map((r) => r.says);
  const sizes = (list) => list.map((r) => Math.round(r.squares * 100) / 100);
  const wide = await rows(1200), phone = await rows(390), small = await rows(320);
  for (const list of [wide, phone, small]) assert.ok(list.every((r) => !r.cut && !r.over), JSON.stringify(list));
  assert.deepEqual(said(wide), ['with Alexandra, Theodore, and Bernadette', 'with Ana and Theo', 'with Ana', 'with Ana', 'with Alexandra, Theodore, and Bernadette']);
  assert.deepEqual(said(phone), ['with Alexandra and 2 others', 'with Ana and Theo', 'with Ana', 'with Ana', 'with 3 others']);
  assert.deepEqual(said(small), ['with 3 others', 'with Ana and Theo', 'with Ana', 'with Ana', 'with 3 others']);
  // Whole squares, so the pictures under it stay in them.
  assert.deepEqual(sizes(wide), [2, 2, 2, 2, 2]);
  assert.deepEqual(sizes(phone), [3, 2, 2, 3, 2]);
  assert.deepEqual(sizes(small), [3, 2, 2, 3, 2]);
  assert.equal(Math.round(await page.$eval('.row:nth-child(4) .row-title', (e) => e.getBoundingClientRect().height / parseFloat(getComputedStyle(e).lineHeight))), 3, 'one of them three lines');
});

test('a puzzle that can’t be opened says so in its own section', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.route('**/api/daily/acrostic/*', (r) => r.fulfill({ status: 503, json: { error: 'Not now.' } }));
  await page.click('#acrostic-lead .lead-link');
  await page.waitForSelector('#acrostic-shelf #status:text-is("Not now.")');
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play');
});

test('in an archive it says so on its own row, in sight, till another is pressed', { timeout: 60_000 }, async (t) => {
  const many = [...days];
  while (many.length < 40) many.push(dayBefore(many.at(-1)));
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
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play');
  assert.equal(await page.textContent('#acrostic-lead .row-detail'), said(days[9]));
  assert.ok(await page.isHidden('#all-acrostics'), 'the only one there is');
});

test('a day’s puzzle has a page that plays it, then goes back to its room', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[2]]);
  const base = new URL('/', page.url()).href;
  await page.goto(`${base}acrostics/${days[2]}`);
  await page.waitForSelector('.lead-link');
  assert.equal(await page.locator('.plain').count(), 0);
  assert.equal(await page.textContent('.lead .row-title'), `Acrostic for ${days[2]}`);
  assert.equal(await page.textContent('.lead .row-state'), 'Play');
  await page.click('.lead-link');
  await page.waitForURL(/\/r\//);
  const room = new URL(page.url()).pathname;
  await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('acrostic'));
  await page.goto(`${base}acrostics/${days[2]}`);
  await page.waitForSelector(`#lead a[href="${room}"]`);
  await page.click('#all');
  await page.waitForSelector('.archive .row');
  assert.equal(await page.textContent('h1'), 'Acrostic archive');

  await page.goto(`${base}crosswords/${days[0]}`);
  assert.equal(await page.textContent('.lead .row-state'), 'Play');
});

// Where the page's parts are from the wordmark's first square, in squares:
// those that aren't on a line.
const adrift = (page) => page.evaluate(() => {
  const [a, b] = [...document.querySelectorAll('.wordmark span')].map((x) => x.getBoundingClientRect());
  const square = b.left - a.left, wrong = [];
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
  check('.lead .thumb-box', ['top', 'left', 'right']);
  check('.lead .row-state', ['top', 'bottom', 'left', 'right']);
  check('.row .thumb-box', ['top', 'bottom', 'left', 'right']);
  if (innerWidth >= 676) {
    check('.mark-clue', ['top', 'bottom']);
    check('.mark-clue b', ['left'], 0.5);
  }
  return wrong;
});
// Words of a big title that are broken in two, and text that runs into the
// picture beside it, or into the button under it.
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
    for (const el of lead.querySelectorAll('.row-detail, .went > *')) {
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
const still = (page) => page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));

test('the home page is on the wordmark’s squares, whatever is on it', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.route('**/api/room/*/summary', (r) => r.abort()); // the rooms are as they're written here
  const { crossword, acrostic } = await page.evaluate(async () => {
    const { puzzles } = await (await fetch('/api/daily')).json();
    return Object.fromEntries(['crossword', 'acrostic'].map((k) => [k, puzzles.find((p) => p.kind === k)]));
  });
  const room = (id, { title, author, width: w, height: h, kind, date }, more) => ({ id, title, author, w, h, kind, daily: date, elapsedMs: 754_000, openedAt: 1, seenAt: Date.now() - 7_200_000, ...more });
  const mine = (id) => room(id, { ...crossword, title: 'One of mine', date: null });
  const friends = ['Bartholomew', 'Maximiliana', 'Alexandrina', 'Theo'], solved = { at: Date.now() - 90_000_000, seconds: 7540, score: 4215, revealedSquares: 12 };
  const states = {
    fresh: [],
    started: [room('a', crossword, { with: friends }), room('b', acrostic, {}), mine('c')],
    solved: [room('a', crossword, { solved, with: friends }), room('b', acrostic, { solved }), mine('c'), mine('d')],
    gone: [room('a', crossword, { solved, gone: true }), room('b', acrostic, { solved, gone: true, with: friends })],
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
      .map((e) => (e.getBoundingClientRect().top - first.getBoundingClientRect().top) / document.querySelector('.thumb-box').getBoundingClientRect().height)
      .filter((n) => Math.abs(n - Math.round(n)) > 0.02));
    assert.deepEqual(off, [], `rows in a list, ${width}px`);
  }
  // A day's own page has the same column, in the middle.
  await page.goto(new URL(`/crosswords/${crossword.date}`, page.url()).href);
  await page.waitForSelector('.lead-link');
  for (const width of [320, 390, 520, 1200]) {
    await page.setViewportSize({ width, height: 900 });
    const [left, right] = await page.$eval('.lead-link', (e) => { const r = e.getBoundingClientRect(); return [r.left, document.documentElement.clientWidth - r.right]; });
    assert.ok(Math.abs(left - right) <= 1, `${width}px: ${left} and ${right}`);
  }
});

for (const [word, up] of [['GRIDLINES', 'body > canvas'], ['BLUEPRINT', '[data-egg="blueprint"]']]) {
  test(`${word} rules the squares the page is on, and moves nothing`, { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    await page.setViewportSize({ width: 390, height: 844 });
    await still(page);
    const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden]), .lead .thumb-box, .foot', (e) => e.map((x) => x.getBoundingClientRect().top));
    const before = await tops();
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    await page.keyboard.type(word);
    await page.waitForSelector(up, { state: 'attached' });
    assert.deepEqual(await adrift(page), []);
    await page.waitForSelector(up, { state: 'detached' });
    await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED');
    assert.deepEqual(await tops(), before);
  });
}

test('CHRISTMAS takes the wordmark for a tree, and leaves nothing behind', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
  const around = () => page.evaluate(() => [document.body.children.length, document.querySelectorAll('.wordmark *').length]);
  const before = await around();
  await page.keyboard.type('CHRISTMAS');
  // It's drawn over the page, dark, and then it's morning. An egg that fails just ends, so it has to last.
  await page.waitForFunction(() => document.querySelector('body > canvas')?.previousElementSibling.style.opacity === '1');
  await page.waitForTimeout(5000);
  assert.equal(await page.locator('body > canvas').count(), 1);
  await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED');
  assert.deepEqual(await around(), before);
  assert.equal(await page.getAttribute('.wordmark', 'style') || '', '');
});

test('WOODBLOCK prints the page where it is, and leaves nothing behind', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await still(page);
  const button = await page.locator('.row-state').first().boundingBox(); // clear of the wave
  const title = await page.locator('.lead .row-title').first().boundingBox();
  const around = () => page.evaluate(() => [document.body.children.length, document.querySelectorAll('.wordmark *').length]);
  const before = await around();
  const type = async () => {
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    await page.keyboard.type('WOODBLOCK');
  };
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark span').matches('.sel'));
  await type();
  await page.waitForSelector('body > canvas');
  // Its button in red, nearly all of it, as each print's grain is its own; and the title in ink.
  await page.waitForFunction(([button, title]) => {
    const print = document.querySelector('body > canvas');
    if (!print) return false;
    const copy = Object.assign(document.createElement('canvas'), { width: innerWidth, height: innerHeight }).getContext('2d');
    copy.drawImage(print, 0, 0, innerWidth, innerHeight);
    const { data: inked } = copy.getImageData(button.x + 4, button.y + 4, button.width - 8, button.height - 8);
    const red = inked.filter((v, i) => i % 4 === 0 && v > 150 && v - inked[i + 1] > 70).length / (inked.length / 4);
    const { data } = copy.getImageData(title.x + title.width / 2, title.y, 60, title.height);
    const dark = data.some((v, i) => i % 4 === 0 && v < 60 && data[i + 1] < 60 && data[i + 2] < 80);
    return red > 0.75 && dark;
  }, [button, title], { polling: 200 });
  await back();
  assert.deepEqual(await around(), before);

  // With nothing to draw it on, the word is only typed back.
  await page.evaluate(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (kind, ...rest) { return kind === 'webgl' ? null : real.call(this, kind, ...rest); };
  });
  await type();
  await back();
  assert.deepEqual(await around(), before);
});

test('AMBERGRIS takes the page to the deep and back, and leaves nothing behind', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await still(page);
  const around = () => page.evaluate(() => [document.body.children.length, document.querySelectorAll('.wordmark *').length, document.querySelector('.home').textContent]);
  const before = await around();
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark span').matches('.sel'));
  await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
  await page.keyboard.type('AMBERGRIS');
  // The colors of the top of the screen, on average, and of a band across its middle.
  const seen = () => page.evaluate(() => {
    const sea = document.querySelector('body > canvas');
    if (!sea || sea.style.opacity !== '1') return null;
    const copy = Object.assign(document.createElement('canvas'), { width: 39, height: 84 }).getContext('2d');
    copy.drawImage(sea, 0, 0, 39, 84);
    return [[0, 10], [34, 12]].map(([y, h]) => {
      const { data } = copy.getImageData(0, y, 39, h);
      return [0, 1, 2].map((c) => data.reduce((sum, v, i) => (i % 4 === c ? sum + v : sum), 0) / (data.length / 4));
    });
  });
  const until = async (is) => {
    for (;;) {
      const now = await seen();
      if (now && is(...now)) return;
      await page.waitForTimeout(100);
    }
  };
  // Dark water with the whale, paler, in it; and then daylight, over the water.
  await until((top, middle) => top[2] < 110 && top[2] > top[0] * 2 && middle[0] > top[0] + 12);
  await until((top, middle) => top[0] > 110 && middle[2] < top[2]);
  await back();
  assert.deepEqual(await around(), before);
});

test('CATAMARAN draws its kolam on the page, and leaves nothing behind', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.setViewportSize({ width: 390, height: 844 });
  await still(page);
  const around = () => page.evaluate(() => [document.body.children.length, document.querySelectorAll('.wordmark *').length, document.querySelector('.wordmark').style.opacity, document.querySelector('.home').textContent]);
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark span').matches('.sel'));
  // The colors of the whole screen, on average: the sea before dawn, and then warm.
  const sea = (is) => page.waitForFunction((is) => {
    const el = document.querySelector('body > canvas');
    if (!el || el.style.opacity === '0') return false;
    const copy = Object.assign(document.createElement('canvas'), { width: 39, height: 84 }).getContext('2d');
    copy.drawImage(el, 0, 0, 39, 84);
    const { data } = copy.getImageData(0, 0, 39, 84);
    const [r, , b, a] = [0, 1, 2, 3].map((c) => data.reduce((sum, v, i) => (i % 4 === c ? sum + v : sum), 0) / (data.length / 4));
    return a > 250 && (is === 'night' ? b < 100 && b > r * 1.8 : r > 80 && r > b * 0.9);
  }, is, { polling: 100, timeout: 30_000 });
  const before = await around();
  await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
  await page.keyboard.type('CATAMARAN');
  await sea('night');
  await sea('day');
  await back();
  assert.deepEqual(await around(), before);

  // Without motion, one picture of it done.
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
  await page.keyboard.type('CATAMARAN');
  await sea('day');
  assert.equal(await page.evaluate(() => document.querySelector('.wordmark').style.opacity), '');
  await back();
  assert.deepEqual(await around(), before);
});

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
    await page.keyboard.type('CHRISTMAS');
    await page.waitForFunction(() => window.seen !== undefined);
    const now = await page.evaluate(() => [window.seen, document.activeElement.className]);
    await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark span').matches('.sel'));
    await page.evaluate(() => document.activeElement.blur());
    return now;
  };
  assert.deepEqual(await play(true), [0, '']);
  assert.deepEqual(await play(false), [0, 'wordmark-keys']);
});

test('TICTACTOE is a game to play, by taps or keys, until it’s left', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  const board = () => page.$$eval('.wordmark b', (e) => e.map((b) => b.textContent));
  const count = async (who) => (await board()).filter((v) => v === who).length;
  const marks = (x, o) => page.waitForFunction(([x, o]) => {
    const all = [...document.querySelectorAll('.wordmark b')].map((b) => b.textContent);
    return all.filter((v) => v === 'X').length === x && all.filter((v) => v === 'O').length === o;
  }, [x, o]);
  const empty = () => page.waitForFunction(() => [...document.querySelectorAll('.wordmark b')].every((b) => !b.textContent));
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark span').matches('.sel'));
  const begin = async () => {
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    await page.keyboard.type('TICTACTOE');
    await empty();
  };
  const square = (k) => page.locator('.wordmark span').nth(k);

  // Always their move first, and a taken square isn't one.
  await begin();
  assert.equal(await page.evaluate(() => [...document.querySelectorAll('.wordmark span')].findIndex((s) => s.matches('.sel'))), 4);
  await square(0).click();
  await marks(1, 1);
  await square(0).click();
  await page.waitForTimeout(700);
  assert.equal(await count('X'), 1);

  // On to the end, in whichever squares are free.
  const over = () => page.evaluate(() => !document.querySelector('.wordmark .sel'));
  while (!await over()) {
    const free = (await board()).indexOf('');
    if (free < 0) break;
    const x = await count('X');
    await square(free).click();
    await page.waitForFunction((x) => {
      const all = [...document.querySelectorAll('.wordmark b')].map((b) => b.textContent);
      return !document.querySelector('.wordmark .sel') || !all.includes('') || all.filter((v) => v === 'O').length > x;
    }, x);
    await page.waitForTimeout(400); // the result, if that was the end
  }
  // A move on the finished board starts another.
  await page.waitForTimeout(1000);
  await square(8).click();
  await marks(1, 1);
  assert.equal((await board())[8], 'X');
  await page.keyboard.press('Escape');
  await back();

  // By the keys, from the middle.
  await begin();
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('Enter');
  await marks(1, 1);
  assert.equal((await board())[0], 'X');
  // A press anywhere else leaves it.
  await page.click('.foot', { position: { x: 2, y: 2 } });
  await back();
});

test('CROSSWORD is a crossword, and its answer is the wordmark', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  page.setDefaultTimeout(10_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await still(page);
  const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden]), .foot', (e) => e.map((x) => x.getBoundingClientRect().top));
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
  for (const leave of [() => page.keyboard.press('Escape'), () => page.click('.foot', { position: { x: 2, y: 2 } })]) {
    await begin();
    await page.keyboard.type('PO');
    await leave();
    await back();
    assert.deepEqual([await tops(), await around()], before);
  }
});

test('nothing says there are words that do more until one’s found, and then the clue opens those found', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  page.setDefaultTimeout(10_000);
  const WORDS = 'CROSSWIND SCRAMBLED BACKWARDS NEWSPAPER THEMELESS TEAMMATES SPOTLIGHT CLOCKWISE AVALANCHE COUNTDOWN CONGALINE TICTACTOE WHIRLPOOL SHATTERED BLUEPRINT HEARTBEAT FIREFLIES WINGDINGS GRIDLINES CHRISTMAS WOODBLOCK AMBERGRIS CROSSWORD WATERFALL CATAMARAN'.split(' ');
  const clue = page.locator('.mark-text'), more = page.locator('.mark-more');
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark').matches('.wave') && !document.querySelector('.hero.busy'));
  const lit = () => page.evaluate(() => !!document.querySelector('.hero.lit'));
  const found = () => page.$$eval('.finds button', (e) => e.map((b) => b.textContent));
  const seed = (kept) => page.evaluate((kept) => localStorage.setItem('xw.wordmark', JSON.stringify(kept)), kept);
  const again = async () => { await page.reload(); await page.waitForSelector('.lead-link'); await still(page); };

  // Pressed, the clue is the way in. Lit while someone's there, and no more to it.
  assert.equal(await clue.textContent(), '1ATalked and talked');
  assert.ok(!await lit());
  await clue.click();
  assert.equal(await page.evaluate(() => document.activeElement.className), 'wordmark-keys');
  assert.ok(await lit());
  assert.ok(!await more.isVisible());
  await page.waitForFunction(() => performance.getEntriesByName(new URL('/static/words.txt', location.href).href).length);
  await page.keyboard.type('PINEAPPLE');
  await page.waitForSelector('.wordmark.taken');
  assert.ok(!await more.isVisible());
  assert.equal(await page.evaluate(() => localStorage.getItem('xw.wordmark')), null);
  await page.keyboard.press('Escape');
  assert.ok(!await lit());

  // One found: the end of the clue opens it, while someone's in the wordmark.
  await clue.click();
  await page.keyboard.type('HEARTBEAT');
  await page.waitForSelector('.hero.busy');
  await back();
  assert.ok(await more.isVisible());
  await page.keyboard.press('Escape');
  assert.ok(!await more.isVisible());

  // The page makes room for them in whole squares.
  for (const width of [390, 1100]) {
    await page.setViewportSize({ width, height: 844 });
    for (const [n, says] of [[1, '1 found'], [3, '3 found'], [7, '7 found'], [WORDS.length, `All ${WORDS.length} found`]]) {
      await seed({ found: WORDS.slice(0, n) });
      await again();
      const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden]), .foot', (e) => e.map((x) => x.getBoundingClientRect().top));
      const before = await tops();
      assert.ok(!await more.isVisible());
      await clue.click();
      await more.click();
      await still(page);
      assert.equal(await page.textContent('.finds p'), says);
      assert.deepEqual(await found(), WORDS.slice(0, n));
      assert.deepEqual(await adrift(page), [], `${width}px, ${n} found`);
      await more.click();
      await still(page);
      assert.deepEqual(await tops(), before);
    }
  }

  // Pressed, one plays again. What another tab finds meanwhile is kept too.
  await seed({ found: ['HEARTBEAT'] });
  await again();
  await clue.click();
  await more.click();
  await still(page);
  await seed({ found: ['HEARTBEAT', 'COUNTDOWN'] });
  await page.click('.finds button');
  await page.waitForSelector('.hero.busy');
  assert.ok(!await page.locator('.finds').isVisible());
  await back();
  assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('xw.wordmark')).found), ['HEARTBEAT', 'COUNTDOWN']);

  // By the keyboard too, and the place isn't lost.
  await more.click();
  await still(page);
  await page.focus('.finds button');
  await page.keyboard.press('Enter');
  await page.waitForSelector('.hero.busy');
  await back();
  assert.equal(await page.evaluate(() => document.activeElement.className), 'wordmark-keys');
  assert.ok(await more.isVisible());
});

const played = (page) => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1PALAVERED' && document.querySelector('.wordmark').matches('.wave') && !document.querySelector('.hero.busy'));

test('WATERFALL comes down over the page, and has something behind it', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  page.setDefaultTimeout(15_000);
  await page.setViewportSize({ width: 390, height: 700 });
  const around = () => page.evaluate(() => [document.body.children.length, scrollY, location.href]);
  const before = await around();
  await page.click('.mark-text');
  await page.keyboard.type('WATERFALL');
  const at = await page.waitForFunction(() => { const c = document.querySelector('canvas[data-x]'); return c && { x: +c.dataset.x, y: +c.dataset.y }; }).then((h) => h.jsonValue());
  await page.waitForTimeout(3500);
  // The pointer says the chest can be pressed, and says so of nothing else.
  const cursor = () => page.evaluate(({ x, y }) => getComputedStyle(document.elementFromPoint(x, y)).cursor, at);
  await page.mouse.move(at.x, 60);
  await page.waitForTimeout(1200);
  assert.equal(await cursor(), 'auto');
  await page.mouse.move(at.x, at.y, { steps: 5 });
  await page.waitForTimeout(1200);
  assert.equal(await cursor(), 'pointer');
  await page.mouse.down();
  await page.mouse.up();
  await page.waitForFunction(() => [...document.querySelectorAll('body > div')].filter((e) => e.textContent.length === 1).length > 20); // letters, out of it
  assert.equal(await cursor(), 'auto');
  await played(page);
  assert.deepEqual(await around(), before);

  // Whoever wants the page back has it, however much they move.
  await page.keyboard.type('WATERFALL');
  await page.waitForSelector('canvas[data-x]');
  await page.waitForTimeout(3000);
  await page.mouse.move(20, 60);
  await page.keyboard.press('Escape');
  await page.waitForSelector('canvas[data-x]', { state: 'detached', timeout: 4500 });
});
