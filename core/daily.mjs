// Crossbot's daily puzzles (docs/daily-puzzles.md): the rules the Worker and
// the browser share. The puzzles live in the crossbot-puzzles repository: an
// index.json, and for each day a crossword, an acrostic or both, each an .ipuz
// at a path that follows from its kind and date.

// A day's puzzle comes out at midnight here, so this is the date that's "today".
export const DAILY_TZ = 'America/Los_Angeles';

// The home page gets this many of the newest of each kind; the rest are on the
// archive page.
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

// Where a day's puzzle is, relative to the repository.
/**
 * @param {string} date
 * @param {DailyKind} kind
 */
export const puzzlePath = (date, kind = 'crossword') => `${kind === 'acrostic' ? 'acrostics' : 'puzzles'}/${date.slice(0, 4)}/${date}.ipuz`;

// The index's puzzles, newest first and a day's crossword before its acrostic,
// as { kind, date, title, author, width, height, blocks }. blocks is the
// grid's shape, row by row, # for a block and . for a square (the same letters
// as a room's grid in core/grid.mjs), or null. Crosswords are in the index's
// `puzzles`, and acrostics, once there are any, in its `acrostics`.
// Entries that aren't well formed are skipped, as are later ones of a kind for
// a date already listed, and fields this doesn't know are dropped. Null if it
// isn't an index this understands, which callers treat as a failed fetch.
/**
 * @typedef {'crossword' | 'acrostic'} DailyKind
 * @typedef {{ kind: DailyKind, date: string, title: string, author: string, width: number | null, height: number | null, blocks: string | null }} DailyEntry
 * @param {any} data the index, as fetched
 * @returns {DailyEntry[] | null}
 */
export function readIndex(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 || !Array.isArray(data.puzzles)) return null;
  return [...readList(data.puzzles, 'crossword'), ...(Array.isArray(data.acrostics) ? readList(data.acrostics, 'acrostic') : [])]
    .sort((a, b) => b.date.localeCompare(a.date)); // a stable sort, so a day's crossword stays first
}

/**
 * @param {any[]} list
 * @param {DailyKind} kind
 */
function readList(list, kind) {
  const seen = new Set();
  /** @type {DailyEntry[]} */
  const out = [];
  for (const e of list) {
    if (!e || !isDate(e.date) || seen.has(e.date)) continue;
    if (typeof e.title !== 'string' || !e.title.trim()) continue;
    const size = (/** @type {any} */ n) => (Number.isInteger(n) && n > 0 && n <= 50 ? n : null);
    const width = size(e.width), height = size(e.height);
    seen.add(e.date);
    out.push({
      kind,
      date: e.date,
      title: e.title.trim().slice(0, 300),
      author: typeof e.author === 'string' ? e.author.trim().slice(0, 300) : '',
      width,
      height,
      blocks: typeof e.blocks === 'string' && width && height && e.blocks.length === width * height && /^[#.]+$/.test(e.blocks) ? e.blocks : null,
    });
  }
  return out;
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
