// Going from page to page. The browser does that by itself, a new document
// each time, but a voice call lives in the document it was joined in and would
// end with it. So while there's a call on (call.mjs), and only then, the next
// page is put up in this one: its body takes the place of the last, and its
// script's show() starts it, as it does when the page is loaded.
//
// Each page's script exports show(signal) and ends with begin(show). signal
// aborts as the page is left, for whatever of it isn't in its body: listeners
// on the window or the document, timers, sockets.

import { moving } from './moved.mjs';

const calm = matchMedia('(prefers-reduced-motion: reduce)');
const ROOM = '/r/'; // any room
const FRESH_MS = 1000; // how long going to a page waits for it as it is now, before the kept one will do
/** @type {Record<string, string>} */
const SCRIPTS = { '/': 'home.js', '/crosswords': 'archive.js', '/acrostics': 'archive.js', '/my-puzzles': 'mine.js', '/about': 'about.js', [ROOM]: 'game.js' };
// An archive's months are all the one page.
/** @param {string} path */
const kindOf = (path) => (/^\/r\/[\w-]+$/.test(path) ? ROOM : path in SCRIPTS ? path : /^(\/(?:crossword|acrostic)s)\/\d{4}-\d\d$/.exec(path)?.[1] ?? null);

/** @type {AbortController | null} */
let up = null; // the page that's up
/** @param {(signal: AbortSignal) => void} show */
function start(show) {
  up = new AbortController();
  show(up.signal);
}

// For a page's script: starts it, unless it was only loaded to be ready, or the
// browser is off to the old address first, for what it kept there. Either way
// it has loaded (report.mjs).
/** @param {(signal: AbortSignal) => void} show */
export function begin(show) {
  document.documentElement.dataset.loaded = '';
  if (!up && !moving()) start(show);
}

// Finds a page's elements by id. Once the page has been left it finds them
// where they are, out of the document, so what it was still doing goes on out
// of sight rather than on the page that took its place.
/** @param {AbortSignal} signal @returns {(id: string) => HTMLElement}  one that's in the page's HTML, so it's there */
export function finder(signal) {
  const { body } = document;
  return (id) => /** @type {HTMLElement} */ (signal.aborted ? body.querySelector(`#${id}`) : document.getElementById(id));
}

// ---------- while there's a call ----------

/** @type {() => string | null} */
let onCall = () => null;
/** @param {() => string | null} is  the call's id, while there's one */
export const staysFor = (is) => { onCall = is; };
// For opening a room, which carries on the call its opener is in.
export const callOn = () => onCall();

/** @typedef {{ doc: Document, show: (signal: AbortSignal) => void }} Page */
/** @type {Map<string, Promise<Page>>} */
const kept = new Map(); // by kind

// Joining a call: loads the site's other pages, all of them now, so that the
// ones shown during it are of the same version as this one even if a new one is
// deployed meanwhile. And the page before this one in the tab's history, which
// Back would load, is made the home page, shown in this document like the rest.
let behind = false;
export function hold() {
  if (!behind) {
    behind = true;
    const here = location.href;
    history.replaceState(null, '', '/');
    history.pushState(null, '', here);
  }
  for (const kind of Object.keys(SCRIPTS)) page(kind, kind === ROOM ? location.pathname : kind).catch(() => {});
}

// path: one of that kind, to load it from.
/** @param {string} kind @param {string} path */
function page(kind, path) {
  let got = kept.get(kind);
  if (!got) {
    got = Promise.all([load(path), import(`/static/${SCRIPTS[kind]}`)])
      .then(([doc, { show }]) => ({ doc, show }));
    got.catch(() => kept.delete(kind)); // asked for again when it's wanted
    kept.set(kind, got);
  }
  return got;
}

/** @param {string | URL} url */
async function load(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
  if (!res.ok) throw new Error(`${res.status} for a page`);
  return new DOMParser().parseFromString(await res.text(), 'text/html');
}

// To another of the site's pages.
/** @param {string} url */
export function go(url) {
  if (onCall()) visit(new URL(url, location.href));
  else location.href = url;
}

let visits = 0;
/** @param {URL} to */
async function visit(to, back = false) {
  const n = ++visits, kind = kindOf(to.pathname);
  // Where Back should find it.
  if (!back) history.replaceState({ y: scrollY }, '');
  // As it is now, for the day's puzzles; without it, as it was. A room asks the
  // server for what it shows, so there's nothing to wait for.
  const fresh = kind === ROOM ? null : Promise.race([load(to).catch(() => null), new Promise((r) => { setTimeout(r, FRESH_MS, null); })]);
  const [next, now] = await Promise.all([kind && page(kind, to.pathname).catch(() => null), fresh]);
  if (n !== visits) return; // they've gone somewhere else since
  if (!next) return back ? location.reload() : location.assign(to);

  /** @type {ViewTransition | null} */
  let transition = null;
  const change = () => {
    if (n !== visits) return; // Back, just now
    put(next, now, to, back);
    fire('pagereveal', { viewTransition: transition });
  };
  // The same as between documents (base.css, trip.mjs).
  if (document.startViewTransition && !calm.matches) transition = document.startViewTransition(change);
  fire('pageswap', { viewTransition: transition, activation: { entry: { url: to.href } } });
  if (!transition) change();
}

// What the browser tells a document it's leaving or coming to.
/** @param {string} type @param {object} more */
const fire = (type, more) => dispatchEvent(Object.assign(new Event(type), more));

// Every page has one.
/** @param {Document} doc */
const viewport = (doc) => /** @type {HTMLMetaElement} */ (doc.querySelector('meta[name="viewport"]'));

/** @param {Page} page @param {Document | null} now @param {URL} to @param {boolean} back */
function put({ doc, show }, now, to, back) {
  const held = document.activeElement;
  const focused = held instanceof HTMLElement && held.closest('[data-stay]') ? held : null;
  const body = document.importNode(doc.body, true);
  const list = now?.getElementById('daily-list');
  if (list) body.querySelector('#daily-list')?.replaceWith(document.importNode(list, true));
  if (!back) history.pushState(null, '', to);
  up?.abort();
  // The kept room page has the title of the room it was loaded from; a room
  // sets its own once it knows it (game.js).
  document.title = kindOf(to.pathname) === ROOM ? 'Palavered' : (now ?? doc).title;
  document.documentElement.className = doc.documentElement.className;
  viewport(document).content = viewport(doc).content;
  body.append(...document.querySelectorAll('body > [data-stay]')); // the call's bar
  document.body = body;
  start(show);
  // Moving the bar took the focus from it.
  if (focused && focused.getClientRects().length) focused.focus({ preventScroll: true });
  const at = !back && to.hash && document.getElementById(to.hash.slice(1));
  if (at) at.scrollIntoView();
  else scrollTo(0, back ? history.state?.y ?? 0 : 0);
}

addEventListener('click', (e) => {
  const a = /** @type {HTMLAnchorElement | null | undefined} */ (/** @type {Element} */ (e.target).closest?.('a[href]'));
  if (!a || !onCall() || e.defaultPrevented || e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  if (a.target || a.origin !== location.origin || !kindOf(a.pathname)) return;
  e.preventDefault();
  visit(new URL(a.href));
});

// Back or Forward, to a page this document has shown. Without a call it might as
// well be loaded.
addEventListener('popstate', () => {
  if (onCall()) visit(new URL(location.href), true);
  else location.reload();
});
