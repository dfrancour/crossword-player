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

  // Played from there, it's resumed from there, and isn't listed again.
  await page.click('#acrostic-lead .lead-link');
  await page.waitForURL(/\/r\//);
  const room = new URL(page.url()).pathname;
  await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('acrostic'));
  await page.goto(new URL('/', page.url()).href);
  await page.waitForSelector(`#acrostic-lead a[href="${room}"]`);
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Resume');
  assert.ok((await page.textContent('#acrostic-lead .row-detail')).startsWith(`${said(days[0])} · `));
  assert.match(await page.textContent('#acrostic-lead .room-status'), / · 0:00( so far)?$/);
  assert.match((await names(page, '#acrostic-lead .lead-link'))[0], /^Resume: Acrostic for .*\. .*, acrostic\. 0%$/);
  assert.match((await names(page, '#crossword-lead .lead-link'))[0], /^Play: /);
  assert.ok(await page.isHidden('#games-shelf'));
});

test('your puzzles are the unfinished ones not shown above, and then only the way to the solved', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, []);
  await page.click('#all-crosswords');
  await page.locator('.archive .row button', { hasText: days[3] }).click();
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
  const line = await page.locator('#games-shelf .shelf-head').boundingBox();
  await page.mouse.click(line.x + 4, line.y + line.height / 2);
  await page.waitForURL(/my-puzzles/);
  await page.waitForSelector('.archive .row');
});

test('a puzzle that can’t be opened says so in its own section', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0]]);
  await page.route('**/api/daily/acrostic/*', (r) => r.fulfill({ status: 503, json: { error: 'Not now.' } }));
  await page.click('#acrostic-lead .lead-link');
  await page.waitForSelector('#acrostic-shelf #status:text-is("Not now.")');
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play');
});

test('a day without a new acrostic leads with the last one, and its date', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[9]]);
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play');
  assert.match(await page.textContent('#acrostic-lead .row-detail'), /\d · \d+ letters$/);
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

for (const word of ['GRIDLINES', 'BLUEPRINT']) {
  test(`${word} puts the page on the wordmark’s squares, and puts it back`, { timeout: 60_000 }, async (t) => {
    const page = await visit(t, days, [days[0]]);
    // Typed as the page opens, while its sections are still rising into place.
    await page.click('.wordmark-keys', { position: { x: 8, y: 20 } });
    await page.keyboard.type(word);
    await page.waitForFunction(() => {
      const [mark, ...parts] = [...document.querySelectorAll('.wordmark, .home > .shelf:not([hidden]), .lead .thumb-box')].map((x) => x.getBoundingClientRect().top);
      return parts.every((y) => { const n = (y - mark - 1) / 40; return Math.abs(n - Math.round(n)) < 0.02; });
    }, null, { timeout: 15_000 });
    await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1CROSSWORD');
    const tops = () => page.$$eval('.wordmark, .home > .shelf:not([hidden]), .lead .thumb-box, .foot', (e) => e.map((x) => x.getBoundingClientRect().top));
    const after = await tops();
    await page.reload();
    await page.waitForSelector('.lead-link');
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
    assert.deepEqual(after, await tops());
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
  await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1CROSSWORD');
  assert.deepEqual(await around(), before);
  assert.equal(await page.getAttribute('.wordmark', 'style') || '', '');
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
  await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1CROSSWORD');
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
    await page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1CROSSWORD' && document.querySelector('.wordmark span').matches('.sel'));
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
  const back = () => page.waitForFunction(() => document.querySelector('.wordmark').textContent === '1CROSSWORD' && document.querySelector('.wordmark span').matches('.sel'));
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
