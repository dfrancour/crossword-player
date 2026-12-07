// Crossbot's daily puzzles in the browser, for the home page and the archive
// (/puzzles): the list, what this browser has done with each day's puzzle, and
// opening one. The Worker reads the puzzles and opens the rooms
// (docs/daily-puzzles.md); the answers never come here.

import { fmtTime, progress, rooms, store } from './common.mjs';
import { dayBefore } from '../core/daily.mjs';
import { BLOCK, EMPTY, FILLED } from '../core/grid.mjs';

const SVG = 'http://www.w3.org/2000/svg';

// { today, puzzles: [{ date, title, author, width, height, blocks }], more }, newest
// first: the newest few, or with all, every one.
export async function fetchDaily(all = false) {
  const res = await fetch(all ? '/api/daily/all' : '/api/daily');
  if (!res.ok) throw new Error('Couldn’t load the puzzles.');
  const body = await res.json();
  if (!all) store.set('daily', body);
  return body;
}

// The newest few as last fetched, so the home page can draw them at once.
export function savedDaily() {
  const d = store.get('daily', null);
  return d && Array.isArray(d.puzzles) && typeof d.today === 'string' ? d : null;
}

// What this browser has done with a day's puzzle, from its rooms (rooms
// remember their date, even when joined from someone else's link):
//   { kind: 'solved', room }   solved in some room; the latest solve
//   { kind: 'resume', room }   an unfinished room that's still there; the latest seen
//   { kind: 'play' }           neither
export function stateFor(date, list = rooms()) {
  const mine = list.filter((r) => r.daily === date);
  const solved = mine.filter((r) => r.solved).sort((a, b) => b.solved.at - a.solved.at)[0];
  if (solved) return { kind: 'solved', room: solved };
  const open = mine.filter((r) => !r.gone).sort((a, b) => b.seenAt - a.seenAt)[0];
  return open ? { kind: 'resume', room: open } : { kind: 'play' };
}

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

// Opens a new room for the day's puzzle and goes there. Throws an Error to show.
export async function openDaily(date) {
  const res = await fetch(`/api/daily/${encodeURIComponent(date)}`, { method: 'POST' });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.roomId) throw new Error(body.error || 'Couldn’t open that puzzle.');
  location.href = `/r/${body.roomId}`;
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

// The date first, so it's what's left when a narrow screen cuts the line short.
export function byline(p, today) {
  return [shortDate(p.date, today), p.author && `By ${p.author}`, p.width && p.height ? `${p.width}×${p.height}` : ''].filter(Boolean).join(' · ');
}

// A small picture of a grid ({ w, h, grid } as a room's summary gives it):
// blocks, empty squares and filled squares.
export function thumb(r) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'thumb');
  svg.setAttribute('viewBox', `0 0 ${r.w} ${r.h}`);
  svg.setAttribute('aria-hidden', 'true');
  const rect = (x, y, w, h, cls) => {
    const el = document.createElementNS(SVG, 'rect');
    for (const [k, v] of Object.entries({ x, y, width: w, height: h })) el.setAttribute(k, v);
    if (cls) el.setAttribute('class', cls);
    svg.append(el);
  };
  rect(0, 0, r.w, r.h, 'bg');
  const grid = typeof r.grid === 'string' && r.grid.length === r.w * r.h ? r.grid : EMPTY.repeat(r.w * r.h);
  for (let i = 0; i < grid.length; i++) {
    if (grid[i] !== BLOCK) rect((i % r.w) + 0.05, Math.floor(i / r.w) + 0.05, 0.9, 0.9, grid[i] === FILLED ? 'f' : null);
  }
  return el('div', 'thumb-box', [svg]);
}

// A day's puzzle's picture: this browser's room for it, showing how far it
// got, or else the grid's shape from the index. None if neither is known.
export function dailyThumb(p, state = stateFor(p.date)) {
  const r = state.room;
  if (r?.w && r?.h) return thumb(r);
  if (p.blocks && p.width && p.height) return thumb({ w: p.width, h: p.height, grid: p.blocks });
  return null;
}

// A row for one day's puzzle: its picture, title and byline, and its state.
// Pressing it goes to this browser's room for it, or opens a new one with
// open(date, row).
export function dailyRow(p, today, open) {
  const state = stateFor(p.date);
  const href = roomHref(state);
  const main = document.createElement(href ? 'a' : 'button');
  main.className = 'row-link daily-link';
  if (href) main.href = href;
  else {
    main.type = 'button';
    main.addEventListener('click', () => open(p.date, main));
  }
  const label = el('span', `row-state ${state.kind}`, stateLabel(state));
  main.append(
    dailyThumb(p, state) ?? el('div', 'thumb-box'),
    el('div', 'row-body', [el('div', 'row-title', p.title), el('div', 'row-detail', byline(p, today))]),
    label,
  );
  main.setAttribute('aria-label', `${dayLabel(p.date, today, true)}: ${p.title}. ${stateLabel(state)}`);
  return el('li', 'row', [main]);
}

export function el(tag, cls, children) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (children !== undefined) e.append(...[].concat(children));
  return e;
}
