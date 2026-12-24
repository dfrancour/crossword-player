// One row for any puzzle in a list, on the home page and the archive: its
// grid, title and byline, and then what this browser has done with it. A
// room shows the same way wherever it's listed: progress, clock and who's
// there while it's unfinished, the time once it's solved. A daily puzzle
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

// An unfinished room's progress and clock, then who's there now (or who was, and when).
export function roomStatus(r) {
  const filled = progress(r.grid);
  const bar = el('div', 'bar');
  const fill = el('span');
  fill.style.setProperty('--p', filled);
  bar.append(fill);

  const { players = [], started } = live.get(r.id) ?? {};
  const status = el('div', 'room-status');
  if (players.length) {
    status.classList.add('live');
    for (const p of players) {
      const dot = el('i');
      paint(dot, p.color);
      status.append(dot);
    }
    status.append(`${names(players.map((p) => p.name))} ${players.length === 1 ? 'is' : 'are'} ${started === false ? 'waiting to start' : 'solving now'}`);
  } else {
    status.textContent = [r.with?.length ? `With ${names(r.with)}` : '', ago(r.seenAt)].filter(Boolean).join(' · ');
  }
  return [
    el('div', 'room-meta', [bar, el('span', null, `${Math.round(filled * 100)}%`), el('span', null, fmtTime(Math.floor((r.elapsedMs ?? 0) / 1000)))]),
    status,
  ];
}

// A solved room: its score, how long it took, what was revealed, with
// whom, and when.
function solvedLine(r) {
  const s = r.solved;
  const text = [
    `${s.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(s.seconds)}`,
    s.revealedSquares ? `${s.revealedSquares} revealed` : '',
    r.with?.length ? `with ${names(r.with)}` : '',
    // A daily puzzle solved on its day: the line above has the date.
    r.daily === localDate(s.at) ? '' : day(s.at),
  ].filter(Boolean).join(' · ');
  return Number.isFinite(s.score) ? [scoreMark(s.score), text] : text;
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
  return el('li', 'row', [dailyLink(p, today, open, mine)]);
}

// The newest puzzle of its kind, on the home page: the same as its row, larger,
// and always with a button that says what pressing it does. Today's says so
// on that button, in place of its date; an older one keeps its date, as
// Yesterday when that's so. what: what the button calls it.
export function dailyLead(p, today, open, mine, what = 'puzzle') {
  const isToday = p.date === today;
  const main = dailyLink(p, today, open, mine, isToday ? `Play today’s ${what}` : 'Play');
  main.classList.add('lead-link');
  const state = stateFor(p, mine);
  if (!main.querySelector('.row-state')) {
    main.append(el('span', 'row-state', state.kind === 'solved' ? 'Results' : 'Resume'));
  }
  // It's called what its button says, for those who say it to press it.
  main.setAttribute('aria-label', [
    `${main.querySelector('.row-state').textContent}: ${p.title}`,
    `${dayLabel(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}`,
    state.kind !== 'play' && stateLabel(state).replace('Resume · ', ''),
  ].filter(Boolean).join('. '));
  const line = main.querySelector('.row-detail');
  const date = shortDate(p.date, today);
  if (isToday) {
    line.textContent = line.textContent.split(' · ').filter((part) => part !== date).join(' · ');
    if (!line.textContent) line.remove();
  } else {
    line.textContent = line.textContent.replace(date, dayLabel(p.date, today));
  }
  return main;
}

function dailyLink(p, today, open, mine, say = '') {
  const state = stateFor(p, mine);
  const r = state.room;
  const main = link({
    title: p.title,
    line: byline({ date: p.date, author: p.author, w: p.width, h: p.height, kind: p.kind, grid: p.blocks }, today, true),
    room: r,
    picture: r?.w && r?.h ? thumb(r) : p.blocks && p.width && p.height ? thumb({ w: p.width, h: p.height, grid: p.blocks }) : null,
    href: roomHref(state),
    open: (label) => open(p, label),
    say,
  });
  main.setAttribute('aria-label', `${dayLabel(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}: ${p.title}. ${stateLabel(state)}`);
  return main;
}

// One of this browser's rooms and, given forgot, a button to forget it, which
// forgot() follows.
export function roomRow(r, today, forgot) {
  const li = el('li', 'row', [link({
    title: r.title,
    line: byline({ date: r.daily, author: r.author, w: r.w, h: r.h, kind: r.kind, grid: r.grid }, today),
    room: r,
    picture: thumb(r),
    href: r.gone ? null : `/r/${r.id}`,
    stacked: !r.daily,
  })]);
  if (!forgot) return li;
  const b = el('button', 'forget', icon('M18 6 6 18M6 6l12 12'));
  b.type = 'button';
  b.title = 'Remove from this list';
  b.setAttribute('aria-label', `Remove ${r.title} from this list`);
  b.addEventListener('click', () => { forgetRoom(r.id); forgot(); });
  li.append(b);
  return li;
}

// A link to the room; else, given open, a button that opens a new one (saying
// say); else (an expired room) just what it was. stacked: its line goes under
// its title rather than beside it.
function link({ title, line, room, picture, href, open, say, stacked }) {
  const main = el(href ? 'a' : open ? 'button' : 'div', 'row-link');
  const body = el('div', 'row-body', [el('div', 'row-title', title), el('div', 'row-detail', line)]);
  if (stacked) body.classList.add('stacked');
  if (room?.solved) body.append(el('div', 'row-detail', solvedLine(room)));
  else if (room && !room.gone) body.append(...roomStatus(room));
  main.append(picture ?? el('div', 'thumb-box'), body);
  if (href) main.href = href;
  else if (open) {
    const label = el('span', 'row-state', say);
    main.type = 'button';
    main.append(label);
    main.addEventListener('click', () => open(label));
  } else {
    main.classList.add('gone');
    main.title = 'This room has expired';
  }
  return main;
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
