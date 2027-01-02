// End to end, under `wrangler dev`: the daily puzzles, from a stand-in for their
// repository (repo.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { dayBefore, today } from '../core/daily.mjs';
import { toIpuz } from '../core/ipuz.mjs';
import { acrostic } from './acrostics.mjs';
import { dailyIpuz, entry, fakeRepo, indexOf, indexText, pathOf, publish } from './repo.mjs';
import { createRoom, puzzle, start, tempDir } from './wrangler.mjs';

const FRESH_MS = 1000; // DAILY_FRESH_SECONDS, below
const settle = () => new Promise((r) => setTimeout(r, FRESH_MS + 100));

test('daily puzzles: listed, opened as rooms, and served from the saved copy when the repository is down', { timeout: 120_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const vars = { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' };
  let w = await start(dir, vars);
  t.after(() => w.stop());
  const list = async (all = false) => (await fetch(`${w.base}/api/daily${all ? '/all' : ''}`)).json();
  // Each from its own address, so the per-minute limit on new rooms stays out of the way.
  let address = 0;
  const open = (date) => fetch(`${w.base}/api/daily/crossword/${date}`, { method: 'POST', headers: { 'CF-Connecting-IP': `10.0.0.${++address}` } });

  // Nothing published yet: an empty list, and nothing to open.
  const empty = await list();
  assert.deepEqual(empty.puzzles, []);
  assert.deepEqual(empty.more, { crossword: false, acrostic: false });
  assert.match(empty.today, /^\d{4}-\d{2}-\d{2}$/);
  assert.equal((await open('2026-01-02')).status, 404);

  // Nine days published, the newest without its file yet.
  const dates = Array.from({ length: 9 }, (_, i) => `2026-01-${String(9 - i).padStart(2, '0')}`);
  publish(repo, dates, { files: dates.slice(1) });
  await settle();
  const recent = await list();
  assert.deepEqual(recent.puzzles.map((p) => p.date), dates.slice(0, 7), 'the newest seven');
  assert.deepEqual(recent.more, { crossword: true, acrostic: false });
  assert.deepEqual(recent.puzzles[1], { kind: 'crossword', date: '2026-01-08', title: 'Puzzle for 2026-01-08', author: 'Crossbot', width: 3, height: 1, blocks: '...' });
  assert.equal((await list(true)).puzzles.length, 9);

  // Whole, for the installed app: those there are, and not again if they're the same.
  const whole = (of, headers = {}) => fetch(`${w.base}/api/daily/puzzles?of=${of}`, { headers });
  const got = await whole('crossword/2026-01-08,crossword/2025-01-08');
  assert.deepEqual((await got.json()).puzzles.map((p) => [p.kind, p.date, p.ipuz]), [['crossword', '2026-01-08', dailyIpuz('2026-01-08')]]);
  assert.deepEqual((await (await whole('crossword/2026-01-09')).json()), { puzzles: [] }, 'not there yet');
  assert.equal((await whole('crossword/2026-01-08', { 'If-None-Match': got.headers.get('ETag') })).status, 304);
  assert.equal((await whole('crossword/yesterday')).status, 400);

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
  assert.equal((await fetch(`${w.base}/api/daily/crossword/2026-01-08`)).status, 404, 'no GET of a puzzle');
  assert.equal((await fetch(`${w.base}/api/daily/sudoku/2026-01-08`, { method: 'POST' })).status, 405, 'not a kind');

  // An unchanged file is asked for with its ETag and isn't sent again.
  await settle();
  assert.equal((await open('2026-01-08')).status, 201);
  assert.ok(repo.log.some((r) => r.path === `/${pathOf('2026-01-08')}` && r.inm), 'asked with If-None-Match');

  // A puzzle that can't be read is refused, without using up a room.
  repo.files.set(pathOf('2026-01-07'), dailyIpuz('2026-01-07', { solution: [['C', 'A', '?']] }));
  assert.equal((await open('2026-01-07')).status, 503);

  // Nor is an acrostic in a crossword's place.
  repo.files.set(pathOf('2026-01-05'), JSON.stringify(toIpuz(acrostic())));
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
  repo.files.set('index.json', JSON.stringify({ schema_version: 3, puzzles: [] }));
  await settle();
  assert.equal((await list()).puzzles[0].date, '2026-01-10');
});

test('the home page comes with the newest puzzles and /crosswords with a month’s, and neither waits on the repository once it has today’s', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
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
  const index = (title) => indexText([entry(day, title), entry(dayBefore(day), 'Yesterday')]);
  repo.files.set('index.json', index('Ends </script><b>here'));
  await settle();
  ({ html, data } = await page());
  assert.deepEqual(data.puzzles.map((p) => [p.date, p.title]), [[day, 'Ends </script><b>here'], [dayBefore(day), 'Yesterday']]);
  assert.equal(data.today, day);
  assert.ok(!html.includes('</script><b>'));

  // /crosswords comes with the newest month's, and each month has its own address.
  const dates = [day];
  while (dates.length < 9) dates.push(dayBefore(dates.at(-1)));
  repo.files.set('index.json', indexText(dates.map((date) => entry(date, date))));
  await settle();
  const every = async () => (await (await fetch(`${w.base}/api/daily/all`)).json()).puzzles.length;
  for (let i = 0; i < 100 && await every() !== 9; i++) await new Promise((r) => setTimeout(r, 100));
  ({ res, data } = await page('/crosswords'));
  const { months } = data;
  assert.deepEqual(months, [...new Set(dates.map((d) => d.slice(0, 7)))]);
  for (const m of months) assert.deepEqual((await page(`/crosswords/${m}`)).data.puzzles.map((p) => p.date), dates.filter((d) => d.startsWith(m)));
  assert.deepEqual(data.puzzles.map((p) => p.date), dates.filter((d) => d.startsWith(months[0])));
  assert.equal(data.today, day);
  assert.equal(res.headers.get('etag'), null);
  ({ data } = await page());
  assert.equal(data.puzzles.length, 7);
  assert.deepEqual(data.more, { crossword: true, acrostic: false });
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

test('a day’s acrostic: listed after its crossword, and opened beside it', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const dates = Array.from({ length: 9 }, (_, i) => `2026-01-${String(9 - i).padStart(2, '0')}`);
  publish(repo, dates, { acrostics: ['2026-01-09', '2026-01-02'] });
  const w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' });
  t.after(() => w.stop());
  const open = (at) => fetch(`${w.base}/api/daily/${at}`, { method: 'POST' });
  const room = async (res) => {
    assert.equal(res.status, 201);
    const { roomId } = await res.json();
    return { roomId, text: await (await fetch(`${w.base}/api/room/${roomId}`)).text() };
  };

  const { puzzles, more } = await (await fetch(`${w.base}/api/daily`)).json();
  assert.deepEqual(puzzles.map((p) => `${p.date} ${p.kind}`).slice(0, 3), ['2026-01-09 crossword', '2026-01-09 acrostic', '2026-01-08 crossword']);
  assert.equal(puzzles.length, 9, 'the newest seven crosswords, and both acrostics');
  assert.deepEqual(more, { crossword: true, acrostic: false });
  assert.ok((await (await fetch(`${w.base}/sitemap.xml`)).text()).includes('/acrostics</loc><lastmod>2026-01-09<'));
  assert.match(await (await fetch(`${w.base}/acrostics`)).text(), /<h1[^>]*>Acrostic archive<.*Acrostic for 2026-01-02/s);
  assert.equal((await (await fetch(`${w.base}/api/daily/all`)).json()).puzzles.length, 11);

  // Both open for the one date, and the quotation stays on the server.
  const crossword = JSON.parse((await room(await open('crossword/2026-01-09'))).text);
  assert.equal(crossword.title, 'Puzzle for 2026-01-09');
  const { roomId, text } = await room(await open('acrostic/2026-01-09'));
  const pub = JSON.parse(text);
  assert.deepEqual([pub.kind, pub.daily, pub.title], ['acrostic', '2026-01-09', 'Acrostic for 2026-01-09']);
  assert.equal(pub.solution, undefined);
  assert.doesNotMatch(text, /think, therefore|Faith/);
  assert.match(await (await fetch(`${w.base}/r/${roomId}`)).text(), /<meta property="og:title" content="Acrostic for 2026-01-09">/);

  assert.equal((await open('acrostic/2026-01-08')).status, 404, 'a day with only a crossword');
  repo.files.set(pathOf('2026-01-02', 'acrostic'), dailyIpuz('2026-01-02'));
  assert.equal((await open('acrostic/2026-01-02')).status, 503, 'a crossword in its place');

  // Withdrawn by itself: the crossword stays.
  publish(repo, dates, { acrostics: ['2026-01-02'] });
  await settle();
  assert.equal((await open('acrostic/2026-01-09')).status, 404);
  assert.equal((await open('crossword/2026-01-09')).status, 201);
  // Its saved copy went with it: listed again without its file, there's nothing to open.
  repo.files.delete(pathOf('2026-01-09', 'acrostic'));
  repo.files.set('index.json', indexOf(dates, ['2026-01-09']));
  await settle();
  assert.equal((await open('acrostic/2026-01-09')).status, 503);

  // A day whose acrostic came out first is still waiting for its crossword, so
  // the index is checked before it's used, not after.
  const day = today();
  repo.files.set('index.json', indexOf([dayBefore(day)], [day]));
  await settle();
  const first = async () => (await (await fetch(`${w.base}/api/daily`)).json()).puzzles[0];
  assert.deepEqual([(await first()).kind, (await first()).date], ['acrostic', day]);
  repo.files.set('index.json', indexOf([day, dayBefore(day)], [day]));
  await settle();
  assert.deepEqual([(await first()).kind, (await first()).date], ['crossword', day]);
});

test('a new puzzle is fetched before anyone opens it, and the repository is asked no more than it need be', { timeout: 120_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const repo = await fakeRepo();
  t.after(() => repo.close());
  const asked = (at) => repo.log.filter((r) => r.path === `/${at}`);

  // The newest of each kind, and only those, refused the first time.
  const dates = ['2026-01-04', '2026-01-03', '2026-01-02', '2026-01-01'];
  const newest = [pathOf('2026-01-04'), pathOf('2026-01-03', 'acrostic')];
  publish(repo, dates, { acrostics: ['2026-01-03', '2026-01-01'] });
  repo.refuse = (at) => newest.includes(at) && asked(at).length === 1 && [503];
  let w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '1' });
  t.after(() => w.stop());
  const list = async () => (await (await fetch(`${w.base}/api/daily`)).json()).puzzles;
  const open = async (date, kind = 'crossword') => (await fetch(`${w.base}/api/daily/${kind}/${date}`, { method: 'POST' })).status;
  const until = async (is) => {
    for (let i = 0; i < 100 && !is(); i++) await new Promise((r) => setTimeout(r, 100));
    assert.ok(is());
  };

  await list();
  await until(() => newest.every((at) => asked(at).length === 2));
  await settle();
  repo.down = true;
  assert.equal(await open('2026-01-04'), 201);
  assert.equal(await open('2026-01-03', 'acrostic'), 201);
  assert.deepEqual([...new Set(repo.log.map((r) => r.path))].sort(), ['/index.json', ...newest.map((at) => `/${at}`)].sort());
  repo.down = false;

  // Another that's refused once while someone waits for it is asked for again...
  repo.refuse = (at) => at === pathOf('2026-01-03') && asked(at).length === 1 && [503];
  assert.equal(await open('2026-01-03'), 201);
  assert.equal(asked(pathOf('2026-01-03')).length, 2);
  // ...but not one that isn't there.
  repo.files.delete(pathOf('2026-01-02'));
  assert.equal(await open('2026-01-02'), 503);
  assert.equal(asked(pathOf('2026-01-02')).length, 1);

  // Told to slow down, it asks for nothing until the time given.
  repo.refuse = () => [429, { 'Retry-After': '4' }];
  await settle();
  repo.log.length = 0;
  assert.equal((await list()).length, 6);
  assert.equal(repo.log.length, 1);
  repo.refuse = null;
  await settle();
  assert.equal((await list()).length, 6);
  assert.equal(await open('2026-01-04'), 201, 'the saved copy');
  assert.equal(await open('2026-01-01'), 503, 'none saved');
  assert.equal(repo.log.length, 1);
  await new Promise((r) => setTimeout(r, 4000));
  assert.equal(await open('2026-01-01'), 201);

  // A copy that's been checked is still good after a restart.
  await w.stop();
  w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '300' });
  await list();
  await w.stop();
  repo.log.length = 0;
  w = await start(dir, { DAILY_SOURCE: repo.base, DAILY_FRESH_SECONDS: '300' });
  assert.equal((await list()).length, 6);
  assert.equal(await open('2026-01-01'), 201);
  assert.deepEqual(repo.log, []);
});
