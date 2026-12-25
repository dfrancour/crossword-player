// One row for any puzzle in a list, on the home page and the archive: its
// title and byline, then what this browser has done with it, and its grid at
// the end. A room shows the same way wherever it's listed: progress, clock and
// who's there while it's unfinished, the time once it's solved. A daily puzzle
// without a room is a button to open one; on the lead it says Play.

import { fmtTime, forgetRoom, paint, progress, rooms, saveRoom, sizeOf } from './common.mjs';
import { DAILY_AUTHOR, dayLabel, el, isAcrostic, roomHref, shortDate, stateFor, stateLabel } from './daily.mjs';
import { thumb } from './thumb.mjs';

const SVG = 'http://www.w3.org/2000/svg';

// ---------- rooms, as they are now ----------

const live = new Map(); // room id -> { players connected now, started }, from the server

// Asks each of this browser's rooms how it's doing now: others may have
// filled squares or finished it, or it may have expired. Saves what it hears.
export async function refreshRooms() {
  await Promise.all(rooms().filter((r) => !r.gone).map(async (r) => {
    let res, s;
    try {
      res = await fetch(`/api/room/${encodeURIComponent(r.id)}/summary`);
      s = res.ok ? await res.json() : null;
    } catch { return; }
    if (res.status === 404) {
      if (r.solved) saveRoom(r.id, { gone: true });
      else forgetRoom(r.id);
    } else if (s) {
      const { title, author, w, h, kind, daily, grid, elapsedMs, solved } = s;
      saveRoom(r.id, { title, author, w, h, ...(kind && { kind }), daily: daily ?? null, grid, elapsedMs, solved });
      live.set(r.id, { players: s.players, started: s.started });
    }
  }));
}

const clock = (r) => fmtTime(Math.floor((r.elapsedMs ?? 0) / 1000));

// How far along an unfinished room is, and its clock.
function roomMeta(r) {
  const fill = el('span');
  fill.style.setProperty('--p', progress(r.grid));
  return el('div', 'room-meta', [el('div', 'bar', fill), clock(r)]);
}

// Who's in a room now, or who was, and when: two parts, which are two lines on
// a phone's lead. more: what else to say with the second.
function roomStatus(r, more = '') {
  const { players = [], started } = live.get(r.id) ?? {};
  const status = el('div', 'room-status');
  if (players.length) {
    status.classList.add('live');
    const who = el('span', 'solvers');
    for (const p of players) {
      const dot = el('i');
      paint(dot, p.color);
      who.append(dot);
    }
    who.append(names(players.map((p) => p.name)));
    status.append(who, ' ', el('span', 'said-rest', dotted([`${players.length === 1 ? 'is' : 'are'} ${started === false ? 'waiting to start' : 'solving now'}`, more])));
  } else {
    // After "5 hours ago", a clock alone would read as the time of day.
    const rest = el('span', 'said-rest', dotted([ago(r.seenAt), more && `${more} so far`]));
    status.append(...(r.with?.length ? [el('span', 'solvers', `With ${names(r.with)}`), el('span', 'said-dot', DOT), rest] : [rest]));
  }
  return status;
}

// A solved room: its score, how long it took, what was revealed, with
// whom, and when. With someone, it's in two parts too.
function solvedLine(r) {
  const s = r.solved;
  const how = [`${s.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(s.seconds)}`, s.revealedSquares ? `${s.revealedSquares} revealed` : ''];
  // A daily puzzle solved on its day: the line above has the date.
  const when = r.daily === localDate(s.at) ? '' : day(s.at);
  const parts = r.with?.length
    ? [el('span', 'said-how', dotted(how)), el('span', 'said-dot', DOT), el('span', 'said-rest', [el('span', 'solvers', `with ${names(r.with)}`), ...(when ? [el('span', 'said-when', `${DOT}${when}`)] : [])])]
    : [dotted([...how, when])];
  return [...(Number.isFinite(s.score) ? [scoreMark(s.score)] : []), el('span', 'solve-line', parts)];
}

// The score, ahead of the time it took.
function scoreMark(score) {
  const mark = el('span', 'score-mark', String(score));
  mark.title = `Score ${score}`;
  return mark;
}

// ---------- rows ----------

// What tells this puzzle from the rest: the date, then an author or a size
// only when it isn't the usual one. An acrostic's size is its letters, and a
// daily one says it's one, as its day has a crossword too, unless the list is
// only of them (apart).
export function byline({ date, author, w, h, kind, grid }, today, apart = false) {
  return [
    date && shortDate(date, today),
    author && !(date && author === DAILY_AUTHOR) && `By ${author}`,
    date && isAcrostic({ kind }) && !apart && 'Acrostic',
    w && h && !(w === 15 && h === 15 && kind !== 'acrostic') ? sizeOf({ w, h, kind, grid }) : '',
  ].filter(Boolean).join(' · ');
}

// A day's puzzle (from the index). Pressing it goes to this browser's room for
// it, or opens a new one with open(p, label), label being the element that
// says Play on the lead and nothing in a row, until it says Opening….
// mine: this browser's rooms, read once for the whole list.
export function dailyRow(p, today, open, mine) {
  const state = stateFor(p, mine), r = state.room;
  const main = pressed(roomHref(state), (label) => open(p, label));
  main.append(...rowParts({ title: p.title, line: dailyLine(p, today), room: r, picture: dailyPicture(p, r), label: el('span', 'row-state') }));
  main.setAttribute('aria-label', `${dayLabel(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}: ${p.title}. ${stateLabel(state)}`);
  return el('li', 'row', main);
}

// The newest puzzle of its kind, on the home page, or a day's on its own page:
// its title large, its date, and a button's shape that says Play, or Resume
// under who's there and its clock: its picture shows how far along it is. Solved, it has its score there instead, and
// Play again only once that room has expired. All of it presses.
export function dailyLead(p, today, open, mine) {
  const state = stateFor(p, mine), r = state.room;
  const href = roomHref(state);
  const main = pressed(href, (label) => open(p, label));
  main.classList.add('lead-link');
  const unfinished = state.kind === 'resume';
  const status = unfinished && roomStatus(r, clock(r));
  const says = unfinished ? 'Resume' : href ? '' : 'Play';
  const act = el('div', 'lead-act');
  if (says) act.append(el('span', 'row-state', says));
  if (r && !unfinished) act.append(el('div', 'lead-solved', solvedLine(r)));
  main.append(
    el('div', 'row-title', p.title),
    el('div', 'row-detail', dailyLine(p, today)),
    ...(status ? [status] : []),
    act,
    dailyPicture(p, r),
  );
  // It's called what its button says, for those who say it to press it.
  main.setAttribute('aria-label', [
    says ? `${says}: ${p.title}` : p.title,
    `${shortDate(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}`,
    unfinished ? `${Math.round(progress(r.grid) * 100)}%` : r && stateLabel(state),
  ].filter(Boolean).join('. '));
  return main;
}

const dailyLine = (p, today) => byline({ date: p.date, author: p.author, w: p.width, h: p.height, kind: p.kind, grid: p.blocks }, today, true);

// This browser's room for it, filled in as far as it got, or else its shape.
function dailyPicture(p, r) {
  if (r?.w && r?.h) return thumb(r);
  return p.blocks && p.width && p.height ? thumb({ w: p.width, h: p.height, grid: p.blocks }) : el('div', 'thumb-box');
}

// One of this browser's rooms and, given forgot, a button to forget it, which
// forgot() follows. One that has expired is just what it was.
export function roomRow(r, today, forgot) {
  const main = r.gone ? el('div', 'row-link gone') : pressed(`/r/${r.id}`);
  if (r.gone) main.title = 'This room has expired';
  main.append(...rowParts({
    title: r.title,
    line: byline({ date: r.daily, author: r.author, w: r.w, h: r.h, kind: r.kind, grid: r.grid }, today),
    room: r,
    picture: thumb(r),
  }));
  const li = el('li', 'row', main);
  if (!forgot) return li;
  const b = el('button', 'forget', icon('M18 6 6 18M6 6l12 12'));
  b.type = 'button';
  b.title = 'Remove from this list';
  b.setAttribute('aria-label', `Remove ${r.title} from this list`);
  b.addEventListener('click', () => { forgetRoom(r.id); forgot(); });
  li.append(b);
  return li;
}

// A link to a room, or without one a button that opens it, given what says so.
function pressed(href, open) {
  const main = el(href ? 'a' : 'button', 'row-link');
  if (href) main.href = href;
  else {
    main.type = 'button';
    main.addEventListener('click', () => open(main.querySelector('.row-state')));
  }
  return main;
}

function rowParts({ title, line, room, picture, label }) {
  const body = el('div', 'row-body', [el('div', 'row-title', title), el('div', 'row-detail', line)]);
  if (room?.solved) body.append(el('div', 'row-detail', solvedLine(room)));
  else if (room && !room.gone) {
    body.append(roomMeta(room), roomStatus(room));
  }
  return [body, ...(label ? [label] : []), picture];
}

// A line icon, as the player's are.
function icon(d) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// ---------- formatting ----------

// Things in a line, with a dot between them: it breaks after one, not within a thing.
const DOT = '\u00a0· ';
const dotted = (parts) => parts.filter(Boolean).map((s) => s.replaceAll(' ', '\u00a0')).join(DOT);

function names(list) {
  const shown = list.length > 3 ? [...list.slice(0, 2), `${list.length - 2} others`] : list;
  return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(shown);
}

function ago(ms) {
  const s = (ms - Date.now()) / 1000;
  if (s > -60) return 'Just now';
  const rtf = new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' });
  for (const [unit, size] of [['day', 86400], ['hour', 3600], ['minute', 60]]) {
    if (-s >= size) return cap(rtf.format(Math.round(s / size), unit));
  }
  return 'Just now';
}

function day(ms) {
  const d = new Date(ms), today = new Date();
  const days = Math.round((new Date(today.toDateString()) - new Date(d.toDateString())) / 86400_000);
  if (days < 2) return cap(new Intl.RelativeTimeFormat(undefined, { numeric: 'auto' }).format(-days, 'day'));
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}

// The day an instant falls on here, as a puzzle's date is written.
function localDate(ms) {
  const d = new Date(ms);
  return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
}

function cap(s) { return s[0].toUpperCase() + s.slice(1); }
