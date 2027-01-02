// End to end, under `wrangler dev`: what AI agents, search engines and anything
// else that doesn't run a page's scripts get: puzzle files posted as they are,
// the guide (client/llms.txt), a page for each daily puzzle, and the pages'
// lists as HTML.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { today } from '../core/daily.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { readPuzzle, warningsFor } from '../worker/read-puzzle.mjs';
import { acrostic } from './acrostics.mjs';
import { dailyIpuz, entry, fakeRepo, indexText, publish } from './repo.mjs';
import { puzzle, start, tempDir } from './wrangler.mjs';

const guide = await readFile(new URL('../client/llms.txt', import.meta.url), 'utf8');
const [example, acrosticExample] = [...guide.matchAll(/```json\n(\{\n {2}"version".*?)```/gs)].map((m) => m[1]);
const bytes = (s) => new TextEncoder().encode(s);

// CAT over ODE over WEB, as a .puz.
function puzFile() {
  const header = new Uint8Array(0x34);
  header.set(bytes('ACROSS&DOWN\0'), 2);
  header.set(bytes('1.3\0'), 0x18);
  header.set([3, 3, 6, 0, 1], 0x2c);
  const strings = ['Mini', 'Me', '', 'Pet', 'Bovine', 'Fuss', 'Tax time?', 'Poem', 'Net', ''];
  return new Uint8Array([...header, ...bytes('CATODEWEB---------'), ...strings.flatMap((s) => [...bytes(s), 0])]);
}

test('a puzzle is read by what’s in it, and what’s wrong with it is said', () => {
  assert.equal(readPuzzle(bytes(example)).words.length, 10);
  assert.deepEqual(readPuzzle(bytes(example)), readPuzzle(bytes(`ipuz(${example})`)));
  assert.deepEqual(readPuzzle(puzFile()).solution, [['C', 'A', 'T'], ['O', 'D', 'E'], ['W', 'E', 'B']]);
  assert.equal(readPuzzle(bytes(JSON.stringify(puzzle))).title, 'Test');
  const { words, solution, explanation } = readPuzzle(bytes(acrosticExample));
  assert.deepEqual(words.map((w) => w.cells), acrostic().words.map((w) => w.cells));
  assert.deepEqual(solution, acrostic().solution);
  assert.equal(explanation, '“I think, therefore I am.” — Faith');
  const wrong = (what, message) => assert.throws(() => readPuzzle(typeof what === 'string' ? bytes(what) : what), { message }, message);
  wrong('', 'Expected an .ipuz or .puz file. See /llms.txt.');
  wrong('a crossword, please', 'Expected an .ipuz or .puz file. See /llms.txt.');
  wrong(puzFile().slice(0, 60), 'This .puz file is cut short.');
  const change = (more) => JSON.stringify({ ...JSON.parse(example), ...more });
  wrong(change({ kind: ['http://ipuz.org/sudoku#1'] }), 'Only crossword and acrostic .ipuz files are supported.');
  wrong(change({ solution: undefined }), 'This .ipuz file has no solution, so it can’t be checked.');
});

test('clues that are missing are named', () => {
  const crossword = JSON.parse(example);
  assert.deepEqual(warningsFor(readPuzzle(bytes(example))), []);
  crossword.clues.Across.pop();
  crossword.clues.Down.shift();
  assert.deepEqual(warningsFor(parseIpuz(JSON.stringify(crossword))), ['No clue for 1 Down, 8 Across.']);
  assert.deepEqual(warningsFor(acrostic()), [], 'an acrostic’s other words never have any');
});

test('files post as they are, and the guide says how', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const w = await start(dir);
  t.after(() => w.stop());
  // As curl sends it: --data-binary calls anything a form.
  const post = async (body, status = 201) => {
    const res = await fetch(`${w.base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body });
    assert.equal(res.status, status);
    return res.json();
  };
  const made = await post(example);
  assert.deepEqual(made, { roomId: made.roomId, url: `https://palavered.com/r/${made.roomId}` });
  assert.equal((await fetch(`${w.base}${new URL(made.url).pathname}`)).status, 200);
  const file = await (await fetch(`${w.base}/api/room/${made.roomId}/ipuz`)).text();
  assert.deepEqual(parseIpuz(file), parseIpuz(example), 'as the reader has it');

  const puz = await post(puzFile());
  assert.equal((await (await fetch(`${w.base}/api/room/${puz.roomId}`)).json()).title, 'Mini');
  const played = await post(acrosticExample);
  assert.equal(played.warnings, undefined);
  const { kind, punctuation } = await (await fetch(`${w.base}/api/room/${played.roomId}`)).json();
  assert.equal(kind, 'acrostic');
  assert.deepEqual(punctuation, [{ x: 1, y: 3, after: '.' }]);
  assert.deepEqual((await post(dailyIpuz('2026-01-02', { clues: {} }))).warnings, ['No clue for 1 Across.']);
  assert.deepEqual(await post('nope', 400), { error: 'Expected an .ipuz or .puz file. See /llms.txt.' });

  // The guide, to whoever asks for it or for Markdown.
  const get = (at, accept) => fetch(`${w.base}${at}`, { headers: { Accept: accept } });
  const llms = await get('/llms.txt', '*/*');
  assert.match(llms.headers.get('content-type'), /^text\/plain; charset=utf-8/);
  assert.equal(await llms.text(), guide);
  for (const accept of ['text/markdown', 'text/markdown, text/html, */*', 'text/html;q=0.8, Text/Markdown']) {
    const res = await get('/', accept);
    assert.match(res.headers.get('content-type'), /^text\/markdown/, accept);
    assert.equal(await res.text(), guide);
  }
  for (const accept of ['*/*', 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8', 'text/html, text/markdown;q=0.5', 'text/markdown;q=0']) {
    const res = await get('/', accept);
    assert.match(res.headers.get('content-type'), /^text\/html/, accept);
    assert.equal(res.headers.get('vary'), 'Accept');
    assert.match(await res.text(), /<link rel="alternate" type="text\/markdown" href="\/llms.txt">/);
  }
});

test('each daily puzzle has a page, and the lists are there without scripts', { timeout: 60_000 }, async (t) => {
  const dir = tempDir('xw-worker-');
  const repo = await fakeRepo();
  t.after(() => repo.close());
  publish(repo, ['2026-01-02'], { acrostics: ['2026-01-02'] });
  const nasty = { ...entry('2026-01-03', 'Cats & <b>"Dogs"</b>'), blocks: '#..' };
  repo.files.set('index.json', indexText([nasty, entry('2026-01-02', 'Second'), entry('2025-12-31', 'Third'), entry('2026-01-02', 'A Quotation', 'acrostic')]));
  const w = await start(dir, { DAILY_SOURCE: repo.base });
  t.after(() => w.stop());
  const get = async (at) => {
    const res = await fetch(`${w.base}${at}`);
    return { res, body: await res.text() };
  };
  const meta = (html, attr) => html.match(new RegExp(`<(?:meta|link) ${attr} (?:content|href)="([^"]*)">`))?.[1];
  const links = (html) => [...html.matchAll(/<a href="([^"]+)">([^<]*)<\/a>/g)].map((m) => m[1]);

  const site = 'https://palavered.com';
  let { res, body } = await get('/crosswords/2026-01-03');
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-robots-tag'), null);
  assert.ok(body.includes('<title>Cats &amp; &lt;b&gt;"Dogs"&lt;/b&gt; · Crossword · January 3, 2026</title>'));
  assert.ok(body.includes('>Cats &amp; &lt;b&gt;"Dogs"&lt;/b&gt;</h1>'));
  assert.ok(body.includes('>Crossword · Saturday, January 3, 2026 · 3×1</span>'));
  assert.equal(meta(body, 'rel="canonical"'), `${site}/crosswords/2026-01-03`);
  assert.equal(meta(body, 'name="description"'), 'Daily crossword · Saturday, January 3, 2026 · 3×1');
  assert.equal(meta(body, 'property="og:image"'), `${site}/crosswords/2026-01-03/grid.png`);
  const data = JSON.parse(body.match(/id="daily-list">(.*?)<\/script>/s)[1]);
  assert.deepEqual([data.today, data.puzzles.map((p) => p.title)], [today(), [nasty.title]], 'only its own');
  assert.match((await get('/crosswords/2026-01-02')).body, /href="\/crosswords\/2025-12-31" rel="prev".*href="\/crosswords\/2026-01-03" rel="next" aria-label="Next: Cats &#38; &#60;b&#62;/s);

  ({ body } = await get('/acrostics/2026-01-02'));
  assert.ok(body.includes('<title>A Quotation · Acrostic · January 2, 2026</title>'));
  assert.match(body, /id="back" href="\/acrostics\/2026-01" aria-label="Acrostic archive"/);
  for (const at of ['/crosswords/2026-01-03', '/acrostics/2026-01-02']) {
    ({ res } = await get(`${at}/grid.png`));
    assert.equal(res.status, 200, at);
    assert.equal(res.headers.get('content-type'), 'image/png');
    assert.equal(res.headers.get('x-robots-tag'), null, 'search engines may show it');
  }
  for (const at of ['/crosswords/2026-01-01', '/crosswords/2025-11', '/acrostics/2025-12', '/acrostics/2026-01-03', '/crosswords/2026-02-30', '/crosswords/2026-01-01/grid.png', '/sudokus/2026-01-02']) {
    assert.equal((await get(at)).res.status, 404, at);
  }

  // With a slash at the end, they're the same pages.
  for (const at of ['/crosswords', '/acrostics', '/crosswords/2025-12', '/crosswords/2026-01-03', '/about']) {
    res = await fetch(`${w.base}${at}/?a=1`, { redirect: 'manual' });
    assert.equal(res.status, 308, at);
    assert.equal(new URL(res.headers.get('location'), w.base).pathname, at);
    assert.equal(new URL(res.headers.get('location'), w.base).search, '?a=1');
  }

  ({ body } = await get('/'));
  assert.ok(!body.includes('<b>"Dogs"'));
  assert.deepEqual(links(body), ['/crosswords/2026-01-03', '/crosswords/2026-01-02', '/crosswords/2025-12-31', '/crosswords', '/acrostics/2026-01-02', '/acrostics']);
  assert.match(body, / href="\/about"/);
  assert.deepEqual(links((await get('/crosswords')).body), ['/crosswords/2026-01-03', '/crosswords/2026-01-02']);
  // A month at a time, each with its own address but the newest, which is also at the archive's.
  ({ body } = await get('/crosswords/2025-12'));
  assert.deepEqual(links(body), ['/crosswords/2025-12-31']);
  assert.ok(body.includes('<title>Daily crosswords, December 2025 · Palavered</title>'));
  assert.equal(meta(body, 'rel="canonical"'), `${site}/crosswords/2025-12`);
  assert.match(body, /id="newer"[^>]* href="\/crosswords\/2026-01"/);
  ({ body } = await get('/crosswords/2026-01'));
  assert.equal(meta(body, 'rel="canonical"'), `${site}/crosswords`);
  assert.match(body, /id="older"[^>]* href="\/crosswords\/2025-12"/);
  assert.deepEqual(links((await get('/acrostics')).body), ['/acrostics/2026-01-02']);
  assert.deepEqual([...(await get('/sitemap.xml')).body.matchAll(/<loc>https:\/\/[^/]+(.*?)<\/loc>/g)].map((m) => m[1]),
    ['/', '/crosswords', '/crosswords/2025-12', '/acrostics', '/about', '/crosswords/2026-01-03', '/crosswords/2026-01-02', '/acrostics/2026-01-02', '/crosswords/2025-12-31']);
});
