// Crossbot's daily puzzles (docs/daily-puzzles.md): the rules the Worker and
// the browser share. The puzzles live in the crossbot-puzzles repository: an
// index.json, and one .ipuz per day at a path that follows from its date.

// A day's puzzle comes out at midnight here, so this is the date that's "today".
export const DAILY_TZ = 'America/Los_Angeles';

// The home page shows this many; the rest are on the archive page.
export const RECENT = 7;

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

// Where a date's puzzle is, relative to the repository.
export const puzzlePath = (/** @type {string} */ date) => `puzzles/${date.slice(0, 4)}/${date}.ipuz`;

// The index's puzzles, newest first, as { date, title, author, width, height,
// blocks }. blocks is the grid's shape, row by row, # for a block and . for a
// square (the same letters as a room's grid in core/grid.mjs), or null.
// Entries that aren't well formed are skipped, as are later ones for a date
// already listed, and fields this doesn't know are dropped. Null if it isn't
// an index this understands, which callers treat as a failed fetch.
/**
 * @typedef {{ date: string, title: string, author: string, width: number | null, height: number | null, blocks: string | null }} DailyEntry
 * @param {any} data the index, as fetched
 * @returns {DailyEntry[] | null}
 */
export function readIndex(data) {
  if (!data || typeof data !== 'object' || data.schema_version !== 1 || !Array.isArray(data.puzzles)) return null;
  const seen = new Set();
  const out = [];
  for (const e of data.puzzles) {
    if (!e || !isDate(e.date) || seen.has(e.date)) continue;
    if (typeof e.title !== 'string' || !e.title.trim()) continue;
    const size = (/** @type {any} */ n) => (Number.isInteger(n) && n > 0 && n <= 50 ? n : null);
    const width = size(e.width), height = size(e.height);
    seen.add(e.date);
    out.push({
      date: e.date,
      title: e.title.trim().slice(0, 300),
      author: typeof e.author === 'string' ? e.author.trim().slice(0, 300) : '',
      width,
      height,
      blocks: typeof e.blocks === 'string' && width && height && e.blocks.length === width * height && /^[#.]+$/.test(e.blocks) ? e.blocks : null,
    });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}
