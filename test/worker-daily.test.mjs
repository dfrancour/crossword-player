// End to end, under `wrangler dev`: the daily puzzles, from a stand-in for their
// repository (repo.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { dayBefore, today } from '../core/daily.mjs';
import { toIpuz } from '../core/ipuz.mjs';
import { acrostic } from './acrostics.mjs';
import { dailyIpuz, fakeRepo, publish } from './repo.mjs';
import { createRoom, puzzle, start } from './wrangler.mjs';

const FRESH_MS = 1000; // DAILY_FRESH_SECONDS, below
const settle = () => new Promise((r) => setTimeout(r, FRESH_MS + 100));

test('daily puzzles: listed, opened as rooms, and served from the saved copy when the repository is down', { timeout: 120_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const vars = { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' };
  let w = await start(dir, vars);
  t.after(() => w.stop());
  const list = async (all = false) => (await fetch(`${w.base}/api/daily${all ? '/all' : ''}`)).json();
  // Each from its own address, so the per-minute limit on new rooms stays out of the way.
  let address = 0;
  const open = (date) => fetch(`${w.base}/api/daily/${date}`, { method: 'POST', headers: { 'CF-Connecting-IP': `10.0.0.${++address}` } });

  // Nothing published yet: an empty list, and nothing to open.
  const empty = await list();
  assert.deepEqual(empty.puzzles, []);
  assert.equal(empty.more, false);
  assert.match(empty.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await open('2026-01-02')).status, 404);

  // Nine days published, the newest without its file yet.
  const dates = Array.from({ length: 9 }, (_, i) => `2026-01-${String(9 - i).padStart(2, '0')}`);
  publish(repo, dates, { files: dates.slice(1) });
  await settle();
  const recent = await list();
  assert.deepEqual(recent.puzzles.map((p) => p.date), dates.slice(0, 7), 'the newest seven');
  assert.equal(recent.more, true);
  assert.deepEqual(recent.puzzles[1], { date: '2026-01-08', title: 'Puzzle for 2026-01-08', author: 'Crossbot', width: 3, height: 1, blocks: '...' });
  assert.equal((await list(true)).puzzles.length, 9);

  // Opening one makes a room with the date, and the answers and the
  // explanation stay on the server.
  const res = await open('2026-01-08');
  assert.equal(res.status, 201);
  const { roomId } = await res.json();
  const pub = await (await fetch(`${w.base}/api/room/${roomId}`)).json();
  assert.equal(pub.daily, '2026-01-08');
  assert.equal(pub.title, 'Puzzle for 2026-01-08');
  assert.equal(pub.solution, undefined);
  assert.equal(pub.explanation, undefined);
  assert.equal((await (await fetch(`${w.base}/api/room/${roomId}/summary`)).json()).daily, '2026-01-08');
  // Its link unfurls with the day, rather than Crossbot's name.
  assert.match(await (await fetch(`${w.base}/r/${roomId}`)).text(), /<meta property="og:description" content="Solve it together · Thu, Jan 8">/);
  // It downloads with its date, in the file and its name.
  const file = await fetch(`${w.base}/api/room/${roomId}/ipuz`);
  assert.match(file.headers.get('content-disposition'), /filename="2026-01-08 Puzzle for 2026-01-08\.ipuz"/);
  assert.equal((await file.json()).date, '01/08/2026');

  assert.equal((await open('2026-01-09')).status, 503, 'listed, but its file isn’t there');
  assert.equal((await open('2026-01-10')).status, 404, 'not listed');
  assert.equal((await open('2026-02-30')).status, 404, 'not a date');
  assert.equal((await open('2026-1-8')).status, 405);
  assert.equal((await fetch(`${w.base}/api/daily/2026-01-08`)).status, 404, 'no GET of a puzzle');

  // An unchanged file is asked for with its ETag and isn't sent again.
  await settle();
  assert.equal((await open('2026-01-08')).status, 201);
  assert.ok(repo.log.some((r) => r.path === '/puzzles/2026/2026-01-08.ipuz' && r.inm), 'asked with If-None-Match');

  // A puzzle that can't be read is refused, without using up a room.
  repo.files.set('puzzles/2026/2026-01-07.ipuz', dailyIpuz('2026-01-07', { solution: [['C', 'A', '?']] }));
  assert.equal((await open('2026-01-07')).status, 503);

  // Nor is an acrostic: daily puzzles are crosswords.
  repo.files.set('puzzles/2026/2026-01-05.ipuz', JSON.stringify(toIpuz(acrostic())));
  assert.equal((await open('2026-01-05')).status, 503);

  // The repository goes down: the saved copies carry on, and only every so often is it asked again.
  repo.down = true;
  await settle();
  repo.log.length = 0;
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await open('2026-01-08')).status, 201);
  assert.equal((await open('2026-01-06')).status, 503, 'never fetched, so nothing saved');
  // One check, that is, unless this took longer than one is good for.
  const checks = repo.log.filter((r) => r.path === '/index.json').map((r) => r.at);
  assert.ok(checks.length, 'the index was checked');
  assert.ok(checks.every((at, i) => !i || at - checks[i - 1] >= FRESH_MS), `not one per request: ${checks.map((at) => at - checks[0])} ms`);

  // ...and they survive a restart.
  await w.stop();
  w = await start(dir, vars);
  assert.equal((await list()).puzzles.length, 7);
  assert.equal((await open('2026-01-08')).status, 201);

  // Back up, with a puzzle withdrawn and a new one published.
  repo.down = false;
  publish(repo, ['2026-01-10', ...dates.filter((d) => d !== '2026-01-08')], { files: ['2026-01-10'] });
  await settle();
  assert.equal((await list()).puzzles[0].date, '2026-01-10');
  assert.equal((await open('2026-01-08')).status, 404, 'withdrawn');
  assert.equal((await open('2026-01-10')).status, 201);

  // An index of a version this site doesn't know keeps the last good one.
  repo.files.set('index.json', JSON.stringify({ schema_version: 2, puzzles: [] }));
  await settle();
  assert.equal((await list()).puzzles[0].date, '2026-01-10');
});

test('the home page comes with the newest puzzles and /puzzles with them all, and neither waits on the repository once it has today’s', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' });
  t.after(() => w.stop());
  const page = async (at = '/') => {
    const res = await fetch(`${w.base}${at}`);
    const html = await res.text();
    const data = JSON.parse(html.match(/<script type="application\/json" id="daily-list">(.*?)<\/script>/s)[1]);
    return { res, html, data };
  };

  let { res, html, data } = await page();
  assert.deepEqual(data.puzzles, []);
  assert.equal(res.headers.get('etag'), null, 'changes with the list, so never a 304');
  assert.match(res.headers.get('content-security-policy'), /default-src 'self'/);

  // Today's and yesterday's, one with a title that tries to end the script.
  const day = today();
  const index = (title) => JSON.stringify({ schema_version: 1, puzzles: [
    { date: day, title, author: 'Crossbot', width: 3, height: 1, blocks: '...' },
    { date: dayBefore(day), title: 'Yesterday', author: 'Crossbot', width: 3, height: 1, blocks: '...' },
  ] });
  repo.files.set('index.json', index('Ends </script><b>here'));
  await settle();
  ({ html, data } = await page());
  assert.deepEqual(data.puzzles.map((p) => [p.date, p.title]), [[day, 'Ends </script><b>here'], [dayBefore(day), 'Yesterday']]);
  assert.equal(data.today, day);
  assert.ok(!html.includes('</script><b>'));

  // /puzzles comes with every one, as /api/daily/all has them.
  const dates = [day];
  while (dates.length < 9) dates.push(dayBefore(dates.at(-1)));
  repo.files.set('index.json', JSON.stringify({ schema_version: 1, puzzles: dates.map((date) => ({ date, title: date, author: 'Crossbot', width: 3, height: 1, blocks: '...' })) }));
  await settle();
  const every = async () => (await (await fetch(`${w.base}/api/daily/all`)).json()).puzzles.length;
  for (let i = 0; i < 100 && await every() !== 9; i++) await new Promise((r) => setTimeout(r, 100));
  ({ res, data } = await page('/puzzles'));
  assert.deepEqual(data.puzzles.map((p) => p.date), dates);
  assert.equal(data.today, day);
  assert.equal(res.headers.get('etag'), null);
  ({ data } = await page());
  assert.equal(data.puzzles.length, 7);
  assert.equal(data.more, true);
  repo.files.set('index.json', index('Ends </script><b>here'));
  await settle();
  for (let i = 0; i < 100 && await every() !== 2; i++) await new Promise((r) => setTimeout(r, 100));

  // It has today's, so a change is served from the next request on, not the
  // one that finds it due: that has the saved copy, with the repository yet to
  // answer. Had it waited, the check would have been given up on.
  repo.held = [];
  repo.files.set('index.json', index('Corrected'));
  await settle();
  assert.equal((await page()).data.puzzles[0].title, 'Ends </script><b>here', 'the saved copy');
  assert.equal(repo.dropped, 0, 'at once');
  const { held } = repo;
  repo.held = null;
  for (const answer of held) answer();
  let title;
  for (let i = 0; i < 100 && title !== 'Corrected'; i++) {
    await new Promise((r) => setTimeout(r, 100));
    title = (await (await fetch(`${w.base}/api/daily`)).json()).puzzles[0].title;
  }
  assert.equal(title, 'Corrected', 'checked after');
});

test('no daily source: no puzzles, and uploads work as before', { timeout: 60_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-worker-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { DAILY_SOURCE: '' });
  t.after(() => w.stop());
  assert.deepEqual((await (await fetch(`${w.base}/api/daily`)).json()).puzzles, []);
  assert.equal((await fetch(`${w.base}/api/daily/2026-01-02`, { method: 'POST' })).status, 404);
  assert.equal((await createRoom(w.base, puzzle)).status, 201);
});
