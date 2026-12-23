// Reads .ipuz crosswords and acrostics (ipuz.org, versions 1 and 2) into the
// puzzle format (format.mjs): in the browser for a file someone opens, whose
// puzzle the server then validates, and in the Worker for a daily puzzle,
// whose answers the browser doesn't get.
//
// Supports blocks, omitted squares, rebus answers, given letters, circles,
// shading, bars, linked ("continued") and cross-referenced clues,
// enumerations, the intro and notes shown to solvers, and the explanation
// shown once the puzzle is solved. Other kinds of ipuz puzzle, diagramless
// crosswords and directions other than across and down aren't supported.
//
// An acrostic (docs/acrostics.md) has the same grid, but its answers' squares
// come from its clues. Its quotation and source go at the head of the
// explanation, which players get only once it's solved.

import { acrosticWords } from './acrostic.mjs';
import { ANSWER_RE, CLUE_TEXT, MAX_SIZE, NOTES_TEXT, NUM_TEXT, SHORT_TEXT } from './format.mjs';
import { WEEKDAYS, weekdayOf } from './score.mjs';

/** @import { Dir, Puzzle, Square, Style, Word } from './format.mjs' */

/** @type {Dir[]} */
const DIRS = ['across', 'down'];

/**
 * @param {unknown} text the file
 * @returns {Puzzle}
 */
export function parseIpuz(text) {
  let data;
  try {
    // Version 1 files may be wrapped as ipuz({...}).
    data = JSON.parse(String(text).trim().replace(/^ipuz\(([\s\S]*)\)[\s;]*$/, '$1'));
  } catch {
    throw new Error('This isn’t a .puz or .ipuz file.');
  }
  if (!data || typeof data !== 'object') throw new Error('This isn’t a .puz or .ipuz file.');
  try {
    return read(data);
  } catch (/** @type {any} */ e) {
    // The errors thrown here are plain Errors, for the player to read. Any
    // other is from tripping on something no .ipuz file should have.
    if (e?.constructor === Error) throw e;
    throw new Error('This .ipuz file is damaged.');
  }
}

/**
 * @param {any} data
 * @returns {Puzzle}
 */
function read(data) {
  const kinds = [].concat(data.kind ?? []).map(String);
  // One tagged as a crossword too is still an acrostic: its clues don't run in lines.
  const acrostic = kinds.some((k) => k.includes('ipuz.org/acrostic'));
  if (!acrostic && !kinds.some((k) => k.includes('ipuz.org/crossword'))) throw new Error('Only crossword and acrostic .ipuz files are supported.');
  if (kinds.some((k) => k.includes('diagramless'))) throw new Error('Diagramless puzzles aren’t supported.');

  const w = data.dimensions?.width, h = data.dimensions?.height;
  if (!Number.isInteger(w) || !Number.isInteger(h) || w < 1 || h < 1) throw new Error('This .ipuz file has no grid.');
  if (w > MAX_SIZE || h > MAX_SIZE) throw new Error(`This puzzle is too big. The largest grid is ${MAX_SIZE}×${MAX_SIZE}.`);
  if (!Array.isArray(data.puzzle)) throw new Error('This .ipuz file has no grid.');
  if (!Array.isArray(data.solution)) throw new Error('This .ipuz file has no solution, so it can’t be checked.');

  const BLOCK = String(data.block ?? '#');
  const EMPTY = String(data.empty ?? 0);
  const named = data.styles && typeof data.styles === 'object' ? data.styles : {};
  const isBlock = (/** @type {unknown} */ v) => v !== null && v !== undefined && String(v) === BLOCK;
  /** @type {(v: any) => any} */
  const cellOf = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : { cell: v });

  /** @type {(string | null)[][]} */
  const solution = [];
  /** @type {(string | null)[][]} */
  const labels = [];
  /** @type {Record<string, Style>} */
  const styles = {};
  /** @type {Square[]} */
  const preRevealed = [];
  /** @type {(x: number, y: number) => Style} */
  const style = (x, y) => (styles[`${x},${y}`] ??= {});

  for (let y = 0; y < h; y++) {
    /** @type {(string | null)[]} */
    const row = [], labelRow = [];
    for (let x = 0; x < w; x++) {
      const raw = data.puzzle[y]?.[x];
      const p = cellOf(raw);
      const s = cellOf(data.solution[y]?.[x]);
      const st = typeof p.style === 'string' ? named[p.style] : p.style;
      labelRow.push(null);
      if (raw === null || raw === undefined) {
        row.push(null);
        style(x, y).void = true;
        continue;
      }
      if (isBlock(p.cell) || isBlock(s.value ?? s.cell)) {
        row.push(null);
        continue;
      }
      const answer = readAnswer(s.value ?? s.cell, EMPTY);
      row.push(answer);
      if (p.cell !== undefined && p.cell !== null && String(p.cell) !== EMPTY && String(p.cell) !== '') {
        labelRow[x] = String(p.cell).slice(0, NUM_TEXT);
      }
      if (p.value !== undefined && p.value !== null && String(p.value) !== EMPTY && String(p.value) !== '') {
        preRevealed.push([x, y]);
      }
      if (st && typeof st === 'object') applyStyle(st, x, y, style);
    }
    solution.push(row);
    labels.push(labelRow);
  }
  // Bars and shading only matter on open squares; drop the rest.
  for (const [key, st] of Object.entries(styles)) {
    const [x, y] = key.split(',').map(Number);
    if (solution[y][x] === null && !st.void) delete styles[key];
    else if (solution[y][x] === null) styles[key] = { void: true };
  }

  /** @type {Word[]} */
  let words;
  if (acrostic) {
    words = acrosticWords(solution, readAnswers(data, solution, labels));
  } else {
    words = findWords(solution, styles, labels, w, h);
    addClues(words, data);
  }
  const explanation = paragraphs(data.explanation);

  return {
    format: 1,
    ...(acrostic ? { kind: 'acrostic' } : {}),
    title: plain(data.title).slice(0, SHORT_TEXT) || 'Untitled',
    author: plain(data.author).slice(0, SHORT_TEXT),
    copyright: plain(data.copyright).slice(0, SHORT_TEXT),
    notes: [data.intro, data.notes].map(paragraphs).filter(Boolean).join('\n\n').slice(0, NOTES_TEXT),
    explanation: acrostic
      ? withQuote(paragraphs(data['org.libipuz:quote']), paragraphs(data['org.libipuz:source']), explanation)
      : explanation.slice(0, NOTES_TEXT),
    ...difficulty(data),
    w, h,
    solution,
    styles,
    preRevealed,
    words,
  };
}

// How hard the puzzle is, as a weekday: its own difficulty when that names
// one ("Thursday", "thu"), else the weekday of its date (mm/dd/yyyy), since
// daily puzzles are graded by the day they run.
/** @param {any} data */
function difficulty(data) {
  const named = String(data.difficulty ?? '').trim().toLowerCase();
  const day = named.length >= 3 && WEEKDAYS.find((d) => d.toLowerCase().startsWith(named));
  if (day) return { difficulty: day };
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(String(data.date ?? '').trim());
  const fromDate = m && weekdayOf(`${m[3]}-${m[1].padStart(2, '0')}-${m[2].padStart(2, '0')}`);
  return fromDate ? { difficulty: fromDate } : {};
}

// "é" -> "E", "ab" -> "AB". Throws for anything the player can't take.
/**
 * @param {unknown} v
 * @param {string} EMPTY
 */
function readAnswer(v, EMPTY) {
  const raw = v === null || v === undefined ? '' : String(v);
  if (raw === '' || raw === EMPTY) throw new Error('This .ipuz file is missing part of its solution.');
  const s = raw.normalize('NFD').replace(/[\u0300-\u036f\s]/g, '').toUpperCase();
  if (!ANSWER_RE.test(s)) throw new Error(`This puzzle has an answer the player can’t handle: “${raw}”.`);
  return s;
}

/**
 * @param {any} st
 * @param {number} x
 * @param {number} y
 * @param {(x: number, y: number) => Style} style
 */
function applyStyle(st, x, y, style) {
  if (st.shapebg === 'circle') style(x, y).circle = true;
  const color = typeof st.color === 'string' ? st.color.replace(/^#/, '') : null;
  if (color && /^([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color)) style(x, y).bg = `#${color}`;
  else if (st.highlight) style(x, y).bg = '#dcdcdc';
  const bars = typeof st.barred === 'string' ? st.barred.toUpperCase() : '';
  if (bars.includes('R')) style(x, y).wallRight = true;
  if (bars.includes('B')) style(x, y).wallBottom = true;
  if (bars.includes('L') && x > 0) style(x - 1, y).wallRight = true;
  if (bars.includes('T') && y > 0) style(x, y - 1).wallBottom = true;
}

// Words run between blocks, omitted squares and bars. Each takes the number
// printed in its first square, or standard numbering where the file has none.
/**
 * @param {(string | null)[][]} solution
 * @param {Record<string, Style>} styles
 * @param {(string | null)[][]} labels
 * @param {number} w
 * @param {number} h
 */
function findWords(solution, styles, labels, w, h) {
  /** @type {(x: number, y: number) => boolean} */
  const open = (x, y) => x >= 0 && y >= 0 && x < w && y < h && solution[y][x] !== null;
  /** @type {(x: number, y: number, dir: Dir) => boolean} */
  const joins = (x, y, dir) => (dir === 'across'
    ? open(x + 1, y) && !styles[`${x},${y}`]?.wallRight
    : open(x, y + 1) && !styles[`${x},${y}`]?.wallBottom);
  /** @type {Word[]} */
  const words = [];
  let n = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (!open(x, y)) continue;
    const starts = DIRS.filter((dir) => {
      const [px, py] = dir === 'across' ? [x - 1, y] : [x, y - 1];
      return !(open(px, py) && joins(px, py, dir)) && joins(x, y, dir);
    });
    if (!starts.length) continue;
    n++;
    for (const dir of starts) {
      const [dx, dy] = dir === 'across' ? [1, 0] : [0, 1];
      /** @type {Square[]} */
      const cells = [[x, y]];
      for (let cx = x, cy = y; joins(cx, cy, dir); cx += dx, cy += dy) cells.push([cx + dx, cy + dy]);
      words.push({ i: words.length, dir, num: labels[y][x] ?? String(n), clue: '', cells, linked: [] });
    }
  }
  if (!words.length) throw new Error('This puzzle has no words.');
  return words;
}

/**
 * @param {Word[]} words
 * @param {any} data
 */
function addClues(words, data) {
  /** @type {Record<string, unknown[]>} */
  const byDir = { across: [], down: [] };
  for (const [key, list] of Object.entries(data.clues ?? {})) {
    const dir = key.split(':')[0].trim().toLowerCase();
    if (byDir[dir] && Array.isArray(list)) byDir[dir].push(...list);
  }
  const base = countedFrom(words, byDir);
  // A clue names its word by first square ([column, row]) or by number.
  /** @type {(dir: string, ref: any) => Word | null} */
  const find = (dir, ref) => {
    if (!ref) return null;
    const start = startOf(ref);
    if (start) {
      const [x, y] = [start[0] - base, start[1] - base];
      const w = words.find((w) => w.dir === dir && w.cells[0][0] === x && w.cells[0][1] === y);
      if (w) return w;
    }
    const num = ref.number ?? ref.numbers?.[0] ?? ref.label;
    if (num === undefined || num === null) return null;
    const label = String(num);
    return words.find((w) => w.dir === dir && w.num === label)
      ?? words.find((w) => w.dir === dir && w.num === label.match(/^\d+/)?.[0]) ?? null;
  };
  const dirOf = (/** @type {unknown} */ d) => String(d ?? '').split(':')[0].trim().toLowerCase();
  /** @type {(a: Word, b: Word) => void} */
  const link = (a, b) => {
    if (a === b) return;
    if (!a.linked.includes(b.i)) a.linked.push(b.i);
    if (!b.linked.includes(a.i)) b.linked.push(a.i);
  };

  /** @type {[Word, any][]} */
  const pending = [];
  let asked = 0;
  for (const list of Object.values(data.clues ?? {})) {
    if (Array.isArray(list)) asked += list.filter((entry) => String(readClue(entry).clue ?? '').trim()).length;
  }
  for (const dir of DIRS) {
    const inDir = words.filter((w) => w.dir === dir);
    for (const entry of byDir[dir]) {
      const c = readClue(entry);
      // A clue that names no word takes the next one without a clue.
      const names = c.number ?? c.numbers ?? c.label ?? c.location ?? c.cells;
      const word = find(dir, c) ?? (names === undefined ? inDir.find((w) => !w.clue) : null);
      if (!word) continue;
      word.clue = clueText(c, data);
      pending.push([word, c]);
    }
  }
  if (asked && !words.some((w) => w.clue)) throw new Error('The clues in this .ipuz file don’t fit its grid.');
  // Cross-references and continuations, once every word has its own clue.
  for (const [word, c] of pending) {
    for (const ref of /** @type {any[]} */ ([]).concat(c.continued ?? [])) {
      const other = find(dirOf(ref.direction), ref);
      if (!other) continue;
      link(word, other);
      if (!other.clue) other.clue = `See ${word.num} ${word.dir === 'across' ? 'Across' : 'Down'}`;
    }
    for (const ref of /** @type {any[]} */ ([]).concat(c.references ?? [])) {
      const other = find(dirOf(ref.direction), ref);
      if (other) link(word, other);
    }
  }
}

// The first square a clue gives for its word, as the file counts squares.
// location comes second: in an arrowword it's the block the clue is printed in.
/**
 * @param {any} ref
 * @returns {[number, number] | null}
 */
function startOf(ref) {
  const start = ref.cells?.[0] ?? ref.location;
  return Array.isArray(start) ? [Number(start[0]), Number(start[1])] : null;
}

// Whether the file counts columns and rows from 0 or 1. The format means 0,
// but its own examples count from 1, and so do some files, our older downloads
// among them. It's whichever puts more clues on the first square of a word
// with their number, and 0 if neither does better.
/**
 * @param {Word[]} words
 * @param {Record<string, unknown[]>} byDir
 */
function countedFrom(words, byDir) {
  const fits = [0, 0];
  for (const dir of DIRS) for (const entry of byDir[dir]) {
    const c = readClue(entry), start = startOf(c);
    if (!start) continue;
    const num = c.number ?? c.numbers?.[0] ?? c.label;
    for (const base of [0, 1]) {
      const w = words.find((w) => w.dir === dir && w.cells[0][0] === start[0] - base && w.cells[0][1] === start[1] - base);
      if (w && (num === undefined || num === null || w.num === String(num))) fits[base]++;
    }
  }
  return fits[1] > fits[0] ? 1 : 0;
}

// An acrostic's answers, in the order the file lists its clues. Each has its
// letter, its clue and its squares, and between them they have every open
// square once.
/**
 * @param {any} data
 * @param {(string | null)[][]} solution
 * @param {(string | null)[][]} labels  what the file prints in each square: its
 *   number in the quotation, its clue's letter, or both ("12B")
 * @returns {{ num: string, clue: string, cells: Square[] }[]}
 */
function readAnswers(data, solution, labels) {
  /** @type {(x: number, y: number) => boolean} */
  const open = (x, y) => typeof solution[y]?.[x] === 'string';
  const squares = solution.flat().filter((v) => v !== null).length;
  // The clues are in a list named Clues, or Clues: and a title. The quotation
  // may be there too, as a clue for every square, or in a list of zones.
  const entries = Object.entries(data.clues ?? {})
    .filter(([name, list]) => Array.isArray(list) && !/^\s*zones\s*(:|$)/i.test(name))
    .flatMap(([, list]) => /** @type {unknown[]} */ (list).map(readClue))
    .filter((c) => !/^\[quote\]$/i.test(plain(c.clue)));
  const clues = entries
    .map((c) => ({ c, name: plain(c.label ?? c.number ?? c.numbers?.[0]).slice(0, NUM_TEXT), at: squaresOf(c.cells) }))
    .filter(({ at }) => at.length && !(at.length === squares && entries.length > 1));
  if (!clues.length) throw new Error('This acrostic doesn’t say which squares its clues fill, so it can’t be played.');

  // Whether squares are counted from 0 or 1 (see countedFrom): whichever puts
  // more of them on open squares, and on ones printed with their clue's letter.
  const letterAt = (/** @type {number} */ x, /** @type {number} */ y) => labels[y][x]?.match(/[a-z]+/i)?.[0].toUpperCase();
  const fits = [0, 1].map((base) => {
    let n = 0;
    for (const { name, at } of clues) for (const [x, y] of at) {
      if (!open(x - base, y - base)) continue;
      n += letterAt(x - base, y - base) === name.toUpperCase() ? 2 : 1;
    }
    return n;
  });
  const base = fits[1] > fits[0] ? 1 : 0;

  const answers = clues.map(({ c, name, at }, i) => {
    /** @type {Square[]} */
    const cells = at.map(([x, y]) => [x - base, y - base]);
    // A clue without a letter has the one printed in its squares, or the next
    // in the alphabet, which goes on from Z with AA.
    const num = name || ((open(...cells[0]) && letterAt(...cells[0])) || String.fromCharCode(65 + i % 26).repeat(Math.floor(i / 26) + 1));
    return { num: num.slice(0, NUM_TEXT), clue: clueText(c, data), cells };
  });
  const all = answers.flatMap(({ cells }) => cells);
  if (!all.every(([x, y]) => open(x, y)) || new Set(all.map(String)).size !== all.length || all.length !== squares) {
    throw new Error('The clues in this .ipuz file don’t fit its grid.');
  }
  return answers;
}

// A clue's squares as the file gives them. One that isn't a square is on none.
/**
 * @param {unknown} cells
 * @returns {Square[]}
 */
function squaresOf(cells) {
  return Array.isArray(cells) ? cells.map((c) => (Array.isArray(c) ? [Number(c[0]), Number(c[1])] : [NaN, NaN])) : [];
}

// An acrostic's explanation: its quotation and source on a line of their own,
// “…” — source, or whichever of them there is, then the file's explanation.
// All plain text. The writer (ipuz.mjs) takes it apart again.
/**
 * @param {string} quote
 * @param {string} source
 * @param {string} explanation
 */
export function withQuote(quote, source, explanation) {
  /** @type {(s: string) => string} */
  const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
  // Some files have the quotation in quotation marks already.
  const said = oneLine(quote).replace(/^["“]([^"“”]*)["”]$/, '$1');
  const line = [said && `“${said}”`, oneLine(source) && `— ${oneLine(source)}`].filter(Boolean).join(' ');
  return [line, explanation].filter(Boolean).join('\n\n').slice(0, NOTES_TEXT).trim();
}

// A clue as it's shown, with its enumeration where the file asks for that.
/**
 * @param {any} c  from readClue
 * @param {any} data
 */
function clueText(c, data) {
  let text = String(c.clue ?? '').trim();
  if (data.showenumerations === true && c.enumeration) text += ` (${plain(c.enumeration)})`;
  return text.slice(0, CLUE_TEXT);
}

/**
 * @param {unknown} entry
 * @returns {any}
 */
function readClue(entry) {
  if (typeof entry === 'string') return { clue: entry };
  if (Array.isArray(entry)) return { number: entry[0], clue: entry[1] };
  return entry && typeof entry === 'object' ? entry : { clue: '' };
}

// Notes are shown as plain text, keeping their line breaks.
/** @param {unknown} v */
function paragraphs(v) {
  return plain(String(v ?? '').replace(/\r\n?/g, '\n').replace(/<br\s*\/?>|<\/p>/gi, '\n'));
}

// Clues keep simple HTML (the player renders it as text); titles and bylines
// are shown as-is, so they lose it, and their entities become characters.
/** @type {Record<string, string>} */
const ENTITIES = {
  nbsp: ' ', lt: '<', gt: '>', quot: '"', apos: "'", amp: '&',
  lsquo: '‘', rsquo: '’', ldquo: '“', rdquo: '”', mdash: '—', ndash: '–', hellip: '…',
};
/** @param {unknown} v */
function plain(v) {
  return String(v ?? '')
    .replace(/<[^>]*>/g, '')
    .replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|([a-z]+));/gi, (m, dec, hex, name) => {
      if (name) return ENTITIES[name.toLowerCase()] ?? m;
      const n = dec ? Number(dec) : parseInt(hex, 16);
      return n > 0 && n <= 0x10ffff && !(n >= 0xd800 && n <= 0xdfff) ? String.fromCodePoint(n) : m;
    })
    .trim();
}
