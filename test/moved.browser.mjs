// What a browser kept at the site's old address, brought to the new one by the
// first link followed from there (client/moved.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { launch } from './browser.mjs';
import { OLD, SITE, twoSites } from './two-sites.mjs';
import { createRoom, puzzle } from './wrangler.mjs';

const ID = 'ab'.repeat(12), OTHER = 'cd'.repeat(12);
const NOW = Date.now(), DAY = 86_400_000;
const solve = (at, score, seconds) => ({ at, score, seconds, revealedSquares: 0, difficulty: 'Monday', players: [] });
const room = (id, seenAt, more = {}) => ({ id, title: `Puzzle ${id}`, author: 'Zoë “Z” O’Hara', w: 15, h: 15, grid: '+'.repeat(225), elapsedMs: 5000, openedAt: seenAt - 1000, seenAt, ...more });
const solved = (id, seenAt, score, seconds) => room(id, seenAt, { solved: solve(seenAt, score, seconds), played: true, gone: true, own: '0'.repeat(225) });
const KEPT = {
  player: ID, name: 'Zoë', theme: 'dark',
  rooms: [solved('old2', NOW - DAY, 150, 400), solved('old1', NOW - 2 * DAY, 120, 300)],
  records: { score: { n: 150, id: 'old2', beat: 120 }, fastest: { 'Monday:15x15': { s: 300, id: 'old1', beat: null } } },
};

test('what a browser kept at the old address', { timeout: 60_000 }, async (t) => {
  const browser = await launch();
  t.after(() => browser.close());
  const sites = await twoSites();
  t.after(() => sites.stop());
  const { roomId } = await (await createRoom(sites.bases[new URL(SITE).host], puzzle)).json();

  // A browser with these kept at each. The page's errors fail its test.
  async function visitor(t, kept = {}) {
    const context = await browser.newContext({ proxy: sites.proxy, ignoreHTTPSErrors: true });
    t.after(() => context.close());
    const page = await context.newPage(), errors = [], asked = [];
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (r) => { if (r.isNavigationRequest()) asked.push(r.url().split('#')[0]); });
    t.after(() => assert.deepEqual(errors, []));
    for (const [site, all] of Object.entries(kept)) {
      await page.goto(`${site}/healthz`);
      await page.evaluate((all) => { for (const [k, v] of Object.entries(all)) localStorage.setItem(`xw.${k}`, JSON.stringify(v)); }, all);
    }
    asked.length = 0;
    // Follows a link, until the page it leads to has started and says so.
    const follow = async (url, path, started) => {
      await page.goto(url).catch((e) => { if (!/interrupted|ERR_ABORTED|cancel/i.test(e.message)) throw e; });
      await page.waitForURL(`${SITE}${path}`);
      await page.waitForSelector(started);
    };
    const has = (k) => page.evaluate((k) => JSON.parse(localStorage.getItem(`xw.${k}`)), k);
    return { page, asked, follow, has };
  }
  const HOME = '.home:not(:has(.plain))', LIST = '.archive .row';
  const ids = (rooms) => rooms.map((r) => r.id);

  await t.test('comes along, and the page is the one asked for', async (t) => {
    const { page, asked, follow, has } = await visitor(t, { [OLD]: KEPT });
    await follow(`${OLD}/my-puzzles?a=1`, '/my-puzzles?a=1', LIST);
    assert.deepEqual(asked, [`${OLD}/my-puzzles?a=1`, `${SITE}/my-puzzles?a=1`, `${OLD}/move`, `${SITE}/my-puzzles?a=1`]);
    for (const k of ['player', 'name', 'theme', 'rooms', 'records']) assert.deepEqual(await has(k), KEPT[k], k);
    assert.equal(await page.locator('.archive .row').count(), 2);
    assert.equal(await page.evaluate(() => document.documentElement.dataset.theme), 'dark');
    assert.equal(await page.evaluate(() => sessionStorage.length), 0);
    // Back is where they were before the link, not on the way.
    await page.goBack();
    assert.equal(page.url(), `${OLD}/healthz`);
    assert.deepEqual(await page.evaluate(() => JSON.parse(localStorage.getItem('xw.rooms')).length), 2, 'and it’s still there too');
  });

  await t.test('has them join a room as who they were, and only them', async (t) => {
    const { page, follow, has } = await visitor(t, { [OLD]: KEPT });
    const sockets = [];
    page.on('websocket', (ws) => sockets.push(new URL(ws.url())));
    await follow(`${OLD}/r/${roomId}`, `/r/${roomId}`, '#seats li');
    assert.deepEqual(sockets.map((u) => [u.host, u.searchParams.get('player'), u.searchParams.get('name')]), [[new URL(SITE).host, ID, 'Zoë']]);
    assert.deepEqual(ids(await has('rooms')), [roomId, 'old2', 'old1']);
  });

  await t.test('goes with what’s here already', async (t) => {
    const here = {
      player: OTHER, name: 'Zed',
      rooms: [solved('new1', NOW - 1000, 140, 200), { ...solved('old1', NOW - 3 * DAY, 1, 9999), title: 'Stale' }],
      records: { score: { n: 140, id: 'new1', beat: null }, fastest: { 'Monday:15x15': { s: 200, id: 'new1', beat: null } } },
    };
    const { follow, has } = await visitor(t, { [SITE]: here, [OLD]: KEPT });
    await follow(`${OLD}/`, '/', HOME);
    assert.deepEqual([await has('player'), await has('name'), await has('theme')], [OTHER, 'Zed', 'dark']);
    assert.deepEqual((await has('rooms')).map((r) => r.title), ['Puzzle new1', 'Puzzle old2', 'Puzzle old1']);
    assert.deepEqual(await has('records'), { score: KEPT.records.score, fastest: here.records.fastest });
  });

  await t.test('comes once: one forgotten here stays forgotten, and a later one still comes', async (t) => {
    const { page, follow, has } = await visitor(t, { [OLD]: KEPT });
    await follow(`${OLD}/`, '/', HOME);
    await page.evaluate(() => localStorage.setItem('xw.rooms', '[]'));
    await follow(`${OLD}/crosswords`, '/crosswords', '.archive');
    await page.waitForFunction(() => !location.hash);
    assert.deepEqual(await has('rooms'), []);
    await page.goto(`${OLD}/healthz`);
    await page.evaluate((r) => localStorage.setItem('xw.rooms', JSON.stringify([r, ...JSON.parse(localStorage.getItem('xw.rooms'))])), solved('late', Date.now() + 1000, 90, 500));
    await follow(`${OLD}/`, '/', HOME);
    assert.deepEqual(ids(await has('rooms')), ['late']);
  });

  await t.test('isn’t taken from a link anyone could make', async (t) => {
    const { page, asked, follow, has } = await visitor(t);
    const forged = { player: OTHER, name: 'Mallory', rooms: KEPT.rooms, records: null, at: NOW };
    for (const number of [undefined, null, '', 'guess']) {
      await page.goto('about:blank');
      await follow(`${SITE}/#moved=${encodeURIComponent(JSON.stringify({ ...forged, number }))}`, '/', HOME);
    }
    await page.goto('about:blank');
    await follow(`${SITE}/#moved=%`, '/', HOME);
    for (const k of ['player', 'name', 'rooms', 'moved']) assert.equal(await has(k), null, k);
    // Nor does the old address send it anywhere else.
    for (const to of ['https://example.com/x', '//example.com/x', 'javascript:alert(1)']) {
      asked.length = 0;
      await page.goto('about:blank');
      await follow(`${OLD}/move#${encodeURIComponent(JSON.stringify({ number: 'x', since: 0, to }))}`, '/', HOME);
      assert.deepEqual(asked.filter((u) => u !== 'about:blank'), [`${OLD}/move`, `${SITE}/`], to);
    }
  });

  await t.test('is nothing for someone new, and as much as fits for someone who’s played the most', async (t) => {
    const fresh = await visitor(t);
    await fresh.follow(`${OLD}/`, '/', HOME);
    assert.deepEqual([await fresh.has('name'), await fresh.has('rooms'), await fresh.has('records')], [null, [], null]);

    const players = Array.from({ length: 8 }, (_, i) => ({ name: `Player ${i}`, score: 100 + i, squares: 20, color: '#aabbcc', badges: ['first', 'fast', 'last'] }));
    const lots = Array.from({ length: 400 }, (_, i) => { const r = solved(`r${i}`, NOW - i * 1000, 100, 300); r.solved.players = players; return r; });
    const most = await visitor(t, { [OLD]: { ...KEPT, rooms: lots } });
    await most.follow(`${OLD}/`, '/', HOME);
    const got = await most.has('rooms');
    assert.ok(got.length > 200, `${got.length} of 400`);
    assert.deepEqual(got, lots.slice(0, got.length), 'the latest of them');
    assert.equal(await most.has('player'), ID);
    t.diagnostic(`${got.length} of 400 large rooms fit`);
  });
});
