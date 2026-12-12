// Cloudflare Worker: serves the player, creates rooms from uploaded puzzles,
// and hands each room's WebSockets to that room's Durable Object.
//
// There are no accounts. A room's link is the only way into it, so room ids
// are 128-bit random values.
//
// Routes:
//   GET  /                 home page: the daily puzzle, open a file, return to your rooms
//   GET  /puzzles          every daily puzzle
//   GET  /r/<room>         the player
//   GET  /static/<file>    client files (client/)
//   GET  /core/<file>.mjs  the rules and format the browser shares with the server (core/)
//   POST /api/rooms        body: a puzzle (core/format.mjs) -> { roomId }
//   GET  /api/room/<room>  the room's puzzle without answers
//   GET  /api/room/<room>/summary   progress and who's there, for the home page
//   GET  /api/room/<room>/ipuz      the puzzle, answers included, as an .ipuz download
//   GET  /api/daily        { today, puzzles: the newest RECENT, more } (core/daily.mjs)
//   GET  /api/daily/all    { today, puzzles: every one }
//   POST /api/daily/<date> opens a room for that day's puzzle -> { roomId }
//   GET  /ws?room=&player=&name=&session=   WebSocket into a room
//   POST /api/log          body: { page, message, stack, source }, an error a page didn't catch
//                          (client/report.mjs) -> 204, written to the Workers logs

import { parseIpuz } from '../client/ipuz.mjs';
import { RECENT, today } from '../core/daily.mjs';
import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';
import { ipuzFilename, toIpuz } from '../core/ipuz.mjs';
import { cleanName } from '../core/room.mjs';
import { LIMITS, redact } from '../client/report.mjs';
import { limitKey } from './limit-key.mjs';

/**
 * @import { DailyEntry } from '../core/daily.mjs'
 * @import { Puzzle } from '../core/format.mjs'
 */

export { RoomObject } from './room-object.mjs';
export { Quota } from './quota.mjs';
export { Daily } from './daily.mjs';

const ROOM_RE = /^[A-Za-z0-9_-]{22}$/;
const PLAYER_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_UPLOAD = 256 * 1024;
const MAX_REPORT = 4 * 1024;
const PAGES = ['game', 'home', 'puzzles'];
const DEFAULT_ROOMS_PER_DAY = 1000;
const DEFAULT_ROOMS_PER_ADDRESS_PER_DAY = 30;

const SECURITY_HEADERS = {
  // wasm-unsafe-eval lets voice chat's noise suppression compile its model;
  // it doesn't allow eval.
  'Content-Security-Policy': "default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self' 'wasm-unsafe-eval'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  // Voice chat may use the microphone, only on this site; nothing else may.
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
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

  if (p === '/api/rooms' && request.method === 'POST') return createRoom(request, env);
  const day = p.match(/^\/api\/daily\/(\d{4}-\d{2}-\d{2})$/);
  if (day && request.method === 'POST') return createDailyRoom(env, request, day[1]);
  if (p === '/api/log' && request.method === 'POST') return clientError(request, env, url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'Method not allowed.' });

  // /static/ is client/ and /core/ is core/, side by side as in the
  // repository, so the same relative imports work in Node and the browser.
  if (p === '/') return home(request, env);
  if (p === '/puzzles') return asset(request, env, '/client/puzzles.html');
  if (/^\/r\/[A-Za-z0-9_-]+$/.test(p)) return asset(request, env, '/client/game.html');
  if (/^\/static\/[A-Za-z0-9_-]+\.[a-z]+$/.test(p)) return asset(request, env, `/client/${p.slice('/static/'.length)}`);
  if (/^\/core\/[A-Za-z0-9_-]+\.mjs$/.test(p)) return asset(request, env, p);
  if (p === '/healthz') return json(200, { ok: true });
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

  return json(404, { error: 'Not found.' });
}

// The per-address key for room limits, or a 429 if this address is opening
// rooms too fast.
/**
 * @param {Request} request
 * @param {Env} env
 */
async function rateLimit(request, env) {
  const key = limitKey(request.headers.get('CF-Connecting-IP') ?? 'local');
  if (env.CREATE_LIMIT && !(await env.CREATE_LIMIT.limit({ key })).success) {
    return { refused: json(429, { error: 'Too many new rooms. Try again in a minute.' }) };
  }
  return { key };
}

/**
 * @param {Request} request
 * @param {Env} env
 */
async function createRoom(request, env) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  if (Number(request.headers.get('Content-Length')) > MAX_UPLOAD) return json(413, { error: 'That puzzle is too large.' });
  const body = await request.text();
  if (body.length > MAX_UPLOAD) return json(413, { error: 'That puzzle is too large.' });
  let puzzle;
  try {
    puzzle = validatePuzzle(cleanPuzzle(JSON.parse(body)));
  } catch (/** @type {any} */ e) {
    // validatePuzzle's message says what's wrong with the puzzle; anything
    // else, such as JSON that doesn't parse, isn't for the player to read.
    return json(400, { error: e instanceof Error && e.message.startsWith('invalid puzzle: ') ? e.message : 'Expected a puzzle.' });
  }
  return openRoom(env, key, puzzle);
}

// A room for a daily puzzle. The Worker reads it, so the opener's browser
// never gets the answers, and stamps the room with its date.
/**
 * @param {Env} env
 * @param {Request} request
 * @param {string} date
 */
async function createDailyRoom(env, request, date) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  const got = await daily(env).puzzle(date);
  if (got.missing) return json(404, { error: 'There’s no puzzle for that day.' });
  if (got.unavailable) return json(503, { error: 'That puzzle isn’t available right now. Try again in a minute.' });
  let puzzle;
  try {
    puzzle = validatePuzzle(cleanPuzzle(parseIpuz(got.text)));
  } catch (/** @type {any} */ e) {
    console.error(`daily ${date}: ${e.message}`);
    return json(503, { error: 'That puzzle can’t be opened right now.' });
  }
  return openRoom(env, key, { ...puzzle, daily: date });
}

// The newest puzzles for the home page, or all of them for the archive. No
// puzzles, or none to be had, is an empty list: the site works without them.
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
  /** @type {{ today: string, puzzles: DailyEntry[], more?: boolean }} */
  const body = { today: today(), puzzles: all ? puzzles : puzzles.slice(0, RECENT) };
  if (!all) body.more = puzzles.length > RECENT;
  return body;
}

/** @type {(env: Env, all: boolean) => Promise<Response>} */
const listDaily = async (env, all) => json(200, await dailyList(env, all));

// The home page comes with the newest puzzles in it, so client/home.js can
// draw them as soon as it runs rather than fetch them first. It changes with
// the list, so it's sent whole each time rather than as a 304.
/**
 * @param {Request} request
 * @param {Env} env
 */
async function home(request, env) {
  const [res, list] = await Promise.all([
    env.ASSETS.fetch(new Request(new URL('/client/index.html', request.url))),
    dailyList(env, false),
  ]);
  const data = JSON.stringify(list).replace(/</g, '\\u003c');
  const done = new HTMLRewriter().on('body', {
    element(e) { e.append(`<script type="application/json" id="daily-list">${data}</script>`, { html: true }); },
  }).transform(res);
  const out = new Response(done.body, done);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-cache');
  out.headers.delete('ETag');
  return out;
}

// Counts the room against the day's limits, then makes it.
/**
 * @param {Env} env
 * @param {string} key
 * @param {Puzzle} puzzle
 */
async function openRoom(env, key, puzzle) {
  const quota = await env.QUOTA.get(env.QUOTA.idFromName('rooms')).take(key, {
    perDay: Number(env.ROOMS_PER_DAY) || DEFAULT_ROOMS_PER_DAY,
    perAddress: Number(env.ROOMS_PER_ADDRESS_PER_DAY) || DEFAULT_ROOMS_PER_ADDRESS_PER_DAY,
  });
  if (quota === 'site') return json(429, { error: 'Too many new rooms today. Try again tomorrow.' });
  if (quota === 'address') return json(429, { error: 'You’ve opened a lot of puzzles today. Try again tomorrow.' });
  const roomId = randomId();
  await room(env, roomId).create(puzzle);
  return json(201, { roomId });
}

/**
 * @param {Request} request
 * @param {Env} env
 * @param {URL} url
 */
async function socket(request, env, url) {
  if (request.headers.get('Upgrade') !== 'websocket') return json(426, { error: 'Expected a WebSocket.' });
  // Block cross-site WebSocket hijacking: the page must come from this host.
  if (originHost(request.headers.get('Origin')) !== url.host) return json(403, { error: 'Forbidden.' });
  const roomId = url.searchParams.get('room') ?? '';
  const player = url.searchParams.get('player') ?? '';
  const name = cleanName(url.searchParams.get('name'));
  if (!ROOM_RE.test(roomId)) return json(404, { error: 'No such room.' });
  if (!PLAYER_RE.test(player) || !name) return json(400, { error: 'Missing player or name.' });
  const headers = new Headers(request.headers);
  // Names can be any letters; header values can't, so encode.
  headers.set('X-Player', player);
  headers.set('X-Name', encodeURIComponent(name));
  // The page load the socket is from, which tells an edit sent again after a
  // reconnect from a new one (Room.resent). Pages from before it send none.
  const session = url.searchParams.get('session') ?? '';
  if (PLAYER_RE.test(session)) headers.set('X-Session', session);
  else headers.delete('X-Session');
  return room(env, roomId).fetch(new Request(request, { headers }));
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
    if (Number(request.headers.get('Content-Length')) > MAX_REPORT) return json(413, { error: 'Too large.' });
    const body = await request.text();
    if (body.length > MAX_REPORT) return json(413, { error: 'Too large.' });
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

// 128 random bits as 22 base64url characters.
function randomId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

// Pages and client files may be kept by the browser, which checks with us
// before each use (304 when unchanged), so a deploy shows up straight away.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} path
 */
async function asset(request, env, path) {
  const headers = new Headers();
  const tag = request.headers.get('If-None-Match');
  if (tag) headers.set('If-None-Match', tag);
  const res = await env.ASSETS.fetch(new Request(new URL(path, request.url), { headers }));
  const out = new Response(res.body, res);
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-cache');
  return out;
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
    headers: { ...SECURITY_HEADERS, 'Content-Type': 'application/json; charset=utf-8' },
  });
}
