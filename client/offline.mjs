// The installed app, made ready for when there's no connection: its pages and
// files (sw.js), the newest puzzles, and the months its player has asked for
// (docs/offline.md). In a browser tab none of this happens, unless the app's in
// the same browser and has done it already, but for sending in what was finished
// there.

import { LOAD_MS, ask, cutOff, inTrouble, reached, rooms, store, whereIs } from './common.mjs';
import { allSeen, dropPuzzles, giveRoom, keepList, keepPuzzles, listHere, markSent, pagesHere, puzzlesHere, tidy, unsentSolves } from './device.mjs';
import { setOff } from './page.mjs';
import { fetchDaily, roomHref, stateFor } from './daily.mjs';
import { icon } from './rows.mjs';
import { KINDS, today } from '../core/daily.mjs';

/**
 * @import { DailyKind } from '../core/daily.mjs'
 * @import { RoomRecord } from './common.mjs'
 * @import { DailyList, Listed } from './daily.mjs'
 */

/** @type {{ standalone?: boolean }} */
const { standalone } = /** @type {any} */ (navigator); // an iPhone's
export const installed = () => standalone === true || matchMedia('(display-mode: standalone)').matches;

const AT_ONCE = 16; // puzzles in a request
const keyOf = (/** @type {Pick<Listed, 'kind' | 'date'>} */ p) => `${p.kind}/${p.date}`;
// Of those on the device, the ones that are there by themselves: the newest of
// each kind that's still listed, as one can be withdrawn, or else the newest.
/** @param {Set<string>} here @param {DailyList} list */
function newestHere(here, list) {
  const listed = new Set(list.puzzles.map(keyOf));
  return KINDS.flatMap((kind) => {
    const its = [...here].filter((key) => key.startsWith(`${kind}/`)).sort();
    return its.findLast((key) => listed.has(key)) ?? its.at(-1) ?? [];
  });
}

// The list of puzzles to draw with no connection: the last there was. The page's
// own came with it from the device, from whenever this version of it was kept.
/** @param {'daily' | 'all'} which @param {DailyList | null} inPage @returns {Promise<DailyList | null>} */
export async function latest(which, inPage) {
  const here = pagesHere() ? await listHere(which).catch(() => null) : null;
  const list = here ?? inPage;
  const now = today();
  return list && list.today < now ? { ...list, today: now } : list;
}

// Once a page is up, and out of its way. list: the page's. The list of them all
// is kept too, for the archives to open from, whose own has only a month of them.
/** @param {'daily' | 'all'} which @param {DailyList | null} list */
export async function makeReady(which, list) {
  const app = (installed() || pagesHere()) && 'serviceWorker' in navigator;
  try {
    if (!app) return rooms().some((r) => whereIs(r) === 'device') ? await sendSolved() : undefined;
    await navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' });
    await navigator.storage?.persist?.();
    await sendSolved();
    await tidy();
    if (!list?.puzzles.length) return; // none to be had just now: what's here stays
    if (list.months) list = await everyPuzzle(list);
    await keepList(which, list);
    await stock(list);
    await stockMonths(which === 'all' ? list : await everyPuzzle(list));
  } catch { /* no connection, or no space: what's here stays */ }
}

// A daily puzzle finished here gets a room too, so that how it was solved is
// known as any other's is (docs/daily-puzzles.md). The game stays here, and the
// room goes in a few days, as any does. Once each, whatever the site says of it.
async function sendSolved() {
  for (const game of await unsentSolves()) {
    const { storyOf } = await import('./solo.mjs');
    const { status } = await giveRoom(game.id, game.puzzle, storyOf(game));
    if (inTrouble(status)) return;
    await markSent(game);
  }
}

// The newest of each kind, and no others but the months asked for. They're
// fetched again each time, as one can be corrected, which costs little when
// they're the same. The last one goes only once there's a newer.
/** @param {DailyList} list */
async function stock(list) {
  await fetchPuzzles(KINDS.flatMap((kind) => list.puzzles.find((p) => p.kind === kind) ?? []).map(keyOf));
  const here = await puzzlesHere(), stays = newestHere(here, list), months = monthsKept();
  await dropPuzzles([...here].filter((key) => !stays.includes(key) && !months.includes(monthOf(key))));
}

// The list of them all: the one that's here, unless it lacks one of these, or
// these are a month's and it's from another day, as the newest may not be in them.
/** @param {DailyList} list @returns {Promise<DailyList>} */
async function everyPuzzle(list) {
  const here = await listHere('all');
  const titles = new Map(here?.puzzles.map((p) => [keyOf(p), p.title]));
  if (here && (!list.months || here.today === list.today) && list.puzzles.every((p) => titles.get(keyOf(p)) === p.title)) return here;
  const all = await fetchDaily(true);
  if (!all.puzzles.length) throw new Error('none');
  await keepList('all', all);
  return all;
}

// Fetches these to the device. A few at a time: what has come is kept if the rest
// doesn't. One whose file can't be read is noted, as it's nothing a month should
// wait for. Returns whether any other is missing: the server couldn't get it just now.
/** @param {string[]} keys */
async function fetchPuzzles(keys) {
  const { readDaily } = await import('../core/read-daily.mjs');
  let missing = false;
  for (let i = 0; i < keys.length; i += AT_ONCE) {
    const some = keys.slice(i, i + AT_ONCE);
    const { ok, body } = await ask(`/api/daily/puzzles?of=${some.join(',')}`, LOAD_MS);
    if (!ok) throw new Error('Couldn’t load the puzzles.');
    const read = [], not = [];
    for (const { kind, date, ipuz } of body.puzzles) {
      try { read.push({ kind, date, puzzle: readDaily(ipuz, date, kind) }); } catch { not.push(keyOf({ kind, date })); }
    }
    await keepPuzzles(read);
    store.set('unreadable', [...unreadable().filter((key) => !some.includes(key)), ...not]);
    if (body.puzzles.length < some.length) missing = true;
  }
  return missing;
}
/** @returns {string[]} */
const unreadable = () => store.get('unreadable', []);

// ---------- what can be opened ----------

// With no connection a page of puzzles says so along its bottom, and whatever
// isn't on the device is dimmed. In a browser that hasn't the app that's only said.
const AGAIN_MS = 15_000; // between looks for the site, when the browser knows of nothing wrong
/** @param {AbortSignal} signal @param {() => void} onChange @param {() => void} onBack  there's a connection again, and news with it */
export function createReach(signal, onChange, onBack) {
  /** @type {Set<string>} */
  let puzzles = new Set();
  /** @type {Set<string>} */
  let seen = new Set();
  const banner = Object.assign(document.createElement('p'), { className: 'offline' });
  banner.setAttribute('role', 'status');
  document.body.append(banner);
  const off = () => pagesHere() && cutOff();
  let was = cutOff();
  async function look() {
    const back = was && !cutOff();
    was = cutOff();
    const text = cutOff() ? 'Offline' : '';
    if (banner.textContent !== text) banner.textContent = text;
    if (pagesHere()) {
      try { [puzzles, seen] = await Promise.all([puzzlesHere(), allSeen()]); } catch { /* as they were */ }
    }
    if (signal.aborted) return;
    onChange();
    if (back) onBack();
  }
  // The browser knows of nothing wrong, but the page came from the device.
  const tryAgain = () => { if (cutOff() && navigator.onLine) fetch('/healthz', { cache: 'no-store', signal: AbortSignal.timeout(LOAD_MS) }).then(reached, () => {}); };
  /** @param {string} id @param {RoomRecord[]} mine */
  const opens = (id, mine) => seen.has(id) || mine.some((r) => r.id === id && whereIs(r) === 'device');
  addEventListener('online', () => { look(); tryAgain(); }, { signal });
  addEventListener('offline', look, { signal });
  navigator.serviceWorker?.addEventListener('controllerchange', look, { signal }); // on the app's first page, once the site is here
  const again = setInterval(tryAgain, AGAIN_MS);
  signal.addEventListener('abort', () => clearInterval(again));
  look();
  return {
    look,
    get off() { return off(); },
    puzzles: () => puzzles,
    // The first of these there's a way to open now.
    /** @param {Listed[]} list  newest first */
    first(list) {
      if (!off()) return list[0];
      const mine = rooms();
      return list.find((p) => {
        const href = roomHref(stateFor(p, mine));
        return href ? opens(href.slice(3), mine) : puzzles.has(keyOf(p));
      }) ?? list[0];
    },
    /** @param {HTMLElement} root  of rows (rows.mjs), by where they go */
    dim(root) {
      const mine = off() ? rooms() : [];
      for (const a of /** @type {NodeListOf<HTMLAnchorElement>} */ (root.querySelectorAll('a.row-link'))) {
        const [, what, id] = a.pathname.split('/');
        setOff(a, off() && !(what === 'r' ? opens(id, mine) : puzzles.has(`${what.slice(0, -1)}/${id}`)));
      }
    },
  };
}

// ---------- months ----------

const monthOf = (/** @type {string} */ key) => key.slice(0, -3);
/** @returns {string[]}  each "<kind>/<YYYY-MM>" */
const monthsKept = () => store.get('months', []);

// What has come out since in the months asked for, or has gone from the device.
// Returns whether any is missing still.
/** @param {DailyList} all */
async function stockMonths(all) {
  const months = monthsKept(), here = await puzzlesHere();
  return fetchPuzzles(all.puzzles.map(keyOf).filter((key) => months.includes(monthOf(key)) && !here.has(key)));
}

// The button beside a month in an archive, which puts the month on the device or
// takes it off: an arrow down to a line, and a check on it once it's there. It
// says what's there, whatever was asked for, as a browser can drop it, and is
// only in words if that fails.
/** @param {() => void} onChange */
export function createMonths(onChange) {
  /** @type {Set<string>} */
  const coming = new Set();
  /** @type {Set<string>} */
  const failed = new Set();

  /** @param {string} month @param {DailyList} all @param {boolean} on */
  async function change(month, all, on) {
    if (coming.has(month)) return;
    coming.add(month);
    failed.delete(month);
    onChange();
    try {
      store.set('months', [...monthsKept().filter((m) => m !== month), ...(on ? [month] : [])]);
      if (on) {
        if (await stockMonths(all)) failed.add(month);
      } else {
        const here = await puzzlesHere(), stays = newestHere(here, await everyPuzzle(all).catch(() => all));
        await dropPuzzles([...here].filter((key) => monthOf(key) === month && !stays.includes(key)));
      }
    } catch {
      failed.add(month);
    }
    coming.delete(month);
  }

  return {
    /**
     * @param {string} month  "<kind>/<YYYY-MM>"
     * @param {string} name  as people say it
     * @param {DailyList} all
     * @param {Set<string>} here  the puzzles on the device
     * @param {() => void} after  once it has changed
     * @returns {HTMLButtonElement | null}
     */
    button(month, name, all, here, after) {
      if (!installed() || !pagesHere()) return null;
      const its = all.puzzles.map(keyOf).filter((key) => monthOf(key) === month), not = unreadable();
      const on = monthsKept().includes(month) && its.some((key) => here.has(key)) && its.every((key) => here.has(key) || not.includes(key));
      // With no connection none can be fetched, nor one that's taken off got back.
      if (!on && cutOff()) return null;
      const b = document.createElement('button');
      b.type = 'button';
      const state = coming.has(month) ? 'coming' : failed.has(month) ? 'failed' : on ? 'on' : 'off';
      const says = { coming: 'Loading…', failed: 'Couldn’t load. Try again', on: 'Available offline', off: 'Make available offline' }[state];
      b.className = `keep ${state}`;
      b.append(...(state === 'failed' ? ['Couldn’t load'] : []), icon(state === 'on' ? 'm6 10 4.5 4.5L18 6M5 20h14' : 'M12 4v11M7 10l5 5 5-5M5 20h14'));
      b.setAttribute('aria-label', `${says}: ${name}`);
      b.title = on ? 'Remove from this device' : says;
      setOff(b, coming.has(month) || cutOff());
      b.addEventListener('click', () => { if (!b.hasAttribute('aria-disabled')) change(month, all, !on).then(after); });
      return b;
    },
  };
}
