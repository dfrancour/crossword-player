// One row for any puzzle in a list, on the home page and the archive: its
// grid, filled in as far as it got, then its title and byline, and what this
// browser has done with it. That's a line, the same wherever it's
// listed: its clock while it's unfinished, or who's there now, and the score
// and time once it's solved. Pressing a daily puzzle without a room opens one;
// on the lead it says Play together.

import { fmtTime, forgetRoom, isAt, paint, progress, reached, rooms, saveRoom, whereIs } from './common.mjs';
import { allSeen, dropGame, pagesHere } from './device.mjs';
import { dayPath } from '../core/daily.mjs';
import { DAILY_AUTHOR, byline, dayLabel, el, isAcrostic, roomHref, shortDate, stateFor, stateLabel } from './daily.mjs';
import { thumb } from './thumb.mjs';

/**
 * @import { Room } from '../core/room.mjs'
 * @import { RoomRecord } from './common.mjs'
 * @import { Listed } from './daily.mjs'
 * What a room says of itself now.
 * @typedef {ReturnType<Room['summary']>} Summary
 */

const SVG = 'http://www.w3.org/2000/svg';

// ---------- rooms, as they are now ----------

/** @type {Map<string, Pick<Summary, 'players' | 'started'>>} */
const live = new Map(); // room id -> { players connected now, started }, from the server

// Asks each of this browser's rooms how it's doing now: others may have
// filled squares or finished it, or it may have expired. Saves what it hears.
export async function refreshRooms() {
  // Boards this browser can still show as they were.
  const seen = pagesHere() ? await allSeen().catch(() => new Set()) : new Set();
  await Promise.all(rooms().filter((r) => whereIs(r) === 'room').map(async (r) => {
    let res;
    /** @type {Summary | null} */
    let s;
    try {
      res = await fetch(`/api/room/${encodeURIComponent(r.id)}/summary`);
      s = res.ok ? await res.json() : null;
      reached(res);
    } catch { return; }
    if (res.status === 404) {
      if (r.solved || seen.has(r.id)) saveRoom(r.id, isAt('gone'));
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
// lead, where who solved it says in which color too (key).
/** @param {RoomRecord} r */
function howItWent(r, key = false) {
  const { players = [], started } = live.get(r.id) ?? {};
  if (!r.solved && players.length) {
    const who = el('span', 'dots');
    for (const p of players) {
      const dot = el('i');
      paint(dot, p.color);
      who.append(dot);
    }
    const does = `${players.length === 1 ? 'is' : 'are'} ${started === false ? 'waiting to start' : 'solving now'}`;
    return el('div', 'went live', [who, whoever(players.map((p) => p.name), (n) => `${n} ${does}`, `${players.length} people`)]);
  }
  const how = r.solved
    ? `${r.solved.revealedSquares ? 'Finished' : 'Solved'} in ${fmtTime(r.solved.seconds)}`
    : `${fmtTime(Math.floor((r.elapsedMs ?? 0) / 1000))} so far`;
  const solvers = r.solved?.players ?? [];
  if (key && solvers.length > 1) return el('div', 'went', [el('span', null, how), keyOf(solvers)]);
  return el('div', 'went', [el('span', null, how), ...(r.with?.length ? [' ', whoever(r.with, (n) => `with ${n}`)] : [])]);
}

// Who solved it, each a square of their color and a name, this player first. As
// much as there's the width for: every name, or this player's and how many
// others, or how many, with their colors or at least without.
/** @param {{ name: string, color: string, you?: boolean }[]} players */
function keyOf(players) {
  const all = [...players].sort((a, b) => Number(!!b.you) - Number(!!a.you)), n = all.length;
  const square = (/** @type {string} */ color) => { const i = el('i'); paint(i, color); return i; };
  const part = (/** @type {typeof all} */ who, /** @type {string} */ says) => el('span', null, [...who.map((p) => square(p.color)), says]);
  const name = (/** @type {typeof all[0]} */ p) => part([p], p.you ? 'You' : p.name);
  const ways = [
    () => all.map(name),
    () => [name(all[0]), part(all.slice(1), n === 2 ? '1 other' : `${n - 1} others`)],
    () => [part(all, `${n} people`)],
    () => [part([], `${n} people`)],
  ];
  const key = el('div', 'key');
  const fit = () => {
    for (const way of ways) {
      key.replaceChildren(...way());
      if (key.scrollWidth <= key.clientWidth) return;
    }
  };
  new ResizeObserver(fit).observe(key);
  return key;
}

// A solve's score, ahead of the time it took. A room from before there were
// scores has none.
/** @param {{ score?: number }} solved */
function scoreMark({ score }) {
  if (!Number.isFinite(score)) return [];
  const mark = el('span', 'score-mark', String(score));
  mark.title = `Score ${score}`;
  return [mark];
}

// ---------- rows ----------

// A day's puzzle (from the index), in its month. Pressing it goes to this
// browser's room for it, or opens a new one with open(p).
// mine: this browser's rooms, read once for the whole list.
// said: what came of pressing it, { opening } or, if it couldn't be opened,
// { error }: why, in place of how it went.
/**
 * @param {Listed} p
 * @param {string} today
 * @param {(p: Listed) => void} open
 * @param {RoomRecord[]} mine
 * @param {{ opening?: boolean, error?: string }} [said]
 */
export function dailyRow(p, today, open, mine, { opening = false, error = '' } = {}) {
  const state = stateFor(p, mine), r = state.room;
  const href = roomHref(state);
  if (href) error = ''; // it's been opened since
  const main = pressed(href, dayPath(p), () => open(p));
  /** @type {Parts} */
  const parts = { title: p.title, line: madeLine(p.date, p.author, p.date), room: r, error, picture: dailyPicture(p, r) }; // the month says the year
  // In its date's place, so nothing moves.
  main.append(...rowParts(opening ? { ...parts, line: el('span', 'row-state', 'Opening…') } : parts));
  main.setAttribute('aria-label', `${dayLabel(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}: ${p.title}. By ${p.author}. ${opening ? 'Opening…' : error || stateLabel(state)}`);
  const row = el('li', 'row', main);
  row.dataset.date = p.date;
  return row;
}

// The newest puzzle of its kind, on the home page: its title large, its date,
// and a button's shape that says Play together, as it makes a room for others to
// join, or Resume under its clock. With no connection there's no room to make,
// and it says Play offline. Solved, it has its score there instead, and Play
// together again only once that room has expired. All of it presses, and goes
// there, but for who made it, which goes to what About says of them. A link can't
// be in a link, so the line with that comes after, and the styles put it in its
// place. On a day's own page it's only the picture and then the rest, as its title
// and dailyWhen() are in the bar over it.
/**
 * @param {Listed} p
 * @param {string} today
 * @param {(p: Listed, label: HTMLElement) => void} open  label: what says so, while it opens
 * @param {RoomRecord[]} mine
 * @param {{ offline?: boolean, page?: boolean, error?: string }} [how]  offline: which the
 *   button says too. page: it's on its own page, where error is why it couldn't be opened
 */
export function dailyLead(p, today, open, mine, { offline = false, page = false, error = '' } = {}) {
  const state = stateFor(p, mine), r = state.room;
  const href = roomHref(state);
  if (href) error = ''; // it's been opened since
  const main = pressed(href, dayPath(p), (label) => { if (label) open(p, label); });
  main.classList.add('lead-link');
  const unfinished = state.kind === 'resume' ? state.room : null;
  const [online, off] = unfinished ? ['Resume', 'Resume offline'] : href ? ['', ''] : ['Play together', 'Play offline'];
  const says = offline ? off : online;
  const button = says ? [el('span', 'row-state', says)] : [];
  const solved = r && !unfinished ? [el('div', page ? 'day-solved' : 'lead-solved', [...scoreMark(r.solved), howItWent(r, true)])] : [];
  const picture = dailyPicture(p, r, page ? 400 : 160); // pages.css, --pic
  if (page) {
    if (p.width && p.height) picture.style.setProperty('--tall', String(p.height / p.width));
    main.append(picture, el('div', 'day-act', [...solved, ...button, ...(error ? [el('div', 'row-error', error)] : [])]));
  } else main.append(el('div', 'row-title', p.title), ...(unfinished ? [howItWent(unfinished)] : []), el('div', 'lead-act', [...button, ...solved]), picture);
  // It's called what its button says, for those who say it to press it.
  main.setAttribute('aria-label', [
    says ? `${says}: ${p.title}` : p.title,
    `${shortDate(p.date, today, true)}${isAcrostic(p) ? ', acrostic' : ''}`,
    unfinished ? `${Math.round(progress(unfinished.grid) * 100)}%` : r && stateLabel(state),
    error,
  ].filter(Boolean).join('. '));
  // It's the newest, so its year goes without saying.
  return [main, el('div', 'row-detail', signed(madeLine(page ? null : p.date, p.author, p.date)))];
}

// A line with who makes the daily puzzles as a link to what About says of them.
/** @param {string} line */
function signed(line) {
  const [before, after] = line.split(DAILY_AUTHOR);
  if (after === undefined) return line;
  const maker = el('a', 'maker', DAILY_AUTHOR);
  maker.href = `/about#${DAILY_AUTHOR}`;
  return [before, maker, after];
}

// For a day's own page, its date, and how it's going if it is.
/** @param {Listed} p @param {string} today @param {RoomRecord[]} mine */
export function dailyWhen(p, today, mine) {
  const state = stateFor(p, mine);
  return [el('div', 'row-detail', byline({ date: p.date, w: p.width, h: p.height, kind: p.kind }, today)), ...(state.kind === 'resume' ? [howItWent(state.room)] : [])];
}

// What a daily puzzle's line says in a list and on the home page: its date and who
// made it, which is one line on any phone. Its kind and its size are in its picture.
/** @type {(date: string | null, author: string | undefined, today: string) => string} */
const madeLine = (date, author, today) => byline({ date, author }, today);

// This browser's room for it, filled in as far as it got, or else its shape.
/** @param {Listed} p @param {RoomRecord | undefined} r @param {number} [px] */
function dailyPicture(p, r, px) {
  if (r?.w && r?.h) return thumb(r, px);
  return p.blocks && p.width && p.height ? thumb({ w: p.width, h: p.height, grid: p.blocks }) : el('div', 'thumb-box');
}

// One of this browser's rooms and, given forgot, a button to forget it, which
// forgot() follows. One that has expired is just what it was, or if it was never
// finished, the way to its board as this browser last saw it.
/** @param {RoomRecord} r @param {string} today @param {() => void} [forgot] */
export function roomRow(r, today, forgot) {
  const where = whereIs(r);
  const main = where === 'gone' && r.solved ? el('div', 'row-link gone') : pressed(`/r/${r.id}`);
  if (where === 'gone') main.title = 'This room has expired';
  main.append(...rowParts({
    title: r.title,
    line: r.daily ? madeLine(r.daily, r.author, today) : byline({ author: r.author, w: r.w, h: r.h, kind: r.kind }, today),
    room: r,
    picture: thumb(r),
  }));
  const li = el('li', 'row', main);
  if (!forgot) return li;
  const b = el('button', 'forget', icon('M18 6 6 18M6 6l12 12'));
  b.type = 'button';
  b.title = 'Remove from this list';
  b.setAttribute('aria-label', `Remove ${r.title} from this list`);
  b.addEventListener('click', () => {
    // A room is still there for whoever has its link. A game on this device isn't.
    if (where === 'device') {
      if (!confirm(`Delete “${r.title}” from this device?`)) return;
      dropGame(r.id).catch(() => {});
    }
    forgetRoom(r.id);
    forgot();
  });
  li.append(b);
  return li;
}

// A link to a room, or without one to the puzzle's own page (day), to copy, open
// in another tab or be found by: just pressed, it opens a room instead, with
// open, given what says so, if the link has that.
/**
 * @param {string | null} href
 * @param {string} [day]
 * @param {(label: HTMLElement | null) => void} [open]
 */
function pressed(href, day = '', open = () => {}) {
  const main = el('a', 'row-link');
  main.href = href || day;
  if (!href) {
    main.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      open(main.querySelector('.row-state'));
    });
  }
  return main;
}

/**
 * @typedef {object} Parts
 * @property {string} [title]
 * @property {string | Node} line
 * @property {RoomRecord} [room]
 * @property {string} [error]
 * @property {HTMLElement} picture
 * @param {Parts} parts
 */
function rowParts({ title, line, room, error, picture }) {
  const body = el('div', 'row-body', [el('div', 'row-title', title), el('div', 'row-detail', line)]);
  if (error) body.append(el('div', 'row-error', error));
  else if (room?.solved) body.append(el('div', 'row-went', [...scoreMark(room.solved), howItWent(room)]));
  else if (room && whereIs(room) !== 'gone') body.append(el('div', 'row-went', howItWent(room)));
  return [picture, body];
}

// A line icon, as the player's are.
/** @param {string} d */
export function icon(d) {
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('class', 'icon');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(SVG, 'path');
  path.setAttribute('d', d);
  svg.append(path);
  return svg;
}

// People by name, as say() puts them: all of them if there's the width, or else
// the first and how many others, or else only how many. Never part of a name,
// unless there's only the one. pages.css picks (.solvers); it's read out in full.
/** @param {string[]} list @param {(names: string) => string} say */
function whoever(list, say, count = `${list.length} others`) {
  const and = (/** @type {string[]} */ names) => say(new Intl.ListFormat(undefined, { type: 'conjunction' }).format(names));
  if (list.length === 1) return el('span', 'solvers one', and(list));
  const less = el('span', 'less');
  less.setAttribute('aria-hidden', 'true');
  less.dataset.first = and([list[0], list.length === 2 ? '1 other' : `${list.length - 1} others`]);
  less.dataset.count = say(count);
  return el('span', 'solvers', [less, el('span', 'all', and(list))]);
}
