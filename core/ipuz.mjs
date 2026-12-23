// Writes a room's puzzle (core/format.mjs) as an .ipuz crossword (ipuz.org,
// version 2), answers included, for players to download. The room keeps only
// this format, not the file it was opened from, so a room opened from a .puz
// downloads as .ipuz too. read-ipuz.mjs reads the result back unchanged.

/** @import { Dir, Puzzle, Style } from './format.mjs' */

/** @type {Record<Dir, string>} */
const DIR_NAMES = { across: 'Across', down: 'Down', acrostic: 'Acrostic' };

/** @param {Puzzle} p */
export function toIpuz(p) {
  /** @type {Record<string, string>} */
  const labels = {};
  for (const w of p.words) labels[w.cells[0].join(',')] ??= w.num;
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

  /** @type {Record<string, object[]>} */
  const clues = { Across: [], Down: [] };
  for (const w of p.words) {
    /** @type {{ number: string, clue: string, cells: number[][], references?: object[] }} */
    const clue = { number: w.num, clue: w.clue, cells: w.cells };
    if (w.linked.length) {
      clue.references = w.linked.map((j) => ({ direction: DIR_NAMES[p.words[j].dir], number: p.words[j].num }));
    }
    clues[DIR_NAMES[w.dir]].push(clue);
  }

  /** @type {Record<string, unknown>} */
  const out = {
    version: 'http://ipuz.org/v2',
    kind: ['http://ipuz.org/crossword#1'],
    title: html(p.title),
    author: html(p.author),
    copyright: html(p.copyright),
    ...(p.daily ? { date: `${p.daily.slice(5, 7)}/${p.daily.slice(8, 10)}/${p.daily.slice(0, 4)}` } : {}),
    dimensions: { width: p.w, height: p.h },
    block: '#',
    empty: 0,
    puzzle,
    solution,
    clues,
  };
  if (p.notes) out.notes = html(p.notes).replace(/\n/g, '<br>');
  if (p.explanation) out.explanation = html(p.explanation).replace(/\n/g, '<br>');
  return out;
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
