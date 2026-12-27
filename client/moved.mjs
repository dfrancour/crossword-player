// What this browser kept at the site's old address (worker/index.mjs,
// OLD_HOST), brought to this one. Browsers keep each address's apart, so it
// can only come by way of a page there:
//
//   the old address    sends a link to one of its pages here, with #moved on it
//   begin(), below     goes back there, to /move, with a number made up for it
//   move.mjs           comes back with what's kept there, and the number
//   begin(), again     takes it in, and the page starts
//
// It's all after the #, which browsers don't send to a server. A player's id
// is as good as a password, and someone else's could be put in a link, so
// nothing is taken without the number this tab has just made up.
//
// It goes round at every such link, but only for what's new there since the
// last time: a room forgotten here isn't brought back.

import { store, takeIn } from './common.mjs';

const FROM = 'https://crossword.dfrancour.dev/move';
const NUMBER = 'xw.moving'; // in this tab only

// Whether the page is on its way there, and so shouldn't start.
export function moving() {
  const { hash } = location;
  if (hash !== '#moved' && !hash.startsWith('#moved=')) return false;
  const here = location.pathname + location.search;
  try {
    const number = sessionStorage.getItem(NUMBER);
    sessionStorage.removeItem(NUMBER);
    if (hash === '#moved') {
      const made = crypto.randomUUID();
      sessionStorage.setItem(NUMBER, made);
      const since = store.get('moved', 0);
      location.replace(`${FROM}#${encodeURIComponent(JSON.stringify({ number: made, since, to: here }))}`);
      return true;
    }
    const sent = JSON.parse(decodeURIComponent(hash.slice('#moved='.length)));
    if (number && sent.number === number) takeIn(sent);
  } catch { /* nothing can be kept here, or it isn't from there: start as anyone new would */ }
  history.replaceState(history.state, '', here);
  return false;
}
