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
const names = (page, at) => page.$$eval(at, (e) => e.map((x) => x.getAttribute('aria-label')));

test('with only crosswords there’s no section for acrostics', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, []);
  assert.deepEqual(await sections(page), ['Crosswords', 'Your puzzles']);
  assert.deepEqual(await names(page, '.lead-link'), [`Play today’s crossword: Puzzle for ${days[0]}. Today`]);
  assert.equal(await page.locator('#crosswords .row').count(), 6);
});

test('acrostics have their own section, and keep their rooms in it', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[0], days[4], days[8], days[11]]);
  assert.deepEqual(await sections(page), ['Crosswords', 'Acrostics', 'Your puzzles']);
  assert.deepEqual(await names(page, '.lead-link'), [
    `Play today’s crossword: Puzzle for ${days[0]}. Today`,
    `Play today’s acrostic: Acrostic for ${days[0]}. Today, acrostic`,
  ]);
  assert.equal(await page.locator('#crosswords .row').count(), 3);
  assert.deepEqual(await page.$$eval('#acrostics .row-title', (e) => e.map((x) => x.textContent)), [days[4], days[8]].map((d) => `Acrostic for ${d}`));
  assert.ok(await page.isVisible('#all-crosswords'));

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
  assert.deepEqual(await archive('#all-acrostics', 'All acrostics'), [0, 4, 8, 11].map((n) => `Acrostic for ${days[n]}`));
  assert.deepEqual(await archive('#all-crosswords', 'All crosswords'), days.map((d) => `Puzzle for ${d}`));

  // Played from there, it's resumed from there, and isn't listed again.
  await page.click('#acrostic-lead .lead-link');
  await page.waitForURL(/\/r\//);
  const room = new URL(page.url()).pathname;
  await page.waitForFunction(() => localStorage.getItem('xw.rooms')?.includes('acrostic'));
  await page.goto(new URL('/', page.url()).href);
  await page.waitForSelector(`#acrostic-lead a[href="${room}"]`);
  assert.equal(await page.locator('#acrostic-lead .row-state').count(), 0, 'no button once it has a room');
  assert.match(await page.textContent('#acrostic-lead .row-detail'), /^Today · /);
  assert.match((await names(page, '#acrostic-lead .lead-link'))[0], /^Today, acrostic: Acrostic for .*\. Resume · 0%$/);
  assert.match((await names(page, '#crossword-lead .lead-link'))[0], /^Play today’s crossword/);
  assert.equal(await page.locator('#mine .row').count(), 0);
});

test('a day without a new acrostic leads with the last one, and its date', { timeout: 60_000 }, async (t) => {
  const page = await visit(t, days, [days[9]]);
  assert.equal(await page.textContent('#acrostic-lead .row-state'), 'Play');
  assert.match(await page.textContent('#acrostic-lead .row-detail'), /\d · \d+ letters$/);
  assert.ok(await page.isHidden('#acrostics'), 'the only one there is');
  assert.ok(await page.isHidden('#all-acrostics'));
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
  assert.equal(await page.textContent('h1'), 'All acrostics');

  await page.goto(`${base}crosswords/${days[0]}`);
  assert.equal(await page.textContent('.lead .row-state'), 'Play today’s crossword');
});
