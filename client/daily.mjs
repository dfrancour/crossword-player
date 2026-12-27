// @ts-nocheck: not typed yet (tsconfig.client.json)
// Crossbot's daily puzzles in the browser, for the home page and the archives
// (/crosswords and /acrostics): the list, what this browser has done with each day's puzzle, and
// opening one. The Worker reads the puzzles and opens the rooms
// (docs/daily-puzzles.md); the answers never come here.

import { fmtTime, progress, rooms, saveRoom, sizeOf } from './common.mjs';
import { dayBefore } from '../core/daily.mjs';

// Who makes the daily puzzles, so the lists needn't say it on every row.
export const DAILY_AUTHOR = 'Crossbot';

// { today, puzzles: [{ kind, date, title, author, width, height, blocks }], more },
// newest first and a day's crossword before its acrostic: the newest few of
// each kind, or with all, every one. more: { crossword, acrostic }, whether
// there are others of each.
export async function fetchDaily(all = false) {
  const res = await fetch(all ? '/api/daily/all' : '/api/daily');
  if (!res.ok) throw new Error('Couldn’t load the puzzles.');
  return res.json();
}

// The same, as the Worker put it in the page (worker/index.mjs), so it's drawn
// without a fetch. Null if it isn't there.
export function dailyInPage() {
  try { return JSON.parse(document.getElementById('daily-list').textContent); } catch { return null; }
}

// What this browser has done with a daily puzzle ({ date, kind }), from its
// rooms (rooms remember their date and kind, even when joined from someone
// else's link):
//   { kind: 'solved', room }   solved in some room; the latest solve
//   { kind: 'resume', room }   an unfinished room that's still there; the latest seen
//   { kind: 'play' }           neither
export function stateFor({ date, kind }, list = rooms()) {
  const mine = list.filter((r) => r.daily === date && isAcrostic(r) === isAcrostic({ kind }));
  const solved = mine.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at)[0];
  if (solved) return { kind: 'solved', room: solved };
  const open = mine.filter((r) => !r.gone).sort((a, b) => b.seenAt - a.seenAt)[0];
  return open ? { kind: 'resume', room: open } : { kind: 'play' };
}

// An entry or a room without a kind is a crossword.
export const isAcrostic = ({ kind }) => kind === 'acrostic';

// What a puzzle's button says for that state.
export function stateLabel(state) {
  if (state.kind === 'solved') return `${state.room.solved.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(state.room.solved.seconds)}`;
  if (state.kind === 'resume') return `Resume · ${Math.round(progress(state.room.grid) * 100)}%`;
  return 'Play';
}

// Where the state's room is, or null if pressing it should open a new room
// (nothing yet, or the solved room has expired).
export function roomHref(state) {
  return state.room && !state.room.gone ? `/r/${state.room.id}` : null;
}

// Opens a new room for a daily puzzle, from the list. Returns its address, to go
// to, or throws an Error to show. This browser has it as one of its rooms from
// here on, so the puzzle's picture can grow into its board (trip.mjs).
// call: the voice call this browser is in, if any, which goes on there.
export async function openDaily({ date, kind, title, author, width: w, height: h, blocks }, call = null) {
  // Without a connection, what the browser says isn't for people.
  const failed = 'Couldn’t open that puzzle.';
  const res = await fetch(`/api/daily/${encodeURIComponent(kind)}/${encodeURIComponent(date)}${call ? `?call=${call}` : ''}`, { method: 'POST' }).catch(() => { throw new Error(failed); });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.roomId) throw new Error(body.error || failed);
  if (w && h && blocks) saveRoom(body.roomId, { title, author, w, h, kind, daily: date, grid: blocks });
  return `/r/${body.roomId}`;
}

// A YYYY-MM-DD date for people. Dates are days, not instants, so format them
// in UTC, where the string's midday falls on the same day everywhere.
export function fmtDate(date, opts) {
  return new Date(`${date}T12:00:00Z`).toLocaleDateString(undefined, { ...opts, timeZone: 'UTC' });
}

// The weekday and date ("Mon, Dec 7"), with the year when it isn't today's.
export function shortDate(date, today, long = false) {
  const year = date.slice(0, 4) === today.slice(0, 4) ? undefined : 'numeric';
  return fmtDate(date, long
    ? { weekday: 'long', month: 'long', day: 'numeric', year }
    : { weekday: 'short', month: 'short', day: 'numeric', year });
}

// "Today", "Yesterday" or the weekday and date, as of the puzzles' today.
export function dayLabel(date, today, long = false) {
  if (date === today) return 'Today';
  if (date === dayBefore(today)) return 'Yesterday';
  return shortDate(date, today, long);
}

// The line under a puzzle's title: its date, whose it is, and its size only
// when that isn't the usual one. An acrostic says it's one, as most puzzles
// aren't, unless that's plain already (apart): a list of only them, or the player.
export function byline({ date, author, w, h, kind }, today, apart = false) {
  return [
    date && shortDate(date, today),
    author && `By ${author}`,
    isAcrostic({ kind }) && !apart && 'Acrostic',
    w && h && !(w === 15 && h === 15) && sizeOf({ w, h, kind }),
  ].filter(Boolean).join(' · ');
}

export function el(tag, cls, children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (children !== undefined) e.append(...[].concat(children));
  return e;
}
