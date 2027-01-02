// The installed app with no connection (docs/offline.md): a whole solve on the
// device, a game that becomes a room, a room as it was last seen, and a month.
import test from 'node:test';
import assert from 'node:assert/strict';
import { blockSockets, launch } from './browser.mjs';
import { gate } from './gate.mjs';
import { dealt, open, phase, square } from './boards.mjs';
import { dayBefore, today } from '../core/daily.mjs';
import { only } from './only.mjs';
import { fakeRepo, publish } from './repo.mjs';
import { createRoom, start, tempDir } from './wrangler.mjs';

test('the installed app', { timeout: 110_000 }, async (t) => {
  only(t);
  const repo = await fakeRepo();
  const day = today();
  publish(repo, [day, dayBefore(day), '2026-10-06', '2026-10-05'], { acrostics: [day] });
  const w = await start(tempDir('xw-offline-'), { DAILY_SOURCE: repo.base });
  const net = await gate(w.base), { base } = net;
  const b = await launch();
  t.after(async () => { await b.close(); await net.close(); await w.stop(); await repo.close(); });

  // Installed, with the pages and the newest puzzles on the device.
  const app = await b.newContext({ reducedMotion: 'reduce', viewport: { width: 1180, height: 760 }, ...(process.env.ENGINE !== 'webkit' && { permissions: ['clipboard-write'] }) });
  await app.addInitScript(() => {
    Object.defineProperty(navigator, 'standalone', { value: true });
    localStorage.setItem('xw.name', '"Me"');
  });
  app.setDefaultTimeout(7000);
  const page = await app.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(base);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const puzzles = () => page.evaluate(() => new Promise((done) => {
    const ask = indexedDB.open('palavered');
    ask.onsuccess = () => { const all = ask.result.transaction('puzzles').objectStore('puzzles').getAllKeys(); all.onsuccess = () => { ask.result.close(); done(all.result); }; };
  }));
  for (let i = 0; i < 200 && (await puzzles()).length < 2; i++) await page.waitForTimeout(50);
  assert.deepEqual(await puzzles(), [`acrostic/${day}`, `crossword/${day}`]);

  await t.test('a whole solve with no connection, and then a friend', async () => {
    await net.offline(app, true);
    await page.goto(base);
    await page.locator('.offline', { hasText: 'Offline' }).waitFor();
    await page.locator('#crossword-lead').getByText('Play offline').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/home-offline.png` });
    await page.click('#crossword-lead .lead-link');
    await page.click('#start');
    await dealt(page);
    const address = page.url(), canDelete = () => page.evaluate(() => [...document.querySelectorAll('[data-act="delete"]:not([hidden])')].map((b) => b.textContent));
    assert.deepEqual(await canDelete(), ['Delete puzzle']);
    await page.keyboard.type('CX');
    await page.click('[data-menu="help-menu"]');
    await page.click('#check-btn');
    await page.locator('.cell.wrong').waitFor();
    // The phone's locked for a minute, which is no part of the solve.
    await page.evaluate(() => {
      const show = (hidden) => { Object.defineProperty(document, 'hidden', { value: hidden, configurable: true }); document.dispatchEvent(new Event('visibilitychange')); };
      show(true);
      const real = Date.now;
      Date.now = () => real() + 60_000;
      show(false);
    });
    await page.waitForTimeout(1200);
    assert.match(await page.locator('#clock').textContent(), /^0:0\d$/);
    // A save that fails is said, and made once it can be.
    await page.evaluate(() => {
      const { put } = IDBObjectStore.prototype;
      IDBObjectStore.prototype.put = function () { this.transaction.abort(); };
      Object.assign(window, { mend: () => { IDBObjectStore.prototype.put = put; } });
    });
    await page.click('[data-menu="help-menu"]');
    await page.click('#check-btn');
    await page.locator('#notice').getByText('Can’t save this game.').waitFor();
    await page.evaluate(() => /** @type {any} */ (window).mend());
    await page.locator('#notice').getByText('Can’t save this game.').waitFor({ state: 'hidden' });
    // Gone and back, it's as it was.
    await page.reload();
    await dealt(page);
    await square(page, 1, 0).locator('.v', { hasText: 'X' }).waitFor();
    await square(page, 1, 0).click();
    // There's nobody to invite yet.
    await page.click('#invite-btn');
    await page.locator('#notice').getByText('Offline. Try that again when you’re back.').waitFor();
    await square(page, 1, 0).click();
    await net.offline(app, false);
    // Nor can there be where sockets are blocked, and the game stays as it is.
    await page.evaluate(blockSockets);
    await page.click('#invite-btn');
    await page.locator('#notice').getByText('Can’t invite: the WebSocket connection failed.').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/invite-blocked.png` });
    assert.deepEqual(await canDelete(), ['Delete puzzle']);
    await page.evaluate(() => /** @type {any} */ (window).unblock());
    // Opened in another tab while this one looks for a way: what that one has is the game.
    await page.evaluate(blockSockets, true);
    await page.click('#invite-btn');
    const other = await app.newPage();
    await other.goto(address);
    await dealt(other);
    await square(other, 1, 0).click();
    await other.keyboard.type('Y');
    await page.locator('#replaced-modal').waitFor();
    await page.evaluate(() => { const w = /** @type {any} */ (window); w.answer(); w.unblock(); });
    await page.locator('#notice').getByText('Inviting…').waitFor({ state: 'hidden' });
    assert.equal((await fetch(`${w.base}/api/room/${address.split('/').pop()}/summary`)).status, 404);
    await other.waitForTimeout(200); // saved
    await other.close();
    await page.click('#use-here');
    await square(page, 1, 0).locator('.v', { hasText: 'Y' }).waitFor();
    await square(page, 1, 0).click();
    await page.click('#invite-btn');
    await page.locator('#notice').getByText('Link copied').waitFor();
    assert.deepEqual(await canDelete(), ['Delete room']);

    const friend = await (await b.newContext({ reducedMotion: 'reduce' })).newPage();
    await friend.addInitScript(() => localStorage.setItem('xw.name', '"Pal"'));
    await friend.goto(address);
    await dealt(friend);
    await square(friend, 1, 0).locator('.v', { hasText: 'Y' }).waitFor();
    await square(page, 1, 0).click();
    await page.keyboard.type('AT');
    await friend.waitForFunction(() => document.body.hasAttribute('data-solved'));
    await page.waitForFunction(() => document.body.hasAttribute('data-solved'));
  });

  await t.test('a room that was open is as it was last seen, and what’s typed gets there after', async () => {
    await net.offline(app, false);
    const { roomId } = await (await createRoom(w.base, open(5))).json();
    const at = `${base}/r/${roomId}`;
    await page.goto(at);
    await page.click('#start');
    await dealt(page);
    await page.keyboard.type('AB');
    await page.waitForTimeout(300);
    await page.goto(base); // which keeps it
    await net.offline(app, true);
    await page.goto(at);
    await square(page, 1, 0).locator('.v', { hasText: 'B' }).waitFor();
    await page.locator('#notice').getByText('Offline. Keep typing.').waitFor();
    await square(page, 2, 0).click();
    await page.keyboard.type('C');
    await page.reload();
    await square(page, 2, 0).locator('.v', { hasText: 'C' }).waitFor();
    await net.offline(app, false);
    const pal = await (await b.newContext({ reducedMotion: 'reduce' })).newPage();
    await pal.addInitScript(() => localStorage.setItem('xw.name', '"Pal"'));
    await pal.goto(`${w.base}/r/${roomId}`); // who stays there
    await square(pal, 2, 0).locator('.v', { hasText: 'C' }).waitFor();
    await phase(page, 'playing');

    // Deleted while this one's away with more typed in it: what it has is still there to see.
    await net.offline(app, true);
    await page.reload();
    await page.locator('#notice').getByText('Offline. Keep typing.').waitFor();
    await square(page, 3, 0).click();
    await page.keyboard.type('D');
    pal.on('dialog', (d) => d.accept());
    await pal.evaluate(() => /** @type {HTMLElement} */ (document.querySelector('#delete-room')).click());
    await pal.getByRole('button', { name: 'Delete room' }).last().click();
    await pal.getByText('You deleted this room.').waitFor();
    await net.offline(app, false);
    await page.locator('#notice').getByText('This room is gone.').waitFor();
    await square(page, 3, 0).locator('.v', { hasText: 'D' }).waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/gone.png` });
    await page.goto(`${base}/my-puzzles`);
    await page.click(`a[href="/r/${roomId}"]`);
    await square(page, 3, 0).locator('.v', { hasText: 'D' }).waitFor();
  });

  await t.test('a month is put on the device, opens there, and is taken off', async () => {
    await net.offline(app, true);
    const october = `${base}/crosswords/2026-10`;
    await page.goto(october);
    await page.locator('.offline', { hasText: 'Offline' }).waitFor();
    // Back, the page knows without being opened again.
    await net.offline(app, false);
    const button = (says) => page.getByRole('button', { name: `${says}: October 2026`, exact: true });
    await button('Make available offline').click({ timeout: 3000 });
    await button('Available offline').waitFor();
    assert.deepEqual(await puzzles(), [`acrostic/${day}`, 'crossword/2026-10-05', 'crossword/2026-10-06', `crossword/${day}`]);
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/months.png` });
    await net.offline(app, true);
    await page.reload();
    await page.locator('[data-date="2026-10-05"] a:not([aria-disabled])').waitFor();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/months-off.png` });
    // The months since are there to step to, and what isn't on the device is dimmed.
    await page.goto(`${base}/crosswords/${dayBefore(day).slice(0, 7)}`);
    await page.locator(`[data-date="${dayBefore(day)}"] a[aria-disabled]`).waitFor();
    while (!page.url().endsWith('2026-10')) {
      const to = await page.getAttribute('#older', 'href');
      await Promise.all([page.waitForURL(`**${to}`), page.click('#older')]);
      await page.waitForSelector('.archive .row');
    }
    await page.click('[data-date="2026-10-05"] a');
    await page.click('#start');
    await dealt(page);
    // Finished there, how it was solved is sent in once there's a connection.
    await page.keyboard.type('CAT');
    await page.waitForFunction(() => document.body.hasAttribute('data-solved'));
    const game = page.url(), sent = async () => (await fetch(`${w.base}/api/room/${game.split('/').pop()}/summary`)).json();
    assert.equal((await sent()).solved, undefined);
    // Weeks later, rooms it has seen go from the device, and no game does.
    await page.evaluate(() => new Promise((done) => {
      const ask = indexedDB.open('palavered');
      ask.onsuccess = () => {
        const to = ask.result.transaction(['games', 'rooms'], 'readwrite');
        for (const name of ['games', 'rooms']) {
          const store = to.objectStore(name), all = store.getAll();
          all.onsuccess = () => { for (const it of all.result) store.put({ ...it, at: Date.now() - 30 * 86400_000 }); };
        }
        to.oncomplete = () => { ask.result.close(); done(null); };
      };
    }));
    await net.offline(app, false);
    await page.goto(base);
    await page.waitForFunction(() => new Promise((done) => {
      const ask = indexedDB.open('palavered');
      ask.onsuccess = () => { const n = ask.result.transaction('rooms').objectStore('rooms').count(); n.onsuccess = () => { ask.result.close(); done(n.result === 0); }; };
    }));
    for (let i = 0; i < 100 && !(await sent()).solved; i++) await page.waitForTimeout(50);
    assert.equal((await sent()).daily, '2026-10-05');
    // It's still here, and can be shown to someone.
    await page.goto(game);
    await page.waitForFunction(() => document.body.hasAttribute('data-solved'));
    await page.click('#invite-btn');
    await page.locator('#notice').getByText('Link copied').waitFor();
    assert.ok((await sent()).solved);
    // One that the browser has dropped doesn't stand for its puzzle for good.
    await net.offline(app, true);
    await page.goto(october);
    await page.click('[data-date="2026-10-06"] a');
    await page.click('#start');
    await dealt(page);
    await page.evaluate(() => new Promise((done) => {
      const ask = indexedDB.open('palavered');
      ask.onsuccess = () => { ask.result.transaction('games', 'readwrite').objectStore('games').clear().onsuccess = () => { ask.result.close(); done(null); }; };
    }));
    await page.reload();
    await page.getByText('Can’t reach Palavered').first().waitFor();
    await page.goto(october);
    await page.locator('[data-date="2026-10-06"] a[href^="/crosswords/"]').waitFor();
    await net.offline(app, false);
    await page.goto(october);
    await button('Available offline').click();
    await button('Make available offline').waitFor();
    assert.deepEqual(await puzzles(), [`acrostic/${day}`, `crossword/${day}`]);
  });
  assert.deepEqual(errors, []);
});
