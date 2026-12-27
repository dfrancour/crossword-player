// A stand-in for the puzzle repository's raw files. files: path -> text;
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { toIpuz } from '../core/ipuz.mjs';
import { acrostic } from './acrostics.mjs';

// down: answer everything with a 500. refuse: (path) -> [status, headers] to
// answer that one with, or nothing to answer as usual. held: a list, for
// answers to wait in till they're called; dropped: how many were given up on
// meanwhile.
export async function fakeRepo() {
  const repo = { files: new Map(), down: false, refuse: null, held: null, dropped: 0, log: [] };
  const etag = (text) => `"${createHash('sha256').update(text).digest('hex').slice(0, 16)}"`;
  const srv = createServer((req, res) => {
    if (req.url === '/') return res.end(); // something on this computer, seeing what's listening
    repo.log.push({ path: req.url, inm: req.headers['if-none-match'] ?? null, at: Date.now() });
    res.on('close', () => { if (!res.writableEnded) repo.dropped++; });
    if (repo.held) repo.held.push(() => answer(req, res));
    else answer(req, res);
  });
  function answer(req, res) {
    const file = repo.files.get(req.url.slice(1));
    const refusal = repo.refuse?.(req.url.slice(1));
    if (refusal) return res.writeHead(...refusal).end('refused');
    if (repo.down) return res.writeHead(500).end('down');
    if (file === undefined) return res.writeHead(404).end('404: Not Found');
    if (req.headers['if-none-match'] === etag(file)) return res.writeHead(304).end();
    res.writeHead(200, { ETag: etag(file), 'Content-Type': 'text/plain' }).end(file);
  }
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  repo.base = `http://127.0.0.1:${srv.address().port}`;
  repo.close = () => new Promise((r) => srv.close(r));
  return repo;
}

export const dailyIpuz = (date, extra = {}) => JSON.stringify({
  version: 'http://ipuz.org/v2',
  kind: ['http://ipuz.org/crossword#1'],
  title: `Puzzle for ${date}`,
  author: 'Crossbot',
  date: `${date.slice(5, 7)}/${date.slice(8)}/${date.slice(0, 4)}`,
  explanation: 'The theme, explained',
  dimensions: { width: 3, height: 1 },
  puzzle: [[1, 0, 0]],
  solution: [['C', 'A', 'T']],
  clues: { Across: [[1, 'Pet']], Down: [] },
  ...extra,
});
// Where a puzzle's file is, as the repository has them.
export const pathOf = (date, kind = 'crossword') => `puzzles/${kind}/${date.slice(0, 4)}/${date}.ipuz`;
const SHAPES = {
  crossword: { width: 3, height: 1, blocks: '...' },
  acrostic: { width: 7, height: 4, blocks: '.#....' + '.#......' + '...#.#.' + '.######' },
};
export const entry = (date, title, kind = 'crossword') => ({ kind, date, path: pathOf(date, kind), title, author: 'Crossbot', difficulty: 'Monday', ...SHAPES[kind] });
export const indexText = (puzzles) => JSON.stringify({ schema_version: 2, puzzles });
// acrostics: the dates that also have one (acrostics.mjs).
export const indexOf = (dates, acrostics = []) => indexText([
  ...dates.map((date) => entry(date, `Puzzle for ${date}`)),
  ...acrostics.map((date) => entry(date, `Acrostic for ${date}`, 'acrostic')),
]);
// Called before start(), unless the test is of an empty repository: on some
// computers something asks each new port for /, and the home page reads the
// index. One that isn't there yet isn't asked for again for a moment, and the
// test's own first request would get an empty list.
export const publish = (repo, dates, { files = dates, acrostics = [] } = {}) => {
  repo.files.set('index.json', indexOf(dates, acrostics));
  for (const d of acrostics) {
    repo.files.set(pathOf(d, 'acrostic'), JSON.stringify(toIpuz({ ...acrostic(), title: `Acrostic for ${d}`, explanation: '“I think, therefore I am.” — Faith' })));
  }
  for (const d of files) repo.files.set(pathOf(d), dailyIpuz(d));
};
