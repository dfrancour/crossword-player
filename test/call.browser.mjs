// A voice call from page to page, in real browsers: Ann and Bo join in one room
// and must go on hearing each other, over the same connection, through the
// home page, the browser's Back and Forward, the archive and the next puzzle.
// Run with voice.browser.mjs by `npm run test:voice`, which needs a browser.
import test from 'node:test';
import assert from 'node:assert/strict';
import { today } from '../core/daily.mjs';
import { BAR as bar, callers, sleep } from './callers.mjs';

test('a call goes on from page to page', { timeout: 90_000 }, async (t) => {
  const { player, room, errors } = await callers(t);
  const first = await room(), roomId = first.slice(3);

  // How much sound has come in, in seconds, over the one connection it all should.
  const heard = (page) => page.evaluate(async () => {
    const got = { all: peerConnections.length, seconds: 0, lost: 0, playing: [...document.querySelectorAll('audio')].filter((a) => a.srcObject && !a.paused).length };
    for (const pc of peerConnections) for (const s of (await pc.getStats()).values()) {
      if (s.type === 'inbound-rtp') { got.seconds += s.totalSamplesReceived / 48000; got.lost += s.concealedSamples / 48000; }
    }
    return got;
  });
  // Does something, and says that both went on hearing each other through it.
  async function through(what, act) {
    const before = await Promise.all([a, b].map(heard)), t0 = Date.now();
    await act();
    await sleep(400);
    const after = await Promise.all([a, b].map(heard)), passed = (Date.now() - t0) / 1000;
    after.forEach((h, i) => {
      assert.equal(h.all, 1, `${what}: the same connection`);
      assert.equal(h.playing, 1, `${what}: still playing`);
      assert.ok(h.seconds - before[i].seconds > passed - 0.3, `${what}: heard ${(h.seconds - before[i].seconds).toFixed(2)} of ${passed.toFixed(2)} s`);
    });
  }

  const a = await player('Ann', first), b = await player('Bo', first);
  await t.test('they join in a room', async () => {
    for (const p of [a, b]) await p.click('#voice-btn');
    for (const p of [a, b]) await p.waitForFunction(() => [...document.querySelectorAll('audio')].some((x) => x.srcObject && !x.paused) && peerConnections[0].connectionState === 'connected');
    assert.equal(await a.locator(bar).count(), 0, 'the room has controls of its own');
    // For both to have the site's other pages by, as they would soon after.
    await sleep(500);
  });

  await t.test('to the home page and back, by the page and by the browser', async () => {
    await through('home', async () => {
      await a.click('.back');
      await a.waitForSelector('.home .lead-link');
      await a.waitForSelector(`${bar} .dot[title="Bo (in voice)"]`);
    });
    assert.equal(new URL(a.url()).pathname, '/');
    assert.equal(await a.title(), 'Palavered · Solve crosswords and acrostics together');
    // Still the room's voice, and the way back to it.
    assert.equal(await a.getAttribute(`${bar} .call-room`, 'href'), `/r/${roomId}`);
    // Bo sees Ann isn't here, but is still on the call.
    await b.waitForSelector('#players .dot.away .vmark');
    assert.match(await b.locator('#players .dot.away').getAttribute('title'), /^Ann \(in voice, not here\)$/);
    assert.equal(await b.locator('#players a').count(), 0, 'she has gone to no other room');
    assert.equal(await b.locator('#players .dot').count(), 2);

    await through('Back, into the room', async () => {
      await a.goBack();
      await a.waitForSelector('#seats li');
    });
    assert.equal(new URL(a.url()).pathname, `/r/${roomId}`);
    await b.waitForSelector('#players .dot:not(.away):nth-child(2) .vmark');
    assert.equal(await b.locator('#players .dot.away').count(), 0);
    await through('Back again, to home', async () => {
      await a.goBack();
      await a.waitForSelector('.home .lead-link');
    });
    await through('Forward', async () => {
      await a.goForward();
      await a.waitForSelector('#seats li');
    });
  });

  await t.test('mute works from either', async () => {
    await a.click('.back');
    await a.click(`${bar} button[aria-label="Mute"]`);
    await b.waitForSelector('#players .dot.away .vmark.off');
    await a.goBack();
    await a.waitForSelector('#voice-btn[aria-pressed="true"]');
    await b.waitForSelector('#players .dot:not(.away) .vmark.off');
    await a.click('#voice-btn');
    await b.waitForSelector('#players .dot:not(.away):nth-child(2) .vmark:not(.off)');
  });

  // From the lobby to the board, once both are ready. A press on a button that
  // has just changed under the finger does nothing, so not at once.
  async function play() {
    await sleep(500);
    for (const p of [a, b]) await p.click('#start:text-is("I’m ready")');
    await a.waitForSelector('#start:text-is("Start puzzle")');
    await sleep(500);
    await a.click('#start');
    for (const p of [a, b]) await p.waitForSelector('body[data-phase="playing"]:not([data-dealing])');
    await sleep(1200);
  }

  await t.test('on to the next puzzle together', async () => {
    await play();
    await a.keyboard.type('CAT');
    for (const p of [a, b]) await p.waitForSelector('#results:not([hidden])');
    await through('Ann opens it from the home page', async () => {
      await a.click('.back');
      await a.click('.lead-link');
      await a.waitForFunction((old) => location.pathname.startsWith('/r/') && !location.pathname.endsWith(old), roomId);
      await a.waitForSelector('#seats li');
    });
    await b.waitForSelector(`#notice span:has-text("Ann opened Puzzle for ${today()}")`);
    await sleep(500); // nor is a notice that has just come up pressed
    await through('Bo follows, by a press on the notice', async () => {
      await b.click('#notice');
      // The room he's leaving had two seats as well.
      await b.waitForFunction((there) => location.href === there && document.querySelectorAll('#seats li').length === 2, a.url());
    });
    assert.equal(a.url(), b.url());
    for (const p of [a, b]) {
      await p.waitForFunction(() => document.querySelectorAll('#players .dot:not(.away) .vmark').length === 2);
      assert.equal(await p.locator('#players .connecting, #who .connecting').count(), 0);
      assert.equal(await p.innerText('#voice-btn .label'), 'Mute');
    }
    assert.equal(a.workers().length, 1, 'the last room’s worker is gone');
    // It plays, and a key counts once.
    await play();
    await b.keyboard.type('X');
    await a.waitForFunction(() => document.querySelector('.cell .v').textContent === 'X');
    assert.deepEqual(await a.locator('.cell .v').allTextContents(), ['X', '', '']);
  });

  await t.test('from the archive, someone who joins late is in the same call', async () => {
    const at = new URL(a.url()).pathname;
    const c = await player('Cy', at);
    await a.click('.back');
    await a.click('#all-crosswords');
    await a.waitForSelector('.archive .row');
    await a.waitForSelector(bar);
    await c.click('#voice-btn');
    await a.waitForSelector(`${bar} .dot[title="Cy (in voice)"]`);
    await c.waitForFunction(() => [...document.querySelectorAll('audio')].filter((x) => x.srcObject && !x.paused).length === 2);
    await c.context().close();
  });

  await t.test('Leave voice ends it, and then pages load as ever', async () => {
    await a.click(`${bar} button:text-is("Leave voice")`);
    await b.waitForSelector('#notice span:text-is("Ann left voice.")');
    await a.waitForFunction(() => !document.querySelector('.call-bar:not([hidden])') && !document.querySelector('audio'));
    await a.evaluate(() => { window.same = true; });
    await a.click('.back');
    await a.waitForSelector('.home .lead-link');
    assert.equal(await a.evaluate(() => window.same), undefined);
  });

  assert.deepEqual(errors, []);
});
