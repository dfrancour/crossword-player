// Writes a room's puzzle (core/format.mjs) as an .ipuz crossword or acrostic
// (ipuz.org, version 2; docs/acrostics.md has an acrostic's fields), answers
// included, for players to download. The room keeps only this format, not the
// file it was opened from, so a room opened from a .puz downloads as .ipuz too.
// read-ipuz.mjs reads the result back unchanged.

import { takeQuote } from './quotation.mjs';

/** @import { Puzzle, Square, Style, Word } from './format.mjs' */

/** @type {(w: Word) => 'Across' | 'Down'} */
const dirName = (w) => (w.dir === 'across' ? 'Across' : 'Down');

/** @param {Puzzle} p */
export function toIpuz(p) {
  const acrostic = p.kind === 'acrostic';
  const labels = acrostic ? letteredSquares(p) : numberedSquares(p);
  const given = new Set(p.preRevealed.map((c) => c.join(',')));

  const puzzle = [], solution = [];
  for (let y = 0; y < p.h; y++) {
    const row = [], answers = [];
    for (let x = 0; x < p.w; x++) {
      const key = `${x},${y}`;
      const answer = p.solution[y][x];
      const st = p.styles[key] ?? {};
      if (answer === null) {
        row.push(st.void ? null : '#');
        answers.push(st.void ? null : '#');
        continue;
      }
      answers.push(answer);
      /** @type {{ cell: string | 0, style?: object, value?: string }} */
      const cell = { cell: labels[key] || 0 };
      const style = ipuzStyle(st);
      if (style) cell.style = style;
      if (given.has(key)) cell.value = answer;
      row.push(Object.keys(cell).length > 1 ? cell : cell.cell);
    }
    puzzle.push(row);
    solution.push(answers);
  }

  const { quote, source, explanation } = acrostic
    ? takeQuote(p.explanation, spelled(p, quoteSquares(p)), spelled(p, p.words.find((w) => w.dir === 'acrostic')?.cells ?? []))
    : { quote: '', source: '', explanation: p.explanation };
  /** @type {Record<string, unknown>} */
  const out = {
    version: 'http://ipuz.org/v2',
    kind: [`http://ipuz.org/${acrostic ? 'acrostic' : 'crossword'}#1`],
    title: html(p.title),
    author: html(p.author),
    copyright: html(p.copyright),
    ...(p.daily ? { date: `${p.daily.slice(5, 7)}/${p.daily.slice(8, 10)}/${p.daily.slice(0, 4)}` } : {}),
    ...(acrostic && p.difficulty ? { difficulty: p.difficulty } : {}),
    ...(quote ? { 'org.libipuz:quote': html(p.quoted ? `“${quote}”` : quote) } : {}),
    ...(source ? { 'org.libipuz:source': html(source) } : {}),
    dimensions: { width: p.w, height: p.h },
    block: '#',
    empty: 0,
    puzzle,
    solution,
    clues: acrostic ? letteredClues(p) : numberedClues(p),
  };
  if (p.notes) out.notes = html(p.notes).replace(/\n/g, '<br>');
  if (explanation) out.explanation = html(explanation).replace(/\n/g, '<br>');
  return out;
}

// What's printed in a crossword's squares: the number of the word that starts there.
/** @param {Puzzle} p */
function numberedSquares(p) {
  /** @type {Record<string, string>} */
  const labels = {};
  for (const w of p.words) labels[w.cells[0].join(',')] ??= w.num;
  return labels;
}

/** @param {Puzzle} p */
function numberedClues(p) {
  /** @type {Record<'Across' | 'Down', object[]>} */
  const clues = { Across: [], Down: [] };
  for (const w of p.words) {
    /** @type {{ number: string, clue: string, cells: number[][], references?: object[] }} */
    const clue = { number: w.num, clue: w.clue, cells: w.cells };
    if (w.linked.length) {
      clue.references = w.linked.map((j) => ({ direction: dirName(p.words[j]), number: p.words[j].num }));
    }
    clues[dirName(w)].push(clue);
  }
  return clues;
}

// The quotation's squares, in reading order.
/** @param {Puzzle} p */
const quoteSquares = (p) => p.words.filter((w) => w.dir === 'across').flatMap((w) => w.cells).sort((a, b) => a[1] - b[1] || a[0] - b[0]);

/** @type {(p: Puzzle, cells: Square[]) => string} */
const spelled = (p, cells) => cells.map(([x, y]) => p.solution[y][x]).join('');

// What's printed in an acrostic's: the square's number in the quotation and
// its clue's letter, "12B".
/** @param {Puzzle} p */
function letteredSquares(p) {
  /** @type {Record<string, string>} */
  const labels = {};
  for (const w of p.words) if (w.dir === 'down') for (const c of w.cells) labels[c.join(',')] = w.num;
  quoteSquares(p).forEach((c, i) => { labels[c.join(',')] = `${i + 1}${labels[c.join(',')]}`; });
  return labels;
}

/** @param {Puzzle} p */
function letteredClues(p) {
  return {
    Clues: p.words.filter((w) => w.dir === 'down').map((w) => ({ label: w.num, clue: w.clue, cells: w.cells })),
    'Zones:Quote': [{ clue: '[QUOTE]', cells: quoteSquares(p) }],
  };
}

// A name for the downloaded file: the title (after the date, for a daily
// puzzle), without characters file systems refuse.
/**
 * @param {unknown} title
 * @param {string | null | undefined} daily
 */
export function ipuzFilename(title, daily) {
  const name = [daily, String(title ?? '')].filter(Boolean).join(' ').replace(/[\u0000-\u001f\u007f<>:"/\\|?*]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
  return `${name || 'puzzle'}.ipuz`;
}

/** @param {Style} st */
function ipuzStyle(st) {
  /** @type {{ shapebg?: string, color?: string, highlight?: boolean, barred?: string }} */
  const out = {};
  if (st.circle) out.shapebg = 'circle';
  if (st.bg) {
    const color = hex(st.bg);
    if (color) out.color = color;
    else out.highlight = true;
  }
  const bars = (st.wallRight ? 'R' : '') + (st.wallBottom ? 'B' : '');
  if (bars) out.barred = bars;
  return Object.keys(out).length ? out : null;
}

// ipuz colors are RGB hex without the #. The format also allows an alpha
// channel and rgb(), which drop to the nearest RGB.
/** @param {string} color */
function hex(color) {
  const h = color.match(/^#([0-9a-f]+)$/i)?.[1];
  if (h) return h.length === 3 || h.length === 4 ? h.slice(0, 3) : h.length >= 6 ? h.slice(0, 6) : null;
  const parts = color.match(/[\d.]+%?/g)?.slice(0, 3);
  if (parts?.length !== 3) return null;
  return parts.map((v) => {
    const n = v.endsWith('%') ? parseFloat(v) / 100 * 255 : parseFloat(v);
    return Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');
  }).join('');
}

// ipuz text fields may hold HTML; ours are plain text.
/** @param {unknown} s */
function html(s) {
  return String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
