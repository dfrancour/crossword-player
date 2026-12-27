// The page at the old address that hands over what this browser kept there:
// see moved.mjs. It only ever sends it to the site.

const SITE = 'https://palavered.com';
const MAX = 900_000; // characters: Firefox takes an address of up to a million

/** @param {string} k */
const read = (k) => { try { return JSON.parse(localStorage.getItem(`xw.${k}`) ?? 'null'); } catch { return null; } };

let to = new URL(SITE), number = null, since = 0;
try {
  const asked = JSON.parse(decodeURIComponent(location.hash.slice(1)));
  ({ number, since } = asked);
  const at = new URL(asked.to, SITE);
  if (at.origin === SITE) to = at;
} catch { /* not from there: to the home page */ }

const kept = read('rooms');
// Latest first, as they're kept, so it's the oldest that don't fit.
const rooms = Array.isArray(kept) ? kept.filter((r) => r?.seenAt > since) : [];
const all = { number, at: Date.now(), player: read('player'), name: read('name'), theme: read('theme'), callAt: read('callAt'), records: read('records'), rooms };
let sent = encodeURIComponent(JSON.stringify(all));
while (sent.length > MAX && rooms.length) {
  rooms.length = Math.floor(rooms.length * 0.9);
  sent = encodeURIComponent(JSON.stringify(all));
}
to.hash = `moved=${sent}`;
location.replace(to);
