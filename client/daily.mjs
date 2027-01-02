// Crossbot's daily puzzles in the browser, for the home page and the archives
// (/crosswords and /acrostics): the list, what this browser has done with each day's puzzle, and
// opening one. The Worker reads the puzzles and opens the rooms
// (docs/daily-puzzles.md); a room's answers never come here.

import { LOAD_MS, OPEN_MS, ask, fmtTime, progress, rooms, saveRoom, sizeOf, whereIs } from './common.mjs';
import { openRoom, pagesHere, puzzleHere } from './device.mjs';
import { dayBefore } from '../core/daily.mjs';

/**
 * @import { DailyEntry, DailyKind } from '../core/daily.mjs'
 * @import { RoomRecord } from './common.mjs'
 * A puzzle in the list, and the list: newest first and a day's crossword before
 * its acrostic, the newest few of each kind or every one. more: whether there
 * are others of each. months: in an archive's page, which has one month of its
 * kind, all there are.
 * @typedef {Omit<DailyEntry, 'path'>} Listed
 * @typedef {{ today: string, puzzles: Listed[], more?: Record<DailyKind, boolean>, months?: string[] }} DailyList
 *
 * What this browser has done with one (stateFor).
 * @typedef {{ kind: 'solved' | 'resume', room: RoomRecord } | { kind: 'play', room?: undefined }} State
 */

// Who makes the daily puzzles. About has a section of this name (rows.mjs).
export const DAILY_AUTHOR = 'Crossbot';
const HERE_MS = 6000; // how long to try for a room when the puzzle's on the device

// The newest few of each kind, or with all, every one.
/** @returns {Promise<DailyList>} */
export async function fetchDaily(all = false) {
  const { ok, body } = await ask(all ? '/api/daily/all' : '/api/daily', LOAD_MS);
  if (!ok) throw new Error('Couldn’t load the puzzles.');
  return body;
}

// The same, as the Worker put it in the page (worker/index.mjs), so it's drawn
// without a fetch. Null if it isn't there.
/** @returns {DailyList | null} */
export function dailyInPage() {
  try { return JSON.parse(document.getElementById('daily-list')?.textContent ?? 'null'); } catch { return null; }
}

// What this browser has done with a daily puzzle ({ date, kind }), from its
// rooms (rooms remember their date and kind, even when joined from someone
// else's link):
//   { kind: 'solved', room }   solved in some room; the latest solve
//   { kind: 'resume', room }   an unfinished room that's still there; the latest seen
//   { kind: 'play' }           neither
/**
 * @param {Pick<Listed, 'date' | 'kind'>} puzzle
 * @param {RoomRecord[]} [list]
 * @returns {State}
 */
export function stateFor({ date, kind }, list = rooms()) {
  const mine = list.filter((r) => r.daily === date && isAcrostic(r) === isAcrostic({ kind }));
  const solved = mine.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at)[0];
  if (solved) return { kind: 'solved', room: solved };
  const open = mine.filter((r) => whereIs(r) !== 'gone').sort((a, b) => b.seenAt - a.seenAt)[0];
  return open ? { kind: 'resume', room: open } : { kind: 'play' };
}

// An entry or a room without a kind is a crossword.
/** @param {{ kind?: string }} puzzle */
export const isAcrostic = ({ kind }) => kind === 'acrostic';

// That state in words, for whoever a row is read out to.
/** @param {State} state */
export function stateLabel(state) {
  if (state.kind === 'solved') return `${state.room.solved.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(state.room.solved.seconds)}`;
  if (state.kind === 'resume') return `Resume · ${Math.round(progress(state.room.grid) * 100)}%`;
  return 'Play';
}

// Where the state's room is, or null if pressing it should open a new room
// (nothing yet, or the solved room has expired).
/** @param {State} state */
export function roomHref(state) {
  return state.room && whereIs(state.room) !== 'gone' ? `/r/${state.room.id}` : null;
}

// A puzzle to play on the device, answers and all, which are public anyway.
/** @param {Pick<Listed, 'kind' | 'date'>} day */
async function loadDaily({ kind, date }) {
  const [{ ok, body }, { readDaily }] = await Promise.all([ask(`/api/daily/puzzles?of=${kind}/${date}`, LOAD_MS), import('../core/read-daily.mjs')]);
  try { return readDaily(body.puzzles[0].ipuz, date, kind); } catch { throw new Error((!ok && body?.error) || 'That puzzle isn’t available right now. Try again in a minute.'); }
}

// Opens a new room for a daily puzzle, from the list. Returns its address, to go
// to, or null if its player would rather not without one (openRoom), or throws an
// Error to show. This browser has it as one of its rooms from
// here on, so the puzzle's picture can grow into its board (trip.mjs).
// call: the voice call this browser is in, if any, which goes on there.
// With no connection it's a game on the device, if the puzzle is.
/** @param {Listed} puzzle @param {string | null} [call] */
export async function openDaily({ date, kind, title, author, width: w, height: h, blocks }, call = null) {
  const puzzle = pagesHere() ? await puzzleHere({ kind, date }).catch(() => null) : null;
  const href = await openRoom(`/api/daily/${encodeURIComponent(kind)}/${encodeURIComponent(date)}${call ? `?call=${call}` : ''}`, puzzle ? HERE_MS : OPEN_MS, { method: 'POST' }, puzzle, () => puzzle ?? loadDaily({ kind, date }));
  if (href && w && h && blocks) saveRoom(href.slice(3), { title, author, w, h, kind, daily: date, grid: blocks });
  return href;
}

// A YYYY-MM-DD date for people. Dates are days, not instants, so format them
// in UTC, where the string's midday falls on the same day everywhere.
/** @param {string} date @param {Intl.DateTimeFormatOptions} opts */
export function fmtDate(date, opts) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
}

// The weekday and date ("Mon, Dec 7"), with the year when it isn't today's.
/** @param {string} date @param {string} today */
export function shortDate(date, today, long = false) {
  const year = date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  return fmtDate(date, long
    ? { weekday: 'long', month: 'long', day: 'numeric', year }
    : { weekday: 'short', month: 'short', day: 'numeric', year });
}

// "Today", "Yesterday" or the weekday and date, as of the puzzles' today.
/** @param {string} date @param {string} today */
export function dayLabel(date, today, long = false) {
  if (date === today) return 'Today';
  if (date === dayBefore(today)) return 'Yesterday';
  return shortDate(date, today, long);
}

// The line under a puzzle's title: its date, whose it is, and its size only
// when that isn't the usual one. An acrostic says it's one, as most puzzles
// aren't, unless that's plain already (apart): a list of only them, or the player.
/**
 * @param {{ date?: string | null, author?: string, w?: number | null, h?: number | null, kind?: DailyKind }} puzzle
 * @param {string} today
 */
export function byline({ date, author, w, h, kind }, today, apart = false) {
  return [
    date && shortDate(date, today),
    author && `By ${author}`,
    isAcrostic({ kind }) && !apart && 'Acrostic',
    w && h && !(w === 15 && h === 15) && sizeOf({ w, h, kind }),
  ].filter(Boolean).join(' · ');
}

/**
 * @template {keyof HTMLElementTagNameMap} T
 * @param {T} tag
 * @param {string | null} [cls]
 * @param {string | Node | (string | Node)[]} [children]
 */
export function el(tag, cls, children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (children !== undefined) e.append(...(Array.isArray(children) ? children : [children]));
  return e;
}
