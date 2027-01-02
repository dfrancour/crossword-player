// Sends errors the page doesn't catch to the Worker (POST /api/log), which
// writes them to the Workers logs, so a page that breaks in someone's browser
// doesn't break unseen. So does a room that can't be joined (trouble.mjs), and a
// page whose script doesn't load, which in a room this says to the player too.
//
// Every page loads this in its own script tag, before the page's script
// rather than imported by it: a module runs only once everything it imports
// has loaded, so an import would miss a page that fails to load or parse.
// This one imports only core/redact.mjs, which the Worker uses too.
//
// A report says which page, the error's message, stack and where it was
// thrown, and what the page was showing (SHOWING): the kind of puzzle, the
// phase and the window's size. Nothing about whose room it was: no room id,
// player id, name or page address. The Worker runs the same redact on what it gets.

import { LIMITS, redact } from '../core/redact.mjs';

const MAX_REPORTS = 5;

// Which it is can change (visit.mjs).
const page = (path = location.pathname) => (path.startsWith('/r/') ? 'game' : /^\/crosswords\b/.test(path) ? 'crosswords' : /^\/acrostics\b/.test(path) ? 'acrostics' : path === '/my-puzzles' ? 'mine' : path === '/about' ? 'about' : 'home');
const seen = new Set();

// Reporting must never throw, and a report that fails isn't reported:
// fetch's rejection is caught here, so it isn't an unhandled one.
/** @param {() => { message: unknown, stack: unknown, source?: unknown }} read */
export const report = (read) => {
  try {
    if (seen.size >= MAX_REPORTS) return;
    const { message, stack, source } = read(), { kind, phase } = document.body.dataset;
    const body = {
      page: page(),
      message: redact(message, LIMITS.message),
      stack: redact(stack, LIMITS.stack),
      source: redact(source, LIMITS.source),
      kind, phase, size: `${innerWidth}x${innerHeight}`,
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

// By now the page's own script has run and said so (visit.mjs, begin), unless it
// or something it imports didn't load, or didn't go with the rest. The other pages
// have something to read without it; a room would say it's loading for good.
addEventListener('load', () => {
  if ('loaded' in document.documentElement.dataset) return;
  report(() => ({ message: 'The page’s script didn’t load', stack: '' }));
  const [error, scrim] = ['error-modal', 'scrim'].map((id) => document.getElementById(id));
  if (!error || !scrim) return;
  document.body.dataset.phase = 'error';
  error.hidden = scrim.hidden = false;
  scrim.classList.add('over');
  document.getElementById('error-again')?.focus();
});
