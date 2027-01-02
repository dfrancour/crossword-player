// The daily puzzles as plain HTML, for whoever reads a page without running
// its scripts: search engines, AI agents and the like. The scripts draw the
// same puzzles with what this browser has done with each (client/rows.mjs), and
// take these away; till then a browser that runs scripts doesn't show them
// (pages.css, .plain).

import { dayPath } from '../core/daily.mjs';

/**
 * @import { DailyEntry, DailyKind } from '../core/daily.mjs'
 * @typedef {Omit<DailyEntry, 'path'>} Listed
 */

/** @type {Record<DailyKind, { one: string, many: string }>} */
export const NAMES = {
  crossword: { one: 'Crossword', many: 'Crosswords' },
  acrostic: { one: 'Acrostic', many: 'Acrostics' },
};

// "December 24, 2026", with the weekday if it's asked for.
/**
 * @param {string} date
 * @param {boolean} [weekday]
 */
export const longDate = (date, weekday = false) => new Date(`${date}T12:00:00Z`).toLocaleDateString('en-US', {
  ...(weekday ? { weekday: 'long' } : {}), month: 'long', day: 'numeric', year: 'numeric', timeZone: 'UTC',
});

// "December 2026", of a YYYY-MM.
/** @param {string} month */
export const monthName = (month) => new Date(`${month}-01T12:00:00Z`).toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });

// What a page says of a puzzle besides its title: "Thursday, December 24, 2026 · 15×15".
// An acrostic has no size to say (client/common.mjs, sizeOf).
/** @param {Listed} p */
export const detail = (p) => [longDate(p.date, true), p.kind !== 'acrostic' && p.width && p.height && `${p.width}×${p.height}`].filter(Boolean).join(' · ');

/** @param {string} s */
const escape = (s) => s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`);

/** @param {Listed[]} puzzles */
export const plainList = (puzzles) => `<ul class="rows plain">${puzzles.map((p) => `
<li><a href="${dayPath(p)}">${escape(p.title)}</a> · ${detail(p)} · By ${escape(p.author)}</li>`).join('')}
</ul>`;

// The home page's: each kind under its name, with the way to the rest.
/** @param {Listed[]} puzzles */
export const plainShelves = (puzzles) => /** @type {DailyKind[]} */ (Object.keys(NAMES)).map((kind) => {
  const list = puzzles.filter((p) => p.kind === kind);
  const { one, many } = NAMES[kind];
  return list.length ? `<section class="shelf plain">
<h2>${many}</h2>
${plainList(list)}
<p><a href="/${kind}s">${one} archive</a></p>
</section>
` : '';
}).join('');

// The puzzles before and after a day's, on its page, scripts or not. day.js puts
// the dates as the rest of the page has them.
/** @param {Listed | undefined} before @param {Listed | undefined} after */
export const nearby = (before, after) => /** @type {const} */ ([[before, 'prev', 'Previous', 'm15 18-6-6 6-6'], [after, 'next', 'Next', 'm9 18 6-6-6-6']]).map(([p, rel, says, arrow]) => (p ? `
<li><a href="${dayPath(p)}" rel="${rel}" aria-label="${says}: ${escape(p.title)}"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path d="${arrow}"/></svg><b>${escape(p.title)}</b> <time datetime="${p.date}">${longDate(p.date)}</time></a></li>` : '')).join('');
