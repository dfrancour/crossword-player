// Crossbot's daily puzzles (docs/daily-puzzles.md): the rules the Worker and
// the browser share. The puzzles live in the crossbot-puzzles repository: an
// index.json, and for each day a crossword, an acrostic or both, each an .ipuz
// at the path the index gives.

// A day's puzzle comes out at midnight here, so this is the date that's "today".
export const DAILY_TZ = 'America/Los_Angeles';

// The home page gets this many of the newest of each kind: it shows the first,
// and lists the others for readers without scripts. All are in the archives.
export const RECENT = { crossword: 7, acrostic: 3 };

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

// A real calendar date written YYYY-MM-DD.
/** @param {unknown} s */
export function isDate(s) {
  if (typeof s !== 'string' || !DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().startsWith(s);
}

export function today(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: DAILY_TZ }).format(now);
}

// The day before a YYYY-MM-DD date.
/** @param {string} date */
export function dayBefore(date) {
  return new Date(Date.parse(`${date}T00:00:00Z`) - 86400_000).toISOString().slice(0, 10);
}

// The kinds, in the order a day's puzzles are listed.
/** @type {DailyKind[]} */
export const KINDS = ['crossword', 'acrostic'];

// The page for one day's puzzle.
/** @param {Pick<DailyEntry, 'kind' | 'date'>} p */
export const dayPath = ({ kind, date }) => `/${kind}s/${date}`;

// The months (YYYY-MM) that have any of these, which are newest first, and the
// archive's page for one. The archive's own address has the newest.
/** @param {{ date: string }[]} puzzles */
export const monthsOf = (puzzles) => [...new Set(puzzles.map((p) => p.date.slice(0, 7)))];
/** @param {DailyKind} kind @param {string} month */
export const monthPath = (kind, month) => `/${kind}s/${month}`;

// A path the index may give: inside the repository, and a puzzle.
const PATH_RE = /^(?:[A-Za-z0-9_-]+\/)*[A-Za-z0-9_-]+\.ipuz$/;

// The index's puzzles, newest first and a day's crossword before its acrostic,
// as { kind, date, path, title, author, width, height, blocks }. path is where
// its file is, relative to the index. blocks is the grid's shape, row by row, #
// for a block and . for a square (the same letters as a room's grid in
// core/grid.mjs), or null. Entries that aren't well formed, or of a kind this
// doesn't know, are skipped, as are later ones of a kind for a date already
// listed, and fields this doesn't know are dropped. Null if it
// isn't an index this understands, which callers treat as a failed fetch.
/**
 * @typedef {'crossword' | 'acrostic'} DailyKind
 * @typedef {{ kind: DailyKind, date: string, path: string, title: string, author: string, width: number | null, height: number | null, blocks: string | null }} DailyEntry
 * @param {any} data the index, as fetched
 * @returns {DailyEntry[] | null}
 */
export function readIndex(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 2 || !Array.isArray(data.puzzles)) return null;
  const seen = new Set();
  /** @type {DailyEntry[]} */
  const out = [];
  for (const e of data.puzzles) {
    if (!e || !KINDS.includes(e.kind) || !isDate(e.date) || seen.has(`${e.kind} ${e.date}`)) continue;
    if (typeof e.path !== 'string' || !PATH_RE.test(e.path)) continue;
    if (typeof e.title !== 'string' || !e.title.trim()) continue;
    const size = (/** @type {any} */ n) => (Number.isInteger(n) && n > 0 && n <= 50 ? n : null);
    const width = size(e.width), height = size(e.height);
    seen.add(`${e.kind} ${e.date}`);
    out.push({
      kind: e.kind,
      date: e.date,
      path: e.path,
      title: e.title.trim().slice(0, 300),
      author: typeof e.author === 'string' ? e.author.trim().slice(0, 300) : '',
      width,
      height,
      blocks: typeof e.blocks === 'string' && width && height && e.blocks.length === width * height && /^[#.]+$/.test(e.blocks) ? e.blocks : null,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date) || KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind));
}

// The newest few of each kind, from a list that's newest first. Each is counted
// by itself: acrostics don't come out every day.
/**
 * @template {{ kind: DailyKind }} T
 * @param {T[]} list
 */
export function newestFew(list) {
  const left = { ...RECENT };
  return list.filter((p) => left[p.kind]-- > 0);
}
