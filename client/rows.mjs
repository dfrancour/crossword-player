// One row for any puzzle in a list, on the home page and the archive: its
// title and byline, then what this browser has done with it, and its grid at
// the end, filled in as far as it got. That's a line, the same wherever it's
// listed: its clock while it's unfinished, or who's there now, and the score
// and time once it's solved. A daily puzzle without a room is a button to open
// one; on the lead it says Play.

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

// How it went in a room, or is going, and who with: "12:34 so far with Ana",
// "Solved in 25:40 with Ana and Theo". Or, while others are there, who: "Ana is
// solving now". It reads as a sentence, on one line in a row and two on the
// lead, where the names are what's cut short if there isn't the width.
function howItWent(r) {
  const { players = [], started } = live.get(r.id) ?? {};
  if (!r.solved && players.length) {
    const who = el('span', 'solvers');
    for (const p of players) {
      const dot = el('i');
      paint(dot, p.color);
      who.append(dot);
    }
    who.append(names(players.map((p) => p.name)));
    return el('div', 'went live', [who, ' ', el('span', null, `${players.length === 1 ? 'is' : 'are'} ${started === false ? 'waiting to start' : 'solving now'}`)]);
  }
  const how = r.solved
    ? `${r.solved.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(r.solved.seconds)}`
    : `${fmtTime(Math.floor((r.elapsedMs ?? 0) / 1000))} so far`;
  return el('div', 'went', [el('span', null, how), ...(r.with?.length ? [' ', el('span', 'solvers', `with ${names(r.with)}`)] : [])]);
}

// A solve's score, ahead of the time it took. A room from before there were
// scores has none.
function scoreMark({ score }) {
  if (!Number.isFinite(score)) return [];
  const mark = el('span', 'score-mark', String(score));
  mark.title = `Score ${score}`;
  return [mark];
}

// ---------- rows ----------

// What tells this puzzle from the rest: the date, then an author or a size
// only when it isn't the usual one. An acrostic says it's one, as most puzzles
// aren't, unless the list is only of them (apart).
export function byline({ date, author, w, h, kind }, today, apart = false) {
  return [
    date && shortDate(date, today),
    author && !(date && author === DAILY_AUTHOR) && `By ${author}`,
    isAcrostic({ kind }) && !apart && 'Acrostic',
    w && h && !(w === 15 && h === 15) && sizeOf({ w, h, kind }),
  ].filter(Boolean).join(' · ');
}

// A day's puzzle (from the index). Pressing it goes to this browser's room for
// it, or opens a new one with open(p).
// mine: this browser's rooms, read once for the whole list.
// said: what came of pressing it, { opening } or, if it couldn't be opened,
// { error }: why, in place of how it went.
export function dailyRow(p, today, open, mine, { opening = false, error = '' } = {}) {
  const state = stateFor(p, mine), r = state.room;
  const href = roomHref(state);
  if (href) error = ''; // it's been opened since
  const main = pressed(href, () => open(p));
  const parts = { title: p.title, line: dailyLine(p, today), room: r, error, picture: dailyPicture(p, r) };
  main.append(...rowParts(opening ? { ...parts, label: el('span', 'row-state', 'Opening…') } : parts));
  main.setAttribute('aria-label', `${dayLabel(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}: ${p.title}. ${opening ? 'Opening…' : error || stateLabel(state)}`);
  const row = el('li', 'row', main);
  row.dataset.date = p.date;
  return row;
}

// The newest puzzle of its kind, on the home page, or a day's on its own page:
// its title large, its date, and a button's shape that says Play, or Resume
// under its clock. Solved, it has its score there instead, and Play again only
// once that room has expired. All of it presses.
export function dailyLead(p, today, open, mine) {
  const state = stateFor(p, mine), r = state.room;
  const href = roomHref(state);
  const main = pressed(href, (label) => open(p, label));
  main.classList.add('lead-link');
  const unfinished = state.kind === 'resume';
  const says = unfinished ? 'Resume' : href ? '' : 'Play';
  const act = el('div', 'lead-act');
  if (says) act.append(el('span', 'row-state', says));
  if (r && !unfinished) act.append(el('div', 'lead-solved', [...scoreMark(r.solved), howItWent(r)]));
  main.append(
    el('div', 'row-title', p.title),
    el('div', 'row-detail', dailyLine(p, today)),
    ...(unfinished ? [howItWent(r)] : []),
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

const dailyLine = (p, today) => byline({ date: p.date, author: p.author, w: p.width, h: p.height, kind: p.kind }, today, true);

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
    line: byline({ date: r.daily, author: r.author, w: r.w, h: r.h, kind: r.kind }, today),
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

function rowParts({ title, line, room, error, picture, label }) {
  const body = el('div', 'row-body', [el('div', 'row-title', title), el('div', 'row-detail', line)]);
  if (error) body.append(el('div', 'row-error', error));
  else if (room?.solved) body.append(el('div', 'row-went', [...scoreMark(room.solved), howItWent(room)]));
  else if (room && !room.gone) body.append(el('div', 'row-went', howItWent(room)));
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

// Up to three people by name, or the first two and how many more.
function names(list) {
  const shown = list.length > 3 ? [...list.slice(0, 2), `${list.length - 2} others`] : list;
  return new Intl.ListFormat(undefined, { type: 'conjunction' }).format(shown);
}
