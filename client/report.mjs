// @ts-nocheck: the Worker imports redact and LIMITS from here, so npm run
// check reads this file against the Workers runtime's types, where the
// browser half below can't pass. Moving those two to core/ would let this be
// checked as the browser's.

// Sends errors the page doesn't catch to the Worker (POST /api/log), which
// writes them to the Workers logs, so a page that breaks in someone's browser
// doesn't break unseen.
//
// Every page loads this in its own script tag, before the page's script
// rather than imported by it: a module runs only once everything it imports
// has loaded, so an import would miss a page that fails to load or parse.
//
// A report says which page, the error's message, stack and where it was
// thrown, and nothing about whose room it was: no room id, player id, name
// or page address. The Worker runs the same redact on what it gets.

export const LIMITS = { message: 300, stack: 2000, source: 200 };
const MAX_REPORTS = 5;

// Text with what could lead to a room taken out, cut to max characters: the
// site's address, room links, and query strings and fragments (the socket's
// query carries the room, the player's id and their name). Line and column
// numbers after a script's address stay.
export function redact(text, max) {
  return String(text ?? '')
    .replace(/\b(?:https?|wss?):\/\/[^/\s()'"]*/gi, '')
    .replace(/\/r\/[^\s()'"/?#:]+/g, '/r/_')
    .replace(/(\/[^\s()'"?#]*)[?#][^\s()'"]*?(?=:\d+(?::\d+)?(?=[\s()'"]|$)|[\s()'"]|$)/g, '$1')
    .slice(0, max);
}

if (typeof window !== 'undefined') {
  const path = location.pathname;
  const page = path.startsWith('/r/') ? 'game' : path === '/puzzles' ? 'puzzles' : 'home';
  const seen = new Set();

  // Reporting must never throw, and a report that fails isn't reported:
  // fetch's rejection is caught here, so it isn't an unhandled one.
  const report = (read) => {
    try {
      if (seen.size >= MAX_REPORTS) return;
      const { message, stack, source } = read();
      const body = {
        page,
        message: redact(message, LIMITS.message),
        stack: redact(stack, LIMITS.stack),
        source: redact(source, LIMITS.source),
      };
      if (seen.has(body.message)) return;
      seen.add(body.message);
      // Not sendBeacon: under this site's no-referrer policy Firefox sends a
      // beacon with Origin "null", which the Worker refuses. A fetch keeps its
      // Origin, and keepalive lets it finish if the page is closing.
      fetch('/api/log', {
        method: 'POST',
        keepalive: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }).catch(() => {});
    } catch { /* nothing to do */ }
  };

  addEventListener('error', (e) => report(() => ({
    message: e.message,
    stack: e.error?.stack,
    source: e.filename && `${e.filename}:${e.lineno}:${e.colno}`,
  })));
  addEventListener('unhandledrejection', (e) => report(() => ({
    message: e.reason?.message ?? String(e.reason),
    stack: e.reason?.stack,
  })));
}
