// End to end, under `wrangler dev`: what pages report, and what links and search
// engines get.
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { acrostic } from './acrostics.mjs';
import { connect } from './sockets.mjs';
import { createRoom, puzzle, start } from './wrangler.mjs';

test('pages report errors to the log, without what leads to a room', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  // The local limiter counts in windows on the clock's minutes; see the room
  // limit's test.
  const left = 60_000 - (Date.now() % 60_000);
  if (left < 15_000) await new Promise((r) => setTimeout(r, left + 100));
  const report = (body, headers = {}) => fetch(`${w.base}/api/log`, {
    method: 'POST',
    headers: { Origin: w.base, 'Content-Type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body),
  });

  // The Worker redacts what it's sent, whether or not the page did.
  const room = 'AbCdEfGhIjKlMnOpQrStUv';
  const res = await report({
    page: 'game',
    message: `Failed at ${w.base}/r/${room}`,
    stack: `draw@${w.base}/static/game.js:12:3\nconnect@${w.base}/ws?room=${room}&player=player1xyz&name=Zo%C3%AB:1:2`,
    source: `${w.base}/static/game.js:12:3`,
    extra: 'dropped',
  }, { 'User-Agent': 'TestBrowser/1.0' });
  assert.equal(res.status, 204);
  let logged;
  for (let i = 0; !(logged = w.log().match(/client error \{[^}]*\}/)) && i < 40; i++) await new Promise((r) => setTimeout(r, 100));
  assert.ok(logged, 'the report is logged');
  for (const kept of ['Failed at /r/_', 'draw@/static/game.js:12:3', 'connect@/ws:1:2', "source: '/static/game.js:12:3'", "ua: 'TestBrowser/1.0'"]) {
    assert.ok(logged[0].includes(kept), kept);
  }
  for (const gone of [room, 'player1xyz', 'Zo', '127.0.0.1', 'dropped']) assert.ok(!logged[0].includes(gone), gone);

  // Only JSON, from a page on this site.
  assert.equal((await report({ page: 'game' }, { Origin: 'https://elsewhere.example' })).status, 403);
  assert.equal((await report({ page: 'game' }, { Origin: 'null' })).status, 403);
  assert.equal((await report({ page: 'game' }, { 'Content-Type': 'text/plain' })).status, 415);
  assert.equal((await report('page=game', { 'Content-Type': 'application/x-www-form-urlencoded' })).status, 415);
  // A few KB of it, shaped like a report.
  assert.equal((await report({ page: 'game', message: 'x'.repeat(5000) })).status, 413);
  for (const bad of ['not json', 'null', { page: 'elsewhere' }, { page: 'home', message: { text: 'x' } }]) {
    assert.equal((await report(bad)).status, 400, JSON.stringify(bad));
  }

  // 20 a minute from one address; everything above that got past the Origin
  // and type checks counts.
  const codes = [];
  for (let i = 0; i < 15; i++) codes.push((await report({ page: 'home', message: `again ${i}` })).status);
  assert.deepEqual(codes.slice(0, 14), Array(14).fill(204));
  assert.equal(codes.at(-1), 429);
});

test('a room’s link unfurls as its puzzle, and search engines get only the public pages', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir);
  t.after(() => w.stop());
  const get = async (p) => {
    const res = await fetch(`${w.base}${p}`);
    return { res, body: await res.text() };
  };
  const meta = (html, attr) => html.match(new RegExp(`<meta ${attr} content="([^"]*)">`))?.[1];

  // Plain HTTP goes to HTTPS, wherever it was going; not here, where Cloudflare isn't in front.
  const insecure = await fetch(`${w.base}/r/x?a=1`, { headers: { 'CF-Visitor': '{"scheme":"http"}' }, redirect: 'manual' });
  assert.equal(insecure.status, 308);
  assert.ok(insecure.headers.get('location').endsWith('/r/x?a=1')); // wrangler dev puts its own address in for the site's
  const secure = await fetch(`${w.base}/`, { headers: { 'CF-Visitor': '{"scheme":"https"}' } });
  assert.equal(secure.status, 200);
  assert.match(secure.headers.get('strict-transport-security'), /max-age=\d+/);

  // The puzzle's title, author and grid, and nothing of who's there.
  const { roomId } = await (await createRoom(w.base, { ...puzzle, title: 'Cats & "Dogs" <b>' })).json();
  const ann = connect(w.base, roomId, 'Annabel');
  await ann.until((m) => m.t === 'welcome');
  let { res, body } = await get(`/r/${roomId}`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);
  assert.equal(res.headers.get('etag'), null);
  assert.ok(body.includes('<title>Cats &amp; "Dogs" &lt;b&gt;</title>'));
  assert.equal(meta(body, 'property="og:title"'), 'Cats & &quot;Dogs&quot; <b> · Crossword');
  assert.equal(meta(body, 'property="og:description"'), 'Solve it together · Me');
  assert.equal(meta(body, 'name="description"'), 'Solve it together · Me');
  assert.ok(!body.includes('Annabel'));
  const picture = `/r/${roomId}/grid.png`;
  assert.equal(meta(body, 'property="og:image"'), `https://palavered.com${picture}`);
  assert.equal(meta(body, 'property="og:image:alt"'), 'Crossword grid');
  const before = await fetch(`${w.base}${picture}`);
  assert.equal(before.status, 200);
  assert.equal(before.headers.get('content-type'), 'image/png');
  assert.equal(before.headers.get('x-robots-tag'), 'noindex');
  // The same picture however far the solve has got.
  const bytes = Buffer.from(await before.arrayBuffer());
  ann.send({ t: 'start' });
  ann.send({ t: 'set', seq: 1, cells: [[0, 0, 'C']] });
  while ((await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json()).grid !== '+..') await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(Buffer.from(await (await fetch(`${w.base}${picture}`)).arrayBuffer()), bytes);
  ann.ws.close();

  // A title that already says it's a crossword isn't told twice; no author, no trailing dot.
  const plain = await (await createRoom(w.base, { ...puzzle, title: 'Sunday Crossword', author: '' })).json();
  ({ body } = await get(`/r/${plain.roomId}`));
  assert.equal(meta(body, 'property="og:title"'), 'Sunday Crossword');
  assert.equal(meta(body, 'property="og:description"'), 'Solve it together');

  // An acrostic says it's one, and its answers and explanation stay behind.
  const sent = { ...acrostic(), title: 'Therefore', explanation: '“I think, therefore I am” — Faith' };
  const made = await (await createRoom(w.base, sent)).json();
  ({ body } = await get(`/r/${made.roomId}`));
  assert.equal(meta(body, 'property="og:title"'), 'Therefore · Acrostic');
  assert.equal(meta(body, 'property="og:image:alt"'), 'Acrostic grid');
  assert.equal((await get(`/r/${made.roomId}/grid.png`)).res.status, 200);
  const pub = (await get(`/api/room/${made.roomId}`)).body, sum = (await get(`/api/room/${made.roomId}/summary`)).body;
  assert.equal(JSON.parse(pub).kind, 'acrostic');
  assert.equal(JSON.parse(sum).kind, 'acrostic');
  for (const told of [body, pub, sum]) assert.ok(!/I think|Faith/.test(told));
  assert.deepEqual(parseIpuz((await get(`/api/room/${made.roomId}/ipuz`)).body), { ...sent, notes: '' });

  // No room: the player, which says so, as a 404.
  for (const id of ['A'.repeat(22), 'short']) {
    ({ res, body } = await get(`/r/${id}`));
    assert.equal(res.status, 404, id);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.ok(body.includes('id="error-modal"'));
    assert.equal(meta(body, 'property="og:title"'), 'Palavered');
    assert.equal(meta(body, 'property="og:image"'), 'https://palavered.com/static/preview.png');
    assert.equal((await get(`/r/${id}/grid.png`)).res.status, 404, id);
  }

  // A page for people at a path that isn't anything; JSON under /api/.
  ({ res, body } = await get('/nope'));
  assert.equal(res.status, 404);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.ok(body.includes('aria-label="Not found"'));
  ({ res, body } = await get('/api/nope'));
  assert.equal(res.status, 404);
  assert.deepEqual(JSON.parse(body), { error: 'Not found.' });
  assert.equal(res.headers.get('x-robots-tag'), 'noindex');

  // The home page and the archives are for search engines; the pages as files aren't.
  for (const p of ['/', '/crosswords', '/acrostics']) {
    ({ res, body } = await get(p));
    assert.equal(res.headers.get('x-robots-tag'), null, p);
    assert.equal(meta(body, 'property="og:image"'), 'https://palavered.com/static/preview.png', p);
  }
  assert.equal((await get('/static/index.html')).res.headers.get('x-robots-tag'), 'noindex');
  // Nor is the list of a browser's own rooms.
  assert.equal((await get('/my-puzzles')).res.headers.get('x-robots-tag'), 'noindex');
  ({ body } = await get('/robots.txt'));
  assert.match(body, /^Disallow:$/m, 'the API too, for AI agents');
  assert.ok(body.includes('Sitemap: https://palavered.com/sitemap.xml'));
  ({ res, body } = await get('/sitemap.xml'));
  assert.match(res.headers.get('content-type'), /^application\/xml/);
  assert.deepEqual([...body.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]), ['https://palavered.com/', 'https://palavered.com/crosswords']);

  // Icons where clients look for them, and the files the pages point to.
  for (const p of ['/favicon.ico', '/apple-touch-icon.png', '/apple-touch-icon-precomposed.png', '/static/preview.png']) {
    assert.equal((await get(p)).res.status, 200, p);
  }
  const manifest = JSON.parse((await get('/static/manifest.webmanifest')).body);
  for (const icon of manifest.icons) assert.equal((await get(icon.src)).res.status, 200, icon.src);
});

test('the old address sends pages to the new one, and the API still answers there', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, {}, undefined, 'crossword.dfrancour.dev');
  t.after(() => w.stop());
  const ask = (p, headers = {}, method = 'GET') => fetch(`${w.base}${p}`, { method, headers, redirect: 'manual' });
  const site = 'https://palavered.com';

  for (const p of ['/', '/?a=1&b=2', '/crosswords', '/acrostics', '/crosswords/2026-01-02', '/acrostics/2026-01-02?x=1', '/my-puzzles', '/r/AbCdEfGhIjKlMnOpQrStUv', '/sitemap.xml']) {
    for (const method of ['GET', 'HEAD']) {
      const res = await ask(p, {}, method);
      assert.equal(res.status, 308, `${method} ${p}`);
      assert.equal(res.headers.get('location'), `${site}${p}${p === '/sitemap.xml' ? '' : '#moved'}`);
      assert.equal(res.headers.get('cache-control'), 'no-store', 'or it couldn’t be taken back');
    }
  }
  // A link pressed on one of its own pages goes too; what a page fetches for
  // itself during a call can't (client/visit.mjs).
  // Node's fetch always says its mode is cors.
  const from = (mode) => new Promise((r) => { http.get(w.base, { headers: { 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Mode': mode } }, (res) => { res.resume(); r(res.statusCode); }); });
  assert.equal(await from('navigate'), 308);
  assert.equal(await from('cors'), 200);

  // Without TLS, it's to the same place with it first.
  const insecure = await ask('/r/x?a=1', { 'CF-Visitor': '{"scheme":"http"}' });
  assert.equal(insecure.headers.get('location'), `${w.base}/r/x?a=1`); // as wrangler dev has its own address

  // The API answers here, with the new address, and a page that was open plays on.
  const res = await createRoom(w.base, puzzle);
  assert.equal(res.status, 201);
  const { roomId, url } = await res.json();
  assert.equal(url, `${site}/r/${roomId}`);
  for (const p of [`/r/${roomId}/grid.png`, `/api/room/${roomId}`, '/api/daily', '/move', '/llms.txt', '/robots.txt', '/static/game.js', '/core/grid.mjs']) {
    assert.equal((await ask(p)).status, 200, p);
  }
  const ann = connect(w.base, roomId, 'Ann');
  await ann.until((m) => m.t === 'welcome');
  ann.ws.close();
});
