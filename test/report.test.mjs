import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, redact } from '../client/report.mjs';

const room = 'AbCdEfGhIjKlMnOpQrStUv';

test('a stack keeps its files and lines, not the site or the room', () => {
  // Chrome, then Firefox and Safari.
  assert.equal(
    redact(`TypeError: x is undefined\n    at draw (https://crossword.dfrancour.dev/static/game.js:120:7)\n    at https://crossword.dfrancour.dev/r/${room}:1:1`, LIMITS.stack),
    'TypeError: x is undefined\n    at draw (/static/game.js:120:7)\n    at /r/_:1:1',
  );
  assert.equal(redact('draw@https://crossword.dfrancour.dev/static/game.js?v=2:120:7\n@http://localhost:8787/core/grid.mjs:3:9', LIMITS.stack),
    'draw@/static/game.js:120:7\n@/core/grid.mjs:3:9');
});

test('a socket address loses its query: the room, the player and their name', () => {
  assert.equal(
    redact(`Failed to construct 'WebSocket': The URL 'wss://crossword.dfrancour.dev/ws?room=${room}&player=0a1b2c3d4e5f&name=Zo%C3%AB&session=xyz12345' is invalid.`, LIMITS.message),
    "Failed to construct 'WebSocket': The URL '/ws' is invalid.",
  );
  assert.equal(redact(`http://localhost:8787/r/${room}?x=1#y`, 100), '/r/_');
  assert.equal(redact('/ws?room=a&t=12:30:1:2', 100), '/ws:1:2', 'a colon in the query goes too');
});

test('the rest of a message stays, cut to length', () => {
  assert.equal(redact("Unexpected token '?'", 100), "Unexpected token '?'");
  assert.equal(redact('Cannot read private member #x from an object', 100), 'Cannot read private member #x from an object');
  assert.equal(redact('a ? b : c', 100), 'a ? b : c');
  // A browser extension's own errors say so.
  assert.equal(redact('chrome-extension://abcdef/content.js:1:2', 100), 'chrome-extension://abcdef/content.js:1:2');
  assert.equal(redact('x'.repeat(500), LIMITS.message).length, 300);
  assert.equal(redact(undefined, 10), '');
  assert.equal(redact(null, 10), '');
});
