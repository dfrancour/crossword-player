// Cloudflare Worker: serves the player, creates rooms from uploaded puzzles,
// and hands each room's and voice call's WebSockets to its Durable Object.
//
// There are no accounts. A room's link is the only way into it, so room ids
// are 128-bit random values.
//
// Routes:
//   GET  /                 home page: the daily puzzle, open a file, return to your rooms
//                          Asked for as Markdown, it's /llms.txt
//   GET  /llms.txt         how to use the site without its pages (client/llms.txt)
//   GET  /crosswords, /acrostics   the archive of each kind, a month at a time: the newest
//   GET  /crosswords/<YYYY-MM>, /acrostics/<YYYY-MM>   another
//   GET  /crosswords/<date>, /acrostics/<date>   one day's
//   GET  /crosswords/<date>/grid.png, /acrostics/<date>/grid.png   the picture in its link preview
//   GET  /my-puzzles       every room this browser has played
//   GET  /about            what the site is, what it keeps and who to write to; /privacy goes there
//   GET  /move             at the old address only: hands over what the browser kept there (client/moved.mjs)
//   GET  /r/<room>         the player, its link preview naming the room's puzzle
//   GET  /r/<room>/grid.png   the picture in that preview: the puzzle's empty grid
//   GET  /static/<file>    client files (client/), and /static/eggs/<file>, the wordmark's words
//   GET  /sw.js           what lets the installed app open with no connection (client/sw.js)
//   GET  /core/<file>.mjs  the rules and format the browser shares with the server (core/)
//   POST /api/rooms        body: an .ipuz or .puz file, or a puzzle (core/format.mjs)
//                          -> { roomId, url, warnings? }
//                          ?call=, the voice call whoever opens it is in
//   POST /api/rooms/<room> body: { puzzle, story, player, name }, a game played on someone's
//                          device with no connection, for it to have a room (core/retell.mjs) -> { roomId, url }
//   GET  /api/room/<room>  the room's puzzle without answers
//   GET  /api/room/<room>/summary   progress and who's there, for the home page
//   GET  /api/room/<room>/ipuz      the puzzle, answers included, as an .ipuz download
//   GET  /api/daily        { today, puzzles: the newest few of each kind, more } (core/daily.mjs)
//   GET  /api/daily/all    { today, puzzles: every one }
//   GET  /api/daily/puzzles?of=<kind>/<date>,…   those puzzles, answers included, for the
//                          installed app, or a game with no room: { puzzles: [{ kind, date, ipuz }] }
//   POST /api/daily/<kind>/<date>   opens a room for that day's crossword or acrostic -> { roomId, url }
//                          ?call=, as for /api/rooms
//   GET  /ws?room=&player=&name=&session=&clock=   WebSocket into a room
//   GET  /ws/test          a WebSocket that says so and closes, for a page to find out if it can have one (client/socket.mjs)
//   GET  /call?call=&player=&name=   WebSocket into a voice call, whose id a room gives
//   POST /api/log          body: { page, message, stack, source, kind, phase, size }, an error a page didn't catch
//                          (client/report.mjs) -> 204, written to the Workers logs
//   GET  /robots.txt, /sitemap.xml   for search engines: the home page, the archives by month, /about and each day's puzzles
//   GET  /favicon.ico, /apple-touch-icon.png   for clients that ask the root rather than read the page
//
// Search engines get the home page, the archives, /about and the daily puzzles'
// pages and pictures only: rooms, the API and client/'s pages as files are noindex (a room's link
// is what lets you in).

import { dayPath, isDate, KINDS, monthPath, monthsOf, newestFew, RECENT, today } from '../core/daily.mjs';
import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';
import { ipuzFilename, toIpuz } from '../core/ipuz.mjs';
import { readDaily } from '../core/read-daily.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { cleanName } from '../core/players.mjs';
import { CALL_RE, randomId } from '../core/room.mjs';
import { LIMITS, redact, SHOWING } from '../core/redact.mjs';
import { gridImage } from './grid-image.mjs';
import { limitKey } from './limit-key.mjs';
import { detail, longDate, monthName, NAMES, nearby, plainList, plainShelves } from './plain.mjs';
import { readPuzzle, warningsFor } from './read-puzzle.mjs';
import { readBytes, readText } from './read-text.mjs';
import hashes from './hashes.json' with { type: 'json' }; // made by hashes.mjs

/**
 * @import { DailyEntry, DailyKind } from '../core/daily.mjs'
 * @import { Puzzle, Word } from '../core/format.mjs'
 * @import { Listed } from './plain.mjs'
 */

export { RoomObject } from './room-object.mjs';
export { CallObject } from './call-object.mjs';
export { Quota } from './quota.mjs';
export { Daily } from './daily.mjs';

const ROOM_RE = /^[A-Za-z0-9_-]{22}$/;
const PLAYER_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_UPLOAD = 256 * 1024;
const MAX_GAME = 1024 * 1024; // a puzzle and all that was done to it
const MAX_REPORT = 4 * 1024;
const MAX_DAYS = 31; // puzzles in one answer: a month of a kind
const PAGES = ['game', 'home', 'crosswords', 'acrostics', 'mine', 'about'];
const DEFAULT_ROOMS_PER_DAY = 2000;
const DEFAULT_ROOMS_PER_ADDRESS_PER_DAY = 200;
const DEFAULT_ROOMS_PER_ADDRESS_ONCE_BUSY = 30;

// Each client file's hash, by its address.
/** @type {Record<string, string | undefined>} */
const HASHES = hashes.files;
const HASH_LENGTH = 13; // as in hashes.mjs
// And the modules each of the pages' scripts goes on to load.
/** @type {Record<string, string[] | undefined>} */
const PRELOADS = hashes.preloads;

const SECURITY_HEADERS = {
  // wasm-unsafe-eval lets voice chat's noise suppression compile its model;
  // it doesn't allow eval. The hash is the pages' import map, the one script
  // written in them. Cloudflare adds its Web Analytics script to the pages as
  // they go out; it reports to /cdn-cgi/rum here, so connect-src needn't name it.
  'Content-Security-Policy': `default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://static.cloudflareinsights.com ${hashes.csp}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  // Voice chat may use the microphone, only on this site; nothing else may.
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Strict-Transport-Security': 'max-age=31536000',
  'Cache-Control': 'no-store',
};
// Where the site is, for the links it gives search engines, link previews and AI agents;
// client/'s pages name it too.
const SITE = 'https://palavered.com';
// Where it was until December 2026. Its pages have moved, but the API and the
// sockets still answer there: pages opened before the move use them, and not
// everyone who has the old address follows a redirect.
const OLD_HOST = 'crossword.dfrancour.dev';
const MOVED = /^\/(?:(?:crossword|acrostic)s(?:\/\d{4}-\d{2}(?:-\d{2})?)?|my-puzzles|about|r\/[A-Za-z0-9_-]+)?$/;
const NOINDEX = { 'X-Robots-Tag': 'noindex' };
// Files asked for at the root by clients that don't read the page's links.
/** @type {Record<string, string>} */
const ROOT_FILES = {
  '/favicon.ico': '/client/favicon.ico',
  '/apple-touch-icon.png': '/client/apple-touch-icon.png',
  '/apple-touch-icon-precomposed.png': '/client/apple-touch-icon.png',
};

const room = (/** @type {Env} */ env, /** @type {string} */ roomId) => env.ROOMS.get(env.ROOMS.idFromName(roomId));
const daily = (/** @type {Env} */ env) => env.DAILY.get(env.DAILY.idFromName('daily'));

export default {
  /**
   * @param {Request} request
   * @param {Env} env
   */
  async fetch(request, env) {
    try {
      return await route(request, env);
    } catch (e) {
      console.error(e);
      return json(500, { error: 'Something went wrong.' });
    }
  },
};

/**
 * @param {Request} request
 * @param {Env} env
 */
async function route(request, env) {
  const url = new URL(request.url);
  const p = url.pathname;

  // A room's link is all it takes to get in, so it never goes in the clear.
  // Cloudflare says how the visitor came; wrangler dev, which is plain HTTP, doesn't.
  const old = url.hostname === OLD_HOST;
  if (request.headers.get('CF-Visitor')?.includes('"http"')) {
    return new Response(null, { status: 308, headers: { ...SECURITY_HEADERS, Location: `${old ? `https://${OLD_HOST}` : SITE}${p}${url.search}` } });
  }

  if (old && ['GET', 'HEAD'].includes(request.method)) {
    // #moved has the page there come back to /move for what the browser kept
    // here (client/moved.mjs).
    const to = p === '/sitemap.xml' ? p : MOVED.test(p) && !inPage(request) ? `${p}${url.search}#moved` : null;
    if (to) return new Response(null, { status: 308, headers: { ...SECURITY_HEADERS, Location: `${SITE}${to}` } });
    if (p === '/move') return page(request, await pageFile(request, env, '/client/move.html'));
  }

  if (p === '/api/rooms' && request.method === 'POST') return createRoom(request, env, callId(url.searchParams.get('call')));
  const brought = p.match(/^\/api\/rooms\/([^/]+)$/);
  if (brought && request.method === 'POST') return bringRoom(request, env, brought[1]);
  const day = p.match(/^\/api\/daily\/([a-z]+)\/(\d{4}-\d{2}-\d{2})$/);
  const kind = KINDS.find((k) => k === day?.[1]);
  if (day && kind && request.method === 'POST') return createDailyRoom(env, request, day[2], kind, callId(url.searchParams.get('call')));
  if (p === '/api/log' && request.method === 'POST') return clientError(request, env, url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'Method not allowed.' });

  // /static/ is client/ and /core/ is core/, side by side as in the
  // repository, so the same relative imports work in Node and the browser.
  if (/^\/(?:(?:crossword|acrostic)s(?:\/\d{4}-\d{2}(?:-\d{2})?)?|about)\/$/.test(p)) {
    return new Response(null, { status: 308, headers: { ...SECURITY_HEADERS, Location: `${p.slice(0, -1)}${url.search}` } });
  }
  if (p === '/') return prefersMarkdown(request) ? guide(request, env, 'text/markdown') : homePage(request, env);
  if (p === '/llms.txt') return guide(request, env, 'text/plain');
  const archive = p.match(/^\/(crossword|acrostic)s(?:\/(\d{4}-\d{2}))?$/);
  if (archive) return archivePage(request, env, /** @type {DailyKind} */ (archive[1]), archive[2]);
  const one = p.match(/^\/(crossword|acrostic)s\/(\d{4}-\d{2}-\d{2})(\/grid\.png)?$/);
  if (one) return (one[3] ? dayPicture : dayPage)(request, env, /** @type {DailyKind} */ (one[1]), one[2]);
  if (p === '/about') return page(request, await pageFile(request, env, '/client/about.html'));
  if (p === '/privacy') return new Response(null, { status: 308, headers: { ...SECURITY_HEADERS, Location: '/about' } });
  // Its list is the browser's own, so there's nothing in it for a search engine.
  if (p === '/my-puzzles') {
    const res = page(request, await pageFile(request, env, '/client/mine.html'));
    res.headers.set('X-Robots-Tag', 'noindex');
    return res;
  }
  if (/^\/r\/[A-Za-z0-9_-]+$/.test(p)) return roomPage(request, env, p.slice('/r/'.length));
  const preview = p.match(/^\/r\/([A-Za-z0-9_-]+)\/grid\.png$/);
  if (preview) return roomPicture(env, preview[1]);
  if (/^\/static\/(?:eggs\/)?[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(p)) {
    const res = await asset(request, env, `/client/${p.slice('/static/'.length)}`);
    if (p.endsWith('.html')) res.headers.set('X-Robots-Tag', 'noindex');
    return res;
  }
  if (p === '/sw.js') return serviceWorker(request, env);
  if (Object.hasOwn(ROOT_FILES, p)) return asset(request, env, ROOT_FILES[p]);
  if (p === '/robots.txt') return robots();
  if (p === '/sitemap.xml') return sitemap(env);
  if (/^\/core\/[A-Za-z0-9_-]+\.mjs$/.test(p)) return asset(request, env, p);
  if (p === '/healthz') return json(200, { ok: true });
  if (p === '/api/daily/puzzles') return dailyPuzzles(request, env, url);
  if (p === '/api/daily' || p === '/api/daily/all') return listDaily(env, p.endsWith('/all'));

  const m = p.match(/^\/api\/room\/([^/]+)(?:\/(summary|ipuz))?$/);
  if (m) {
    const stub = ROOM_RE.test(m[1]) ? room(env, m[1]) : null;
    const what = /** @type {'summary' | 'puzzle' | 'publicPuzzle'} */ ({ summary: 'summary', ipuz: 'puzzle' }[m[2]] ?? 'publicPuzzle');
    const body = stub && await stub[what]();
    if (!body) return json(404, { error: 'This room doesn’t exist or has expired.' });
    return m[2] === 'ipuz' ? download(ipuzFilename(body.title, body.daily), toIpuz(body)) : json(200, body);
  }

  if (p === '/ws') return socket(request, env, url);
  if (p === '/ws/test') return testSocket(request);
  if (p === '/call') return callSocket(request, env, url);

  if (p.startsWith('/api/')) return json(404, { error: 'Not found.' });
  return notFound(request, env);
}

// Whether a page of ours is fetching this for itself (client/visit.mjs, during a
// voice call), rather than the browser going there. Its policy wouldn't let it
// follow a redirect to another site, and the call would end.
/** @param {Request} request */
const inPage = (request) => request.headers.get('Sec-Fetch-Site') === 'same-origin' && request.headers.get('Sec-Fetch-Mode') !== 'navigate';

// What this address's rooms today are counted by, or a 429 if it's opening them
// too fast. CF-Connecting-IP is Cloudflare's own: a client can't choose it.
/**
 * @param {Request} request
 * @param {Env} env
 */
async function rateLimit(request, env) {
  const ip = request.headers.get('CF-Connecting-IP') ?? 'local';
  if (env.CREATE_LIMIT && !(await env.CREATE_LIMIT.limit({ key: limitKey(ip) })).success) {
    return { refused: json(429, { error: 'Too many new rooms. Try again in a minute.' }) };
  }
  return { key: limitKey(ip, 48) };
}

/**
 * @param {Request} request
 * @param {Env} env
 * @param {string | null} call
 */
async function createRoom(request, env, call) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  const body = await readBytes(request, MAX_UPLOAD);
  if (body === null) return json(413, { error: 'That puzzle is too large.' });
  let puzzle;
  try {
    puzzle = readPuzzle(body);
  } catch (/** @type {any} */ e) {
    // The readers and validatePuzzle throw plain Errors that say what's wrong
    // with the puzzle; any other is from tripping on it.
    return json(400, { error: e?.constructor === Error ? e.message : 'This puzzle is damaged.' });
  }
  return openRoom(env, key, puzzle, call);
}

// A room for a game that was on someone's device, under the id it had there.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} roomId
 */
async function bringRoom(request, env, roomId) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  const body = await readText(request, MAX_GAME);
  if (body === null) return json(413, { error: 'That puzzle is too large.' });
  const refusal = 'That puzzle can’t be shared.';
  let puzzle, story, by;
  try {
    const sent = JSON.parse(body), name = cleanName(sent.name);
    if (!ROOM_RE.test(roomId) || !PLAYER_RE.test(sent.player) || !name) throw new Error(refusal);
    puzzle = validatePuzzle(cleanPuzzle(sent.puzzle));
    if (isDate(sent.puzzle.daily)) puzzle.daily = sent.puzzle.daily;
    story = sent.story ?? {};
    by = { identity: `p:${sent.player}`, name };
  } catch (/** @type {any} */ e) {
    return json(400, { error: e?.constructor === Error ? e.message : 'This puzzle is damaged.' });
  }
  const over = await quotaLeft(env, key);
  if (over) return over;
  if (!await room(env, roomId).bring(puzzle, story, by)) return json(400, { error: refusal });
  return json(201, { roomId, url: `${SITE}/r/${roomId}` });
}

// A room for a daily puzzle. The Worker reads it, so the opener's browser
// never gets the answers, and stamps the room with its date.
/**
 * @param {Env} env
 * @param {Request} request
 * @param {string} date
 * @param {DailyKind} kind
 * @param {string | null} call
 */
async function createDailyRoom(env, request, date, kind, call) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  const got = await daily(env).puzzle(date, kind);
  if (got.missing) return json(404, { error: `There’s no ${kind} for that day.` });
  if (got.unavailable) return json(503, { error: 'That puzzle isn’t available right now. Try again in a minute.' });
  let puzzle;
  try {
    puzzle = readDaily(got.text, date, kind);
  } catch (/** @type {any} */ e) {
    console.error(`daily ${kind} ${date}: ${e.message}`);
    return json(503, { error: 'That puzzle can’t be opened right now.' });
  }
  return openRoom(env, key, puzzle, call);
}

// Puzzles for the installed app to have on the device (client/offline.mjs),
// answers and all: with no connection there's nobody else to check a letter. And
// for a game with no room where sockets are blocked (client/daily.mjs).
// They're public in their repository too. They go as the files they are, for the
// device to read, as that's too much to do here for many at once. One that can't
// be had is left out.
// Asked again, one that hasn't changed isn't sent again.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {URL} url
 */
async function dailyPuzzles(request, env, url) {
  const key = limitKey(request.headers.get('CF-Connecting-IP') ?? 'local');
  if (env.PUZZLES_LIMIT && !(await env.PUZZLES_LIMIT.limit({ key })).success) return json(429, { error: 'Too many puzzles. Try again in a minute.' });
  const asked = (url.searchParams.get('of') ?? '').split(',').map((s) => s.split('/'));
  /** @type {{ kind: DailyKind, date: string }[]} */
  const days = [];
  for (const [k, date] of asked) {
    const kind = KINDS.find((known) => known === k);
    if (!kind || !isDate(date)) return json(400, { error: 'Expected ?of=<kind>/<date>,…' });
    days.push({ kind, date });
  }
  if (days.length > MAX_DAYS) return json(400, { error: `At most ${MAX_DAYS} at a time.` });
  const texts = await daily(env).puzzles(days);
  const body = { puzzles: days.flatMap((day, i) => (texts[i] === null ? [] : [{ ...day, ipuz: texts[i] }])) };
  const res = json(200, body);
  const tag = `"${await hashOf(new TextEncoder().encode(JSON.stringify(body)).buffer)}"`;
  const headers = { ...Object.fromEntries(res.headers), ETag: tag, 'Cache-Control': 'no-cache' };
  return request.headers.get('If-None-Match')?.includes(tag) ? new Response(null, { status: 304, headers }) : new Response(res.body, { headers });
}

/** @param {unknown} id */
const callId = (id) => (typeof id === 'string' && CALL_RE.test(id) ? id : null);

// The newest puzzles for the home page, or all of them. No
// puzzles, or none to be had, is an empty list: the site works without them.
// Where their files are, answers and all, isn't something a page needs.
/**
 * @param {Env} env
 * @param {boolean} all
 */
async function dailyList(env, all) {
  /** @type {DailyEntry[]} */
  let puzzles = [];
  try {
    puzzles = await daily(env).list();
  } catch (e) {
    console.error('daily list:', e);
  }
  /** @type {{ today: string, puzzles: Omit<DailyEntry, 'path'>[], more?: Record<DailyKind, boolean> }} */
  const body = { today: today(), puzzles: (all ? puzzles : newestFew(puzzles)).map(({ path, ...entry }) => entry) };
  if (!all) {
    const more = (/** @type {DailyKind} */ kind) => puzzles.filter((p) => p.kind === kind).length > RECENT[kind];
    body.more = { crossword: more('crossword'), acrostic: more('acrostic') };
  }
  return body;
}

/** @type {(env: Env, all: boolean) => Promise<Response>} */
const listDaily = async (env, all) => json(200, await dailyList(env, all));

// The home page comes with the newest puzzles in it and an archive with its month's,
// so their scripts can draw them as soon as they run rather than fetch them first;
// and as plain HTML, for readers that don't run scripts (plain.mjs).
/**
 * @param {Request} request
 * @param {Env} env
 */
async function homePage(request, env) {
  const [file, list] = await Promise.all([pageFile(request, env, '/client/index.html'), dailyList(env, false)]);
  const res = page(request, file, withDaily(list)
    .on('#crossword-shelf', { element(e) { e.before(plainShelves(list.puzzles), { html: true }); } }));
  res.headers.set('Vary', 'Accept');
  return res;
}

// Sets an attribute of whatever a rewriter finds.
/** @param {string} attr @param {string} to */
const set = (attr, to) => ({ element(/** @type {Element} */ e) { e.setAttribute(attr, to); } });

// A month's puzzles of a kind, the newest month's if it isn't said which.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {DailyKind} kind
 * @param {string} [asked]  YYYY-MM
 */
async function archivePage(request, env, kind, asked) {
  const [file, { today, puzzles: all }] = await Promise.all([pageFile(request, env, '/client/archive.html'), dailyList(env, true)]);
  const its = all.filter((p) => p.kind === kind), months = monthsOf(its), month = asked ?? months[0], n = months.indexOf(month);
  if (asked && n < 0) return notFound(request, env);
  const puzzles = its.filter((p) => p.date.startsWith(month)), name = month && monthName(month);
  const at = `${SITE}${n > 0 ? monthPath(kind, month) : `/${kind}s`}`; // the newest month is at both
  const step = (/** @type {string | undefined} */ m) => ({ element(/** @type {Element} */ e) { if (m) e.setAttribute('href', monthPath(kind, m)); } });
  return page(request, file, withDaily({ today, puzzles, months })
    .on('title', { element(e) { e.setInnerContent(`${n > 0 ? `Daily ${kind}s, ${name}` : `Daily ${kind} archive`} · Palavered`); } })
    .on('meta[property="og:title"]', set('content', `Daily ${kind}s${n > 0 ? `, ${name}` : ''}`))
    .on('meta[name="description"], meta[property="og:description"]', set('content', n > 0 ? `Every daily ${kind} in ${name}.` : `Every daily ${kind}, by month.`))
    .on('link[rel="canonical"]', set('href', at))
    .on('meta[property="og:url"]', set('content', at))
    .on('h1', { element(e) { e.setInnerContent(`${NAMES[kind].one} archive`); } })
    .on('.archive', set('data-kind', kind)) // for its script
    .on('#month', { element(e) { e.setInnerContent(name ?? ''); } })
    .on('#older', step(months[n + 1]))
    .on('#newer', step(months[n - 1]))
    .on('#list', { element(e) { if (puzzles.length) e.before(plainList(puzzles), { html: true }); } }));
}

// One day's puzzle, to link to from anywhere: it isn't a room, and opens one
// only once Play is pressed.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {DailyKind} kind
 * @param {string} date
 */
async function dayPage(request, env, kind, date) {
  const [file, { today, puzzles }] = await Promise.all([pageFile(request, env, '/client/day.html'), dailyList(env, true)]);
  const its = puzzles.filter((e) => e.kind === kind), n = its.findIndex((e) => e.date === date), p = its[n];
  if (!p) return notFound(request, env);
  const { one } = NAMES[kind];
  const at = `${SITE}${dayPath(p)}`, day = `${one} · ${longDate(date)}`;
  return page(request, file, withDaily({ today, puzzles: [p] })
    .on('title', { element(e) { e.setInnerContent(`${p.title} · ${day}`); } })
    .on('meta[property="og:title"]', set('content', `${p.title} · ${one}`))
    .on('meta[name="description"], meta[property="og:description"]', set('content', `Daily ${kind} · ${detail(p)}`))
    .on('link[rel="canonical"]', set('href', at))
    .on('meta[property="og:url"]', set('content', at))
    .on('meta[property="og:image"]', set('content', p.blocks ? `${at}/grid.png` : `${SITE}/static/preview.png`))
    .on('meta[property="og:image:alt"]', set('content', p.blocks ? `${one} grid` : 'Palavered'))
    .on('#back', { element(e) { e.setAttribute('href', monthPath(kind, date.slice(0, 7))); e.setAttribute('aria-label', `${one} archive`); } })
    .on('h1', { element(e) { e.setInnerContent(p.title); } })
    .on('#when', { element(e) { e.setInnerContent(`<span class="plain">${one} · ${detail(p)}</span>`, { html: true }); } })
    .on('#near', { element(e) { if (its[1]) e.setInnerContent(nearby(its[n + 1], its[n - 1]), { html: true }); else e.remove(); } }));
}

// Its picture is a room's, from the grid's shape in the index.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {DailyKind} kind
 * @param {string} date
 */
async function dayPicture(request, env, kind, date) {
  const { puzzles } = await dailyList(env, true);
  const { width: w, height: h, blocks } = puzzles.find((e) => e.kind === kind && e.date === date) ?? {};
  if (!w || !h || !blocks) return json(404, { error: 'Not found.' });
  const rows = Array.from({ length: h }, (_, y) => blocks.slice(y * w, (y + 1) * w));
  // 1-Across: the first two open squares side by side, and on to a block.
  const y = kind === 'crossword' ? rows.findIndex((row) => row.includes('..')) : -1;
  const x = y < 0 ? 0 : rows[y].indexOf('..');
  const length = y < 0 ? 0 : (/^\.+/.exec(rows[y].slice(x))?.[0].length ?? 0);
  /** @type {Word[]} */
  const words = length ? [{ i: 0, dir: 'across', num: '1', clue: '', linked: [], cells: Array.from({ length }, (_, k) => [x + k, y]) }] : [];
  return picture({ w, h, blocks: rows.map((row) => [...row].map((c) => c === '#')), styles: {}, words });
}

// Puts the list in the page for its script. months: of an archive, every one there is.
/** @param {{ today: string, puzzles: Listed[], months?: string[] }} list */
function withDaily(list) {
  const data = JSON.stringify(list).replace(/</g, '\\u003c');
  return new HTMLRewriter().on('body', {
    element(e) { e.append(`<script type="application/json" id="daily-list">${data}</script>`, { html: true }); },
  });
}

// ---------- for AI agents ----------

// Whether whoever asks would sooner have Markdown than a page. Browsers never
// name it; some agents do.
/** @param {Request} request */
function prefersMarkdown(request) {
  /** @type {Record<string, number>} */
  const wants = {};
  for (const part of (request.headers.get('Accept') ?? '').toLowerCase().split(',')) {
    const [type, ...params] = part.split(';').map((s) => s.trim());
    const q = params.find((s) => s.startsWith('q='));
    wants[type] = q ? Number(q.slice(2)) || 0 : 1;
  }
  return (wants['text/markdown'] ?? 0) > 0 && wants['text/markdown'] >= (wants['text/html'] ?? 0);
}

// How to open puzzles and link to them without the site's pages.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} type
 */
async function guide(request, env, type) {
  const res = text(await (await pageFile(request, env, '/client/llms.txt')).text(), type);
  res.headers.set('Vary', 'Accept');
  return res;
}

// The player. A link to a room unfurls in a chat as the room's puzzle: its
// title, the date of a daily puzzle or the author of any other, and its grid.
// Only those: a chat isn't told who's in the room or how far they've got.
// A room that doesn't exist (or no longer does) gets the player all the same,
// which says so, but as a 404.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} roomId
 */
async function roomPage(request, env, roomId) {
  const [file, info] = await Promise.all([
    pageFile(request, env, '/client/game.html'),
    ROOM_RE.test(roomId) ? room(env, roomId).summary() : null,
  ]);
  const rewriter = new HTMLRewriter();
  if (info) {
    const kind = info.kind === 'acrostic' ? 'Acrostic' : 'Crossword';
    const title = info.title || kind;
    const day = info.daily && new Date(`${info.daily}T12:00:00Z`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' });
    const heading = title.toLowerCase().includes(kind.toLowerCase()) ? title : `${title} · ${kind}`;
    const description = ['Solve it together', day || info.author].filter(Boolean).join(' · ');
    rewriter
      .on('title', { element(e) { e.setInnerContent(title); } })
      .on('meta[property="og:title"]', { element(e) { e.setAttribute('content', heading); } })
      .on('meta[name="description"], meta[property="og:description"]', { element(e) { e.setAttribute('content', description); } })
      .on('meta[property="og:image"]', { element(e) { e.setAttribute('content', `${SITE}/r/${roomId}/grid.png`); } })
      .on('meta[property="og:image:alt"]', { element(e) { e.setAttribute('content', `${kind} grid`); } });
  }
  const res = page(request, file, rewriter, info ? 200 : 404);
  res.headers.set('X-Robots-Tag', 'noindex');
  return res;
}

// The picture in a room's link preview.
/**
 * @param {Env} env
 * @param {string} roomId
 */
async function roomPicture(env, roomId) {
  const puzzle = ROOM_RE.test(roomId) ? await room(env, roomId).publicPuzzle() : null;
  if (!puzzle) return json(404, { error: 'This room doesn’t exist or has expired.' });
  return picture(puzzle, NOINDEX);
}

/**
 * @param {Parameters<typeof gridImage>[0]} puzzle
 * @param {Record<string, string>} [headers]
 */
async function picture(puzzle, headers = {}) {
  return new Response(await gridImage(puzzle), {
    headers: { ...SECURITY_HEADERS, ...headers, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
  });
}

// What's at a path that isn't anything: a page with a way home, for people.
// The API's paths get JSON instead.
/**
 * @param {Request} request
 * @param {Env} env
 */
const notFound = async (request, env) => page(request, await pageFile(request, env, '/client/404.html'), new HTMLRewriter(), 404);

/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} path
 */
const pageFile = (request, env, path) => env.ASSETS.fetch(new Request(new URL(path, request.url)));

// One of client/'s pages, changed on the way out. What it says can change
// with more than the file, so it's sent whole each time rather than as a 304.
// Going from one page to another, a puzzle's picture grows into its board or
// back (client/trip.mjs), and for that the page has to hold off drawing until
// its script has run. The browser has the one before it up meanwhile. Anyone
// arriving from elsewhere has nothing to look at, so theirs doesn't wait.
/**
 * @param {Request} request
 * @param {Response} file
 */
function page(request, file, rewriter = new HTMLRewriter(), status = 200) {
  if (request.headers.get('Sec-Fetch-Site') === 'same-origin') {
    rewriter.on('script[data-trip]', { element(e) { e.setAttribute('blocking', 'render'); } });
  }
  // The files it asks for get their hashes, so the browser can keep them
  // (asset, below), and the import map does the same for what they import. The
  // map has to come before anything that loads a module.
  const hashed = (/** @type {string} */ attr) => ({
    element(/** @type {Element} */ e) {
      const at = e.getAttribute(attr) ?? '';
      if (HASHES[at]) e.setAttribute(attr, `${at}?v=${HASHES[at]}`);
    },
  });
  // What its scripts import is asked for along with them, by those same addresses.
  /** @type {Set<string>} */
  const scripts = new Set();
  const preload = (/** @type {EndTag} */ end) => {
    const more = new Set([...scripts].flatMap((at) => PRELOADS[at] ?? []));
    end.before([...more].filter((at) => !scripts.has(at)).map((at) => `<link rel="modulepreload" href="${at}?v=${HASHES[at]}">\n`).join(''), { html: true });
  };
  rewriter
    .on('head', { element(e) { e.onEndTag(preload); } })
    .on('script[type="module"]', { element(e) { scripts.add(e.getAttribute('src') ?? ''); } }) // before it's hashed
    .on('meta[charset]', { element(e) { e.after(`<script type="importmap">${hashes.importMap}</script>`, { html: true }); } })
    .on('link[rel="stylesheet"]', hashed('href'))
    .on('script[src], img[src]', hashed('src'));
  const done = rewriter.transform(file);
  const out = new Response(done.body, { status, headers: done.headers });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-cache');
  out.headers.set('X-Version', hashes.offline.version); // for client/sw.js
  out.headers.delete('ETag');
  return out;
}

// Anyone may read anything, the API too, as AI agents that heed this use it.
// What search engines shouldn't list says so itself (NOINDEX), and the pages
// worth listing are in the sitemap.
function robots() {
  return text(`User-agent: *\nDisallow:\n\nSitemap: ${SITE}/sitemap.xml\n`, 'text/plain');
}

// The home page, the archives' months, each changed last by the newest puzzle in
// it, About, and each day's puzzles.
/** @param {Env} env */
async function sitemap(env) {
  const { puzzles } = await dailyList(env, true);
  const entry = (/** @type {string} */ path, /** @type {string | undefined} */ newest = undefined) => `  <url><loc>${SITE}${path}</loc>${newest ? `<lastmod>${newest}</lastmod>` : ''}</url>\n`;
  // The crosswords' is there before there are any.
  const archives = KINDS.flatMap((kind) => {
    const its = puzzles.filter((p) => p.kind === kind), months = monthsOf(its);
    return its.length || kind === 'crossword' ? [entry(`/${kind}s`, its[0]?.date), ...months.slice(1).map((m) => entry(monthPath(kind, m), its.find((p) => p.date.startsWith(m))?.date))] : [];
  });
  return text(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entry('/', puzzles[0]?.date)}${archives.join('')}${entry('/about')}${puzzles.map((p) => entry(dayPath(p), p.date)).join('')}</urlset>\n`, 'application/xml');
}

/**
 * @param {string} body
 * @param {string} type
 */
function text(body, type) {
  return new Response(body, {
    headers: { ...SECURITY_HEADERS, 'Content-Type': `${type}; charset=utf-8`, 'Cache-Control': 'public, max-age=3600' },
  });
}

// Counts the room against the day's limits, then makes it.
/**
 * @param {Env} env
 * @param {string} key
 * @param {Puzzle} puzzle
 * @param {string | null} [call]  the voice call it carries on
 */
async function openRoom(env, key, puzzle, call) {
  const over = await quotaLeft(env, key);
  if (over) return over;
  const roomId = randomId(16);
  await room(env, roomId).create(puzzle, call);
  const warnings = warningsFor(puzzle);
  return json(201, { roomId, url: `${SITE}/r/${roomId}`, ...(warnings.length ? { warnings } : {}) });
}

// Counts a new room. Null if there can be one, or what to say.
/** @param {Env} env @param {string} key */
async function quotaLeft(env, key) {
  const quota = await env.QUOTA.get(env.QUOTA.idFromName('rooms')).take(key, {
    perDay: Number(env.ROOMS_PER_DAY) || DEFAULT_ROOMS_PER_DAY,
    perAddress: Number(env.ROOMS_PER_ADDRESS_PER_DAY) || DEFAULT_ROOMS_PER_ADDRESS_PER_DAY,
    onceBusy: Number(env.ROOMS_PER_ADDRESS_ONCE_BUSY) || DEFAULT_ROOMS_PER_ADDRESS_ONCE_BUSY,
  });
  if (quota === 'site') return json(429, { error: 'Too many new rooms today. Try again tomorrow.' });
  if (quota === 'address') return json(429, { error: 'You’ve opened a lot of puzzles today. Try again tomorrow.' });
  return null;
}

/**
 * @param {Request} request
 * @param {Env} env
 * @param {URL} url
 */
async function socket(request, env, url) {
  const roomId = url.searchParams.get('room') ?? '';
  const headers = socketHeaders(request, url);
  if (headers instanceof Response) return headers;
  if (!ROOM_RE.test(roomId)) return json(404, { error: 'No such room.' });
  // The page load the socket is from, which tells an edit sent again after a
  // reconnect from a new one (Room.resent). Pages from before it send none.
  const session = url.searchParams.get('session') ?? '';
  if (PLAYER_RE.test(session)) headers.set('X-Session', session);
  else headers.delete('X-Session');
  headers.set('X-Clock', String(Number(url.searchParams.get('clock')))); // Room.caughtUp
  return room(env, roomId).fetch(new Request(request, { headers }));
}

// Says something, as something on the way can open a socket by itself.
/** @param {Request} request */
function testSocket(request) {
  if (request.headers.get('Upgrade') !== 'websocket') return json(426, { error: 'Expected a WebSocket.' });
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.send('it works');
  server.close();
  return new Response(null, { status: 101, webSocket: client });
}

// A page that's joining a voice call, or in it.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {URL} url
 */
async function callSocket(request, env, url) {
  const id = url.searchParams.get('call') ?? '';
  const headers = socketHeaders(request, url);
  if (headers instanceof Response) return headers;
  if (!CALL_RE.test(id)) return json(404, { error: 'No such call.' });
  headers.set('X-Call', id);
  // Any id is a call, and a call hands out relay credentials.
  const key = limitKey(request.headers.get('CF-Connecting-IP') ?? 'local');
  if (env.CALL_LIMIT && !(await env.CALL_LIMIT.limit({ key })).success) return json(429, { error: 'Too many connections.' });
  return env.CALLS.get(env.CALLS.idFromName(id)).fetch(new Request(request, { headers }));
}

// What a Durable Object is told of who a socket is for, or why it can't open.
/**
 * @param {Request} request
 * @param {URL} url
 */
function socketHeaders(request, url) {
  if (request.headers.get('Upgrade') !== 'websocket') return json(426, { error: 'Expected a WebSocket.' });
  // Block cross-site WebSocket hijacking: the page must come from this host.
  if (originHost(request.headers.get('Origin')) !== url.host) return json(403, { error: 'Forbidden.' });
  const player = url.searchParams.get('player') ?? '';
  const name = cleanName(url.searchParams.get('name'));
  if (!PLAYER_RE.test(player) || !name) return json(400, { error: 'Missing player or name.' });
  const headers = new Headers(request.headers);
  // Names can be any letters; header values can't, so encode.
  headers.set('X-Player', player);
  headers.set('X-Name', encodeURIComponent(name));
  return headers;
}

// An error a page didn't catch, from client/report.mjs, written to the
// Workers logs. Anyone can send anything here, so it's checked and redacted
// again, and the log says nothing of who sent it: not their address, and not
// the request's URL.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {URL} url
 */
async function clientError(request, env, url) {
  try {
    if (originHost(request.headers.get('Origin')) !== url.host) return json(403, { error: 'Forbidden.' });
    // JSON only: a page on another site can't send that without asking first.
    const type = (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase();
    if (type !== 'application/json') return json(415, { error: 'Expected JSON.' });
    const key = limitKey(request.headers.get('CF-Connecting-IP') ?? 'local');
    if (env.LOG_LIMIT && !(await env.LOG_LIMIT.limit({ key })).success) return json(429, { error: 'Too many reports.' });
    const body = await readText(request, MAX_REPORT);
    if (body === null) return json(413, { error: 'Too large.' });
    const r = JSON.parse(body);
    const fields = ['message', 'stack', 'source'];
    if (!PAGES.includes(r?.page) || fields.some((k) => r[k] != null && typeof r[k] !== 'string')) {
      return json(400, { error: 'Expected an error report.' });
    }
    console.error('client error', {
      page: r.page,
      message: redact(r.message, LIMITS.message),
      source: redact(r.source, LIMITS.source),
      stack: redact(r.stack, LIMITS.stack),
      ...Object.fromEntries(Object.entries(SHOWING).flatMap(([k, is]) => (typeof r[k] === 'string' && is.test(r[k]) ? [[k, r[k]]] : []))),
      ua: (request.headers.get('User-Agent') ?? '').slice(0, 200),
    });
    return new Response(null, { status: 204, headers: SECURITY_HEADERS });
  } catch {
    // A body that isn't JSON, or one that never arrived.
    return json(400, { error: 'Expected an error report.' });
  }
}

// The host an Origin header names, or null for none or one that isn't a URL
// (a sandboxed page sends "null").
/** @param {string | null} origin */
function originHost(origin) {
  try {
    return origin ? new URL(origin).host : null;
  } catch {
    return null;
  }
}

// A client file asked for by the hash it has now is the browser's to keep: if
// it changes, the pages ask for another address. So is a font, by its name
// (test/hashes.test.mjs). Any other the browser checks with us before each use
// (304 when unchanged), so a deploy shows up straight away. That includes one
// with a hash it doesn't have, from a page of the deploy before or after this one.
// For a while after a deploy, Cloudflare can still give this Worker the file of
// the one before. Kept by the new hash, that would be the browser's for a year,
// so the file itself has to have the hash.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} path
 */
async function asset(request, env, path) {
  const headers = new Headers();
  const url = new URL(request.url), font = path.endsWith('.woff2');
  const hash = font ? undefined : HASHES[url.pathname];
  const hashed = !!hash && url.searchParams.get('v') === hash;
  // One asked for by its hash is always sent whole, so there's a file to look at.
  const tag = request.headers.get('If-None-Match');
  if (tag && !hashed) headers.set('If-None-Match', tag);
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url), { headers }));
  const body = hashed && res.ok ? await res.arrayBuffer() : res.body;
  const out = new Response(body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  const keep = font ? res.ok || res.status === 304 : body instanceof ArrayBuffer && (await hashOf(body)) === hash;
  out.headers.set('Cache-Control', keep ? 'public, max-age=31536000, immutable' : 'no-cache');
  return out;
}

// The pages the installed app keeps, and where each is asked for.
const OFFLINE_PAGES = { '/': '/', '/crosswords': '/crosswords', '/acrostics': '/acrostics', '/my-puzzles': '/my-puzzles', '/about': '/about', '/r/': '/r/offline' };

// client/sw.js with this version's lists in front, so that it's another file,
// for browsers to take up, whenever any of them is.
/** @param {Request} request @param {Env} env */
async function serviceWorker(request, env) {
  const { version, files } = hashes.offline;
  const code = `const SET = ${JSON.stringify(version)}, PAGES = ${JSON.stringify(OFFLINE_PAGES)}, FILES = ${JSON.stringify(files)};\n${await (await pageFile(request, env, '/client/sw.js')).text()}`;
  return new Response(code, { headers: { ...SECURITY_HEADERS, 'Content-Type': 'text/javascript; charset=utf-8', 'Cache-Control': 'no-cache' } });
}

// As hashes.mjs has it.
/** @param {ArrayBuffer} data */
async function hashOf(data) {
  const all = new Uint8Array(await crypto.subtle.digest('SHA-256', data));
  return Array.from(all, (b) => b.toString(16).padStart(2, '0')).join('').slice(0, HASH_LENGTH);
}

// A JSON file the browser saves rather than shows. The name goes in both
// forms: plain ASCII for old browsers, and UTF-8 for the rest.
/**
 * @param {string} filename
 * @param {unknown} body
 */
function download(filename, body) {
  const ascii = filename.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  return new Response(JSON.stringify(body, null, 2), {
    headers: {
      ...SECURITY_HEADERS,
      ...NOINDEX,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeRfc5987(filename)}`,
    },
  });
}

/** @param {string} s */
function encodeRfc5987(s) {
  return encodeURIComponent(s).replace(/['()]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
}

/**
 * @param {number} status
 * @param {unknown} body
 */
function json(status, body) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...SECURITY_HEADERS, ...NOINDEX, 'Content-Type': 'application/json; charset=utf-8' },
  });
}
