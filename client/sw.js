// Opens the site with no connection, in the installed app: a service worker
// that keeps one whole version of its pages and files (docs/offline.md). Only
// offline.mjs registers it. The Worker serves it at /sw.js, with its lists in
// front (worker/index.mjs):
//   SET    this version's name
//   PAGES  { address: the one it's asked for by }
//   FILES  { address: hash }, every file a page may ask for
//
// With a connection, everything is as it would be without this: pages come
// from the network, and so do files of another version than the one kept.

const WAIT_MS = 3000; // how long the network gets before what's here does
/* global SET, PAGES, FILES */

const hashOf = async (data) => Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', data)), (b) => b.toString(16).padStart(2, '0')).join('');

// Each file has to be the one meant: for a few minutes after a deploy an old
// one can come from a new address (docs/versioned-files.md). One that isn't, or
// doesn't come, and this version isn't kept at all: the last one stays, and the
// browser tries again at a later visit.
addEventListener('install', (e) => e.waitUntil((async () => {
  await caches.delete(SET);
  const set = await caches.open(SET);
  try {
    const files = Object.entries(FILES);
    const next = async () => {
      for (let file; (file = files.pop());) {
        const [at, hash] = file;
        const res = await fetch(`${at}?v=${hash}`), data = await res.arrayBuffer();
        if (!res.ok || !(await hashOf(data)).startsWith(hash)) throw new Error(`${at} is another version's`);
        await set.put(at, new Response(data, { headers: res.headers }));
      }
    };
    await Promise.all(Array.from({ length: 8 }, next));
    for (const [at, from] of Object.entries(PAGES)) {
      const res = await fetch(from, { cache: 'no-store' }), text = await res.text();
      if (res.headers.get('X-Version') !== SET) throw new Error(`${at} is another version's`);
      // So that it knows, if it's what opens (common.mjs, cutOff).
      await set.put(at, new Response(text.replace('<html', '<html data-kept'), { headers: res.headers }));
    }
  } catch (err) {
    await caches.delete(SET);
    throw err;
  }
})()));

// The pages of the version before have all been closed.
addEventListener('activate', (e) => e.waitUntil((async () => {
  for (const name of await caches.keys()) if (name !== SET) await caches.delete(name);
  await clients.claim();
})()));

const kept = async (at) => (await caches.open(SET)).match(at);

// The network's answer, if it begins within WAIT_MS.
async function soon(request, init) {
  const late = new AbortController(), timer = setTimeout(() => late.abort(), WAIT_MS);
  try {
    return await fetch(request, { ...init, signal: late.signal });
  } finally {
    clearTimeout(timer);
  }
}

// Whatever the site says, unless it's in trouble: a version of it from before
// there was this, too, or the app would be stuck on the one that's here. A Wi-Fi
// network's sign-in page can't come in its place over HTTPS. A redirect is for
// the browser to follow.
async function page(url, at) {
  const here = () => kept(at);
  try {
    const res = await soon(url, { redirect: 'manual', headers: { Accept: 'text/html' } });
    if (res.status < 500 && res.status !== 429) return res;
  } catch { /* what's here, then */ }
  return (await here()) ?? Response.error();
}

// By its hash it's the one here or another version's. Asked for by name alone
// it's the network's if there's one, as its page may be from there.
async function file(request, url) {
  const v = url.searchParams.get('v');
  if (v && v === FILES[url.pathname]) return (await kept(url.pathname)) ?? fetch(request);
  if (v) return fetch(request);
  try {
    const res = await soon(request);
    if (res.ok) return res;
  } catch { /* what's here, then */ }
  return (await kept(url.pathname)) ?? Response.error();
}

addEventListener('fetch', (e) => {
  const { request } = e, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== location.origin) return;
  if (request.mode === 'navigate') {
    // Any room has the one page, and any of an archive's months the archive's.
    const at = url.pathname.replace(/^\/r\/[\w-]+$/, '/r/').replace(/^(\/(?:crossword|acrostic)s)\/\d{4}-\d\d$/, '$1');
    if (at in PAGES) e.respondWith(page(url.href, at));
  } else if (url.pathname in FILES) e.respondWith(file(request, url));
});
