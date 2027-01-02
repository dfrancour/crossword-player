// What an error report may say (client/report.mjs sends them, POST /api/log
// takes them): each field cut to a length, and nothing that could lead to a
// room. The page redacts what it sends and the Worker again what it gets,
// since anyone can send anything.

export const LIMITS = { message: 300, stack: 2000, source: 200 };

// And what the page was showing, since some errors don't say where they're from:
// a room's kind of puzzle and its phase (game.js), and the window's size. Each is
// one of a few words or two numbers, and anything else is left out.
/** @type {Record<string, RegExp>} */
export const SHOWING = {
  kind: /^(?:crossword|acrostic)$/,
  phase: /^(?:connecting|lobby|playing|paused|error)$/,
  size: /^\d{1,5}x\d{1,5}$/,
};

// Text with what could lead to a room taken out, cut to max characters: the
// site's address, room links, and query strings and fragments (the socket's
// query carries the room, the player's id and their name). Line and column
// numbers after a script's address stay.
/**
 * @param {unknown} text
 * @param {number} max
 */
export function redact(text, max) {
  return String(text ?? '')
    .replace(/\b(?:https?|wss?):\/\/[^/\s()'"]*/gi, '')
    .replace(/\/r\/[^\s()'"/?#:]+/g, '/r/_')
    .replace(/(\/[^\s()'"?#]*)[?#][^\s()'"]*?(?=:\d+(?::\d+)?(?=[\s()'"]|$)|[\s()'"]|$)/g, '$1')
    .slice(0, max);
}
