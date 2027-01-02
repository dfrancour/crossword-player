// What the pages need to know of a room's rules too: its players' colors and
// names, and its limits. Apart from the room itself (room.mjs), so that a page
// that only shows a player's color doesn't load all the rules of a solve.

// Who has played in a room, not who's in it now, so each keeps a color of
// their own for as long as the room lives.
export const MAX_PLAYERS = 8;
// The players' ids, on the wire and in saved rooms, so they stay as they are.
// They aren't the colors drawn: those are in client/base.css (--p0…--p7), and
// docs/player-colors.md says what they are and why in this order.
export const COLORS = ['#0267c7', '#d05500', '#00713e', '#b72164', '#007f8a', '#713f11', '#769400', '#1d377b'];
export const NAME_MAX = 24; // characters
// Pings: a few at once, HERE HERE HERE, and then one a second till they've built
// up again. The page counts them as the room does, so that a player only sees
// what the others do. The room lets one through a little early (slack, of a ping),
// as they don't all take as long to get there.
const PINGS = 6, PING_MS = 1000;
/** @typedef {{ left: number, at: number }} Pings */
/** @returns {Pings} */
export const fullPings = () => ({ left: PINGS, at: -Infinity });
/** @param {Pings} pings @param {number} now @param {number} [slack]  whether there's one, which is then gone */
export function takePing(pings, now, slack = 0) {
  pings.left = Math.min(PINGS, pings.left + (now - pings.at) / PING_MS);
  pings.at = now;
  if (pings.left < 1 - slack) return false;
  pings.left--;
  return true;
}
// How many edits one message can send again (resend in protocol.mjs).
export const RESEND_MOST = 100;

// A chat message as the room takes it.
export const CHAT_MAX = 500; // characters
/** @param {string} s */
export const cleanChat = (s) => s.replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, CHAT_MAX);

// Display names: letters, digits, spaces and a little punctuation.
/** @param {unknown} s */
export function cleanName(s) {
  return String(s ?? '').replace(/[^\p{L}\p{N} ._'-]/gu, '').trim().slice(0, NAME_MAX);
}
