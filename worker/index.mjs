// Cloudflare Worker: serves the player, creates rooms from uploaded puzzles,
// and hands each room's and voice call's WebSockets to its Durable Object.
//
// There are no accounts. A room's link is the only way into it, so room ids
// are 128-bit random values.
//
// Routes:
//   GET  /                 home page: the daily puzzle, open a file, return to your rooms
//   GET  /crosswords       every daily crossword
//   GET  /acrostics        every daily acrostic
//   GET  /my-puzzles       every room this browser has played
//   GET  /r/<room>         the player, its link preview naming the room's puzzle
//   GET  /r/<room>/grid.png   the picture in that preview: the puzzle's empty grid
//   GET  /static/<file>    client files (client/)
//   GET  /core/<file>.mjs  the rules and format the browser shares with the server (core/)
//   POST /api/rooms        body: a puzzle (core/format.mjs) -> { roomId }
//                          ?call=, the voice call whoever opens it is in
//   GET  /api/room/<room>  the room's puzzle without answers
//   GET  /api/room/<room>/summary   progress and who's there, for the home page
//   GET  /api/room/<room>/ipuz      the puzzle, answers included, as an .ipuz download
//   GET  /api/daily        { today, puzzles: the newest few of each kind, more } (core/daily.mjs)
//   GET  /api/daily/all    { today, puzzles: every one }
//   POST /api/daily/<kind>/<date>   opens a room for that day's crossword or acrostic -> { roomId }
//                          ?call=, as for /api/rooms
//   GET  /ws?room=&player=&name=&session=   WebSocket into a room
//   GET  /call?call=&player=&name=   WebSocket into a voice call, whose id a room gives
//   POST /api/log          body: { page, message, stack, source }, an error a page didn't catch
//                          (client/report.mjs) -> 204, written to the Workers logs
//   GET  /robots.txt, /sitemap.xml   for search engines: the home page and the archives
//   GET  /favicon.ico, /apple-touch-icon.png   for clients that ask the root rather than read the page
//
// Search engines get the home page and the archives only: rooms, the API and
// client/'s pages as files are noindex (a room's link is what lets you in).

import { KINDS, newestFew, RECENT, today } from '../core/daily.mjs';
import { cleanPuzzle, validatePuzzle } from '../core/format.mjs';
import { ipuzFilename, toIpuz } from '../core/ipuz.mjs';
import { parseIpuz } from '../core/read-ipuz.mjs';
import { CALL_RE, cleanName, randomId } from '../core/room.mjs';
import { LIMITS, redact } from '../core/redact.mjs';
import { gridImage } from './grid-image.mjs';
import { limitKey } from './limit-key.mjs';
import { readText } from './read-text.mjs';
import hashes from './hashes.json' with { type: 'json' }; // made by hashes.mjs

/**
 * @import { DailyEntry, DailyKind } from '../core/daily.mjs'
 * @import { Puzzle } from '../core/format.mjs'
 */

export { RoomObject } from './room-object.mjs';
export { CallObject } from './call-object.mjs';
export { Quota } from './quota.mjs';
export { Daily } from './daily.mjs';

const ROOM_RE = /^[A-Za-z0-9_-]{22}$/;
const PLAYER_RE = /^[A-Za-z0-9_-]{8,64}$/;
const MAX_UPLOAD = 256 * 1024;
const MAX_REPORT = 4 * 1024;
const PAGES = ['game', 'home', 'crosswords', 'acrostics', 'mine'];
const DEFAULT_ROOMS_PER_DAY = 1000;
const DEFAULT_ROOMS_PER_ADDRESS_PER_DAY = 30;

// Each client file's hash, by its address.
/** @type {Record<string, string | undefined>} */
const HASHES = hashes.files;

const SECURITY_HEADERS = {
  // wasm-unsafe-eval lets voice chat's noise suppression compile its model;
  // it doesn't allow eval. The hash is the pages' import map, the one script
  // written in them.
  'Content-Security-Policy': `default-src 'self'; connect-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self' 'wasm-unsafe-eval' ${hashes.csp}; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
  // Voice chat may use the microphone, only on this site; nothing else may.
  'Permissions-Policy': 'microphone=(self), camera=(), geolocation=()',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};
// Where the site is, for the links it gives search engines and link previews;
// client/'s pages name it too.
const SITE = 'https://crossword.dfrancour.dev';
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

  if (p === '/api/rooms' && request.method === 'POST') return createRoom(request, env, callId(url.searchParams.get('call')));
  const day = p.match(/^\/api\/daily\/([a-z]+)\/(\d{4}-\d{2}-\d{2})$/);
  const kind = KINDS.find((k) => k === day?.[1]);
  if (day && kind && request.method === 'POST') return createDailyRoom(env, request, day[2], kind, callId(url.searchParams.get('call')));
  if (p === '/api/log' && request.method === 'POST') return clientError(request, env, url);
  if (request.method !== 'GET' && request.method !== 'HEAD') return json(405, { error: 'Method not allowed.' });

  // /static/ is client/ and /core/ is core/, side by side as in the
  // repository, so the same relative imports work in Node and the browser.
  if (p === '/') return dailyPage(request, env, '/client/index.html', false);
  if (p === '/crosswords') return dailyPage(request, env, '/client/crosswords.html', true);
  if (p === '/acrostics') return dailyPage(request, env, '/client/acrostics.html', true);
  // Its list is the browser's own, so there's nothing in it for a search engine.
  if (p === '/my-puzzles') {
    const res = page(request, await pageFile(request, env, '/client/mine.html'));
    res.headers.set('X-Robots-Tag', 'noindex');
    return res;
  }
  if (/^\/r\/[A-Za-z0-9_-]+$/.test(p)) return roomPage(request, env, p.slice('/r/'.length));
  const picture = p.match(/^\/r\/([A-Za-z0-9_-]+)\/grid\.png$/);
  if (picture) return roomPicture(env, picture[1]);
  if (/^\/static\/[A-Za-z0-9_-]+\.[a-z0-9]+$/.test(p)) {
    const res = await asset(request, env, `/client/${p.slice('/static/'.length)}`);
    if (p.endsWith('.html')) res.headers.set('X-Robots-Tag', 'noindex');
    return res;
  }
  if (Object.hasOwn(ROOT_FILES, p)) return asset(request, env, ROOT_FILES[p]);
  if (p === '/robots.txt') return robots();
  if (p === '/sitemap.xml') return sitemap(env);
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
  if (p === '/call') return callSocket(request, env, url);

  if (p.startsWith('/api/')) return json(404, { error: 'Not found.' });
  return notFound(request, env);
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
 * @param {string | null} call
 */
async function createRoom(request, env, call) {
  const { key, refused } = await rateLimit(request, env);
  if (refused) return refused;
  const body = await readText(request, MAX_UPLOAD);
  if (body === null) return json(413, { error: 'That puzzle is too large.' });
  let puzzle;
  try {
    puzzle = validatePuzzle(cleanPuzzle(JSON.parse(body)));
  } catch (/** @type {any} */ e) {
    // validatePuzzle's message says what's wrong with the puzzle; anything
    // else, such as JSON that doesn't parse, isn't for the player to read.
    return json(400, { error: e instanceof Error && e.message.startsWith('invalid puzzle: ') ? e.message : 'Expected a puzzle.' });
  }
  return openRoom(env, key, puzzle, call);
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
    puzzle = validatePuzzle(cleanPuzzle(parseIpuz(got.text)));
    if ((puzzle.kind ?? 'crossword') !== kind) throw new Error(`not ${kind === 'acrostic' ? 'an acrostic' : 'a crossword'}`);
  } catch (/** @type {any} */ e) {
    console.error(`daily ${kind} ${date}: ${e.message}`);
    return json(503, { error: 'That puzzle can’t be opened right now.' });
  }
  return openRoom(env, key, { ...puzzle, daily: date }, call);
}

/** @param {unknown} id */
const callId = (id) => (typeof id === 'string' && CALL_RE.test(id) ? id : null);

// The newest puzzles for the home page, or all of them for the archive. No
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

// The home page comes with the newest puzzles in it and the archives with them all,
// so their scripts can draw them as soon as they run rather than fetch them first.
/**
 * @param {Request} request
 * @param {Env} env
 * @param {string} path
 * @param {boolean} all
 */
async function dailyPage(request, env, path, all) {
  const [file, list] = await Promise.all([pageFile(request, env, path), dailyList(env, all)]);
  const data = JSON.stringify(list).replace(/</g, '\\u003c');
  return page(request, file, new HTMLRewriter().on('body', {
    element(e) { e.append(`<script type="application/json" id="daily-list">${data}</script>`, { html: true }); },
  }));
}

// The player. A link to a room unfurls in a chat as the room's puzzle: its
// title, the date of a daily puzzle or the author of any other, and its grid.
// Only those: who's in the room and how far they've got stay in the room.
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

// The picture in a room's link preview. Not under /api/, which robots.txt
// keeps crawlers out of: the ones that fetch previews may heed it.
/**
 * @param {Env} env
 * @param {string} roomId
 */
async function roomPicture(env, roomId) {
  const puzzle = ROOM_RE.test(roomId) ? await room(env, roomId).publicPuzzle() : null;
  if (!puzzle) return json(404, { error: 'This room doesn’t exist or has expired.' });
  return new Response(await gridImage(puzzle), {
    headers: { ...SECURITY_HEADERS, ...NOINDEX, 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' },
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
  rewriter
    .on('meta[charset]', { element(e) { e.after(`<script type="importmap">${hashes.importMap}</script>`, { html: true }); } })
    .on('link[rel="stylesheet"], link[rel="modulepreload"]', hashed('href'))
    .on('script[src], img[src]', hashed('src'));
  const done = rewriter.transform(file);
  const out = new Response(done.body, { status, headers: done.headers });
  for (const [k, v] of Object.entries(SECURITY_HEADERS)) out.headers.set(k, v);
  out.headers.set('Cache-Control', 'no-cache');
  out.headers.delete('ETag');
  return out;
}

// Search engines may read everything but the API, and find the pages worth
// listing in the sitemap.
function robots() {
  return text(`User-agent: *\nDisallow: /api/\n\nSitemap: ${SITE}/sitemap.xml\n`, 'text/plain');
}

// The home page and the archives, each changed last by the newest puzzle in it.
/** @param {Env} env */
async function sitemap(env) {
  const { puzzles } = await dailyList(env, false);
  const last = (/** @type {DailyKind} */ kind) => puzzles.find((p) => p.kind === kind)?.date;
  const entry = (/** @type {string} */ path, /** @type {string | undefined} */ newest) => `  <url><loc>${SITE}${path}</loc>${newest ? `<lastmod>${newest}</lastmod>` : ''}</url>\n`;
  return text(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${entry('/', puzzles[0]?.date)}${entry('/crosswords', last('crossword'))}${last('acrostic') ? entry('/acrostics', last('acrostic')) : ''}</urlset>\n`, 'application/xml');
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
  const quota = await env.QUOTA.get(env.QUOTA.idFromName('rooms')).take(key, {
    perDay: Number(env.ROOMS_PER_DAY) || DEFAULT_ROOMS_PER_DAY,
    perAddress: Number(env.ROOMS_PER_ADDRESS_PER_DAY) || DEFAULT_ROOMS_PER_ADDRESS_PER_DAY,
  });
  if (quota === 'site') return json(429, { error: 'Too many new rooms today. Try again tomorrow.' });
  if (quota === 'address') return json(429, { error: 'You’ve opened a lot of puzzles today. Try again tomorrow.' });
  const roomId = randomId(16);
  await room(env, roomId).create(puzzle, call);
  return json(201, { roomId });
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
  return room(env, roomId).fetch(new Request(request, { headers }));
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
  const url = new URL(request.url);
  const current = path.endsWith('.woff2') || url.searchParams.get('v') === HASHES[url.pathname];
  const keep = current && (res.ok || res.status === 304);
  out.headers.set('Cache-Control', keep ? 'public, max-age=31536000, immutable' : 'no-cache');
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
