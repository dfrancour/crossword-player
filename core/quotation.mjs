// An acrostic's quotation and its source, as they were written. They're kept
// at the head of the explanation, which rooms send only once the puzzle is
// solved, on a line of their own: “…” — source, or whichever of them there is.
// The .ipuz reader puts them there and the writer takes them out again, and so
// does the page, to end the solve on them (client/quotation.mjs).

import { NOTES_TEXT } from './format.mjs';

// The letters and digits of a text as squares hold them.
/** @type {(text: string) => string} */
export const lettersOf = (text) => text.normalize('NFD').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * @param {string} quote
 * @param {string} source
 * @param {string} explanation  the file's own, all plain text
 */
export function withQuote(quote, source, explanation) {
  /** @type {(s: string) => string} */
  const oneLine = (s) => s.replace(/\s+/g, ' ').trim();
  // Some files have the quotation in quotation marks already.
  const said = oneLine(quote).replace(/^["“]([^"“”]*)["”]$/, '$1');
  const line = [said && `“${said}”`, oneLine(source) && `— ${oneLine(source)}`].filter(Boolean).join(' ');
  return [line, explanation].filter(Boolean).join('\n\n').slice(0, NOTES_TEXT).trim();
}

// Nothing else says what they are, so they're only taken for them when they
// spell the grid: the quotation all of it or, with no quotation, the source the
// acrostic. And only when they'd be put back just as they were. If not, it all
// stays the explanation.
/**
 * @param {string | null | undefined} text
 * @param {string} grid      the quotation's letters, in reading order
 * @param {string} acrostic  the answers' first letters
 * @returns {{ quote: string, source: string, explanation: string }}
 */
export function takeQuote(text, grid, acrostic) {
  const all = text ?? '';
  const [line] = all.split('\n\n', 1);
  const explanation = all.slice(line.length + 2);
  // The quotation may have quotation marks in it, so its end is wherever it's spelled.
  for (let end = line.indexOf('”'); end > 0; end = line.indexOf('”', end + 1)) {
    const quote = line.slice(1, end), source = line.slice(end + 1).replace(/^ — /, '');
    if (lettersOf(quote) === grid && withQuote(quote, source, explanation) === all) return { quote, source, explanation };
  }
  const source = line.replace(/^— /, '');
  if (lettersOf(source) === acrostic && withQuote('', source, explanation) === all) return { quote: '', source, explanation };
  return { quote: '', source: '', explanation: all };
}
