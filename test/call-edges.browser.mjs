// Where voice could go wrong for someone: a microphone on with nothing to show
// it, a listener nobody sees, people in one room in two calls. In real browsers,
// by `npm run test:calls`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { BAR, callers, hears, joinVoice, sleep } from './callers.mjs';

const label = (p) => p.textContent('#voice-btn .label');

test('voice at its edges', { timeout: 180_000, concurrency: 3 }, async (t) => {
  const { base, player, room, errors } = await callers(t);
  const close = (...pages) => Promise.all(pages.map((p) => p.context().close()));
  const go = (p, to) => p.evaluate((to) => { const a = document.createElement('a'); a.href = to; document.body.append(a); a.click(); }, to);

  await Promise.all([
    t.test('a join under way ends when another tab takes the room, and the microphone never comes on', async () => {
      const at = await room(), a = await player('Ann', at);
      await a.evaluate(() => { window.asked = 'ask'; });
      await a.click('#voice-btn');
      const a2 = await player('Ann', at, { from: a });
      await a.waitForSelector('#replaced-modal:not([hidden])');
      await a.evaluate(() => { window.asked = 'yes'; window.answer(); });
      await a.waitForFunction(() => window.microphones.length === 1);
      assert.equal(await a.evaluate(() => window.micOn()), false);
      await joinVoice(a2);
      await sleep(500);
      assert.equal(await a.evaluate(() => window.micOn()), false);
      assert.equal(await label(a2), 'Mute');
      await close(a);
    }),

    t.test('voice whose connection never answers is given up, and the microphone goes off', async () => {
      const at = await room(), a = await player('Ann', at);
      // Opened, by something on the way, and then nothing.
      await a.evaluate(() => {
        const Real = window.WebSocket;
        window.WebSocket = class extends EventTarget {
          static OPEN = 1;
          readyState = 1;
          constructor(url) { super(); if (!url.includes('/call?')) return new Real(url); }
          send() {}
          close() {}
        };
      });
      await a.click('#voice-btn');
      await a.waitForFunction(() => window.micOn());
      await a.waitForSelector('#notice span:text-is("Voice isn’t available right now.")', { timeout: 12_000 });
      assert.equal(await a.evaluate(() => window.micOn()), false);
      assert.equal(await label(a), 'Join voice');
      await close(a);
    }),

    t.test('someone in voice shows, whoever here has the same name', async () => {
      const at = await room(), a = await player('Sam', at), b = await player('Bo', at);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await a.click('.back');
      await a.waitForSelector('.home');
      const other = await player('Sam', at);
      await b.waitForSelector('#players .dot[title="Sam (in voice, not here)"]');
      await b.waitForSelector('#players .dot[title="Sam"]');
      await close(a, b, other);
    }),

    t.test('a room that has gone still leaves Mute and Leave voice', async () => {
      const at = await room(), a = await player('Ann', at);
      await joinVoice(a);
      await a.click('.back');
      await a.waitForSelector(BAR);
      await go(a, `/r/${'x'.repeat(22)}`);
      await a.waitForSelector('#lost:not([hidden])');
      assert.equal(await a.getAttribute(`${BAR} .call-room`, 'href'), at, 'and the way back to the room before');
      await a.click(`${BAR} button:text-is("Leave voice")`);
      assert.equal(await a.evaluate(() => window.micOn()), false);
      await close(a);
    }),

    t.test('leaving the page with the listen-only question up answers it', async () => {
      const at = await room(), a = await player('Ann', at);
      await a.evaluate(() => { window.asked = 'no'; });
      await a.click('#voice-btn');
      await a.waitForSelector('#confirm-modal:not([hidden])');
      await sleep(500); // for the other pages to load
      await a.goBack();
      await a.waitForSelector('.home');
      assert.equal(await a.locator(BAR).count(), 0);
      await a.goForward();
      await a.waitForSelector('#voice-btn:not([disabled]) .label:text-is("Join voice")', { state: 'attached' });
      await close(a);
    }),

    t.test('into a room whose people are in another call: into theirs, muted, and out of the last', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const a = await player('Ann', one), b = await player('Bo', one), c = await player('Cy', two);
      await Promise.all([a, b, c].map(joinVoice));
      await hears(a);
      await a.click('.back');
      await a.waitForSelector('.home');
      await go(a, two);
      await b.waitForSelector('#notice span:text-is("Ann left voice.")');
      await a.waitForSelector('#notice span:text-is("You’re in this room’s voice now, muted.")');
      await hears(c);
      assert.equal(await b.locator('#chat-log .m').count(), 0, 'Bo isn’t shown the way to other people’s room');
      assert.equal(await label(a), 'Unmute');
      await c.waitForSelector('#players .dot[title="Ann (in voice, muted)"]');
      await b.waitForFunction(() => document.querySelectorAll('#players .vmark').length === 1);
      await a.click('#voice-btn');
      await c.waitForSelector('#players .dot[title="Ann (in voice)"].speaking');
      await close(a, b, c);
    }),

    t.test('someone who comes in while another is joining: both in one call', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const a = await player('Ann', one), c = await player('Cy', two);
      await joinVoice(a);
      await c.evaluate(() => { window.asked = 'ask'; });
      await c.click('#voice-btn');
      await a.click('.back');
      await a.waitForSelector('.home');
      await go(a, two);
      await c.waitForSelector('#players .dot[title="Ann (in voice)"]');
      await c.evaluate(() => { window.asked = 'yes'; window.answer(); });
      await Promise.all([hears(a), hears(c)]);
      assert.equal(await label(c), 'Mute', 'their own press on Join: not muted');
      await close(a, c);
    }),

    t.test('Leave right after Mute is said to the others', async () => {
      const at = await room(), a = await player('Ann', at), b = await player('Bo', at);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await a.click('.back');
      await sleep(800);
      await a.evaluate(() => { const [mute, leave] = document.querySelectorAll('.call-bar button'); mute.click(); setTimeout(() => leave.click(), 200); });
      await b.waitForSelector('#notice span:text-is("Ann left voice.")');
      await close(a, b);
    }),

    t.test('voice in one tab at a time', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const a = await player('Ann', one), b = await player('Bo', one);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await b.waitForSelector('#notice', { state: 'hidden' });
      await b.evaluate(() => { document.querySelector('#notice span').textContent = ''; }); // it keeps its last words
      const a2 = await player('Ann', two, { from: a });
      await a2.waitForSelector('#rejoin:not([hidden]) span:text-is("You’re in voice in another tab.")');
      await a2.click('#rejoin-btn');
      // The call comes with her, as it would have by a link in the first.
      await b.waitForSelector('#players .dot[title="Ann (in voice, in Two)"]');
      await Promise.all([hears(a2), hears(b)]);
      await a.waitForFunction(() => !window.micOn());
      assert.equal(await b.locator('#notice span:text-is("Ann joined voice.")').count(), 0, 'she never left');
      await b.waitForSelector('#chat-log .m a:text-is("Two")', { state: 'attached' }); // she's the first there
      assert.equal(await a.textContent('#rejoin span'), 'You’re in voice in another tab.', 'and now the other way round');
      await close(a, b);
    }),

    t.test('a friend who opens another room can be followed there', async () => {
      const one = await room(), a = await player('Ann', one), b = await player('Bo', one);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await a.click('.back');
      await a.click('#all-crosswords');
      await a.click('#older'); // the month before, in the same call
      await a.locator('.archive .row a', { hasText: '2026-01-03' }).click();
      await a.waitForSelector('#seats li');
      await b.waitForSelector('#notice span:has-text("Ann opened Puzzle for 2026-01-03")');
      assert.equal(await b.textContent('#announce'), 'Ann opened Puzzle for 2026-01-03');
      assert.deepEqual(await b.locator('#notice u').evaluate((u) => [u.textContent, getComputedStyle(u).textDecorationLine, getComputedStyle(u).color !== getComputedStyle(u.parentElement).color]),
        ['Puzzle for 2026-01-03', 'underline', true], 'it looks like the way there');
      const dot = b.locator('#players a.dot[title="Ann (in voice, in Puzzle for 2026-01-03)"]');
      const there = new URL(a.url()).pathname;
      assert.equal(await dot.getAttribute('href'), there);
      // It's in the chat too, for someone who isn't in voice, and comes later.
      const c = await player('Cy', one);
      await c.click('#chat-btn');
      const link = c.locator('#chat-log .m a');
      assert.equal(await link.innerText(), 'Puzzle for 2026-01-03');
      await link.click();
      await c.waitForURL((u) => u.pathname === there);
      await c.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await c.context().close();
      // From the home page, the bar goes where she has.
      await b.click('.back');
      await b.waitForSelector(`${BAR} .call-text :text-is("Puzzle for 2026-01-03")`);
      await b.click(`${BAR} .call-room`);
      await b.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await hears(b);
      assert.equal(await label(b), 'Mute');
      assert.equal(await b.evaluate(() => peerConnections.length), 1, 'the same call throughout');
      await close(a, b);
    }),

    t.test('the first to come to a room by its link can be followed there', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const a = await player('Ann', one), b = await player('Bo', one);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await a.click('.back');
      await a.waitForSelector('.home');
      await go(a, two);
      await b.waitForSelector('#notice span:has-text("Ann opened Two")');
      await sleep(500);
      await b.click('#notice');
      await b.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      assert.equal(new URL(b.url()).pathname, two);
      await Promise.all([hears(a), hears(b)]);
      assert.deepEqual([await label(a), await label(b)], ['Mute', 'Mute']);
      assert.equal(await b.evaluate(() => peerConnections.length), 1, 'the same call throughout');
      await close(a, b);
    }),

    t.test('going to a room someone has been in already is said to nobody', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      await close(await player('Mum', two));
      const a = await player('Ann', one), b = await player('Bo', one), c = await player('Cy', one);
      await Promise.all([a, b, c].map(joinVoice));
      await Promise.all([hears(b, 2), hears(c, 2)]);
      await c.click('.back');
      await c.waitForSelector(BAR);
      await a.click('.back');
      await a.waitForSelector('.home');
      await go(a, two);
      await b.waitForSelector('#players a.dot[title="Ann (in voice, in Two)"]');
      await sleep(700);
      assert.equal(await b.locator('#chat-log .m').count(), 0);
      assert.equal(await c.getAttribute(`${BAR} .call-room`, 'href'), one, 'and the bar still leads to their own room');
      await close(a, b, c);
    }),
  ]);

  const home = async (p) => { await p.click('.back'); await p.waitForSelector('.home'); };
  // A daily puzzle, from the archive, wherever they are.
  const open = async (p, date) => {
    await go(p, `/crosswords/${date.slice(0, 7)}`);
    await p.locator('.archive .row a', { hasText: date }).click();
    await p.waitForSelector('#seats li');
  };
  const chat = (p) => p.locator('#chat-log .m').allInnerTexts();

  await Promise.all([
    t.test('back from other people’s room, each is in their own voice again, though nobody’s there', async () => {
      const own = await room(), family = await room({ title: 'Family' });
      const [a, b, m] = await Promise.all([player('Ann', own), player('Bo', own), player('Mum', family)]);
      await Promise.all([a, b, m].map(joinVoice));
      await hears(b);
      await home(a);
      await go(a, family);
      await hears(m);
      await home(b);
      await home(a);
      await go(a, own);
      await a.waitForSelector('#notice span:text-is("You’re in this room’s voice now, muted.")');
      await b.click(`${BAR} .call-room`);
      await b.waitForSelector('#players .dot[title="Ann (in voice, muted)"]');
      await Promise.all([hears(a), hears(b)]);
      assert.equal(await label(b), 'Mute', 'Bo hasn’t moved');
      await m.waitForFunction(() => document.querySelectorAll('#players .vmark').length === 1);
      await close(a, b, m);
    }),

    t.test('someone who comes to people talking while the browser is still asking is muted there', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const [a, c] = await Promise.all([player('Ann', one), player('Cy', two)]);
      await joinVoice(c);
      await a.evaluate(() => { window.asked = 'ask'; });
      await a.click('#voice-btn');
      await home(a);
      await a.waitForSelector(`${BAR} .call-text :text-is("Joining…")`);
      await go(a, two);
      await a.waitForSelector('#seats li');
      await sleep(500);
      await a.evaluate(() => { window.asked = 'yes'; window.answer(); });
      await a.waitForSelector('#notice span:text-is("You’re in this room’s voice now, muted.")');
      await hears(c);
      assert.equal(await label(a), 'Unmute');
      await close(a, c);
    }),

    t.test('a join under way can be called off from the home page', async () => {
      const at = await room(), a = await player('Ann', at);
      // The microphone is on, and the noise suppression never comes.
      await a.route('**/gtcrn.wasm*', () => {});
      await a.click('#voice-btn');
      await a.waitForFunction(() => window.micOn());
      await home(a);
      await a.waitForSelector(`${BAR} .call-text :text-is("Joining…")`);
      assert.equal(await a.locator(`${BAR} button[aria-label="Mute"]`).isVisible(), false);
      await a.click(`${BAR} button:text-is("Leave voice")`);
      assert.equal(await a.evaluate(() => window.micOn()), false);
      assert.equal(await a.locator(BAR).count(), 0);
      await close(a);
    }),

    t.test('a room that’s slow to come up still leaves Mute and Leave voice', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const [a, b] = await Promise.all([player('Ann', one), player('Bo', one)]);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      let answer;
      await a.route(`**/api/room/${two.slice(3)}`, (r) => { answer = () => r.continue(); });
      await home(a);
      await go(a, two);
      await a.waitForFunction((two) => location.pathname === two, two);
      await a.click(`${BAR} button[aria-label="Mute"]`);
      await b.waitForSelector('#players .dot .vmark.off');
      answer();
      await a.waitForSelector('#seats li');
      assert.equal(await a.locator(BAR).count(), 0);
      assert.equal(await label(a), 'Unmute');
      await close(a, b);
    }),

    t.test('a new puzzle is said where the friends are, not where its opener has just looked', async () => {
      const one = await room(), family = await room({ title: 'Family' });
      const [a, b, m] = await Promise.all([player('Ann', one), player('Bo', one), player('Mum', family)]);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await home(a);
      await go(a, family);
      await a.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await open(a, '2026-01-04');
      await b.waitForSelector('#notice span:has-text("Ann opened Puzzle for 2026-01-04")');
      // A press as it comes up was meant for what it covers.
      await b.evaluate(() => {
        const n = document.querySelector('#notice');
        window.first = new Promise((r) => new MutationObserver(() => { if (/2026-01-05/.test(n.textContent)) { n.click(); r(); } }).observe(n, { childList: true, subtree: true, characterData: true }));
      });
      await open(a, '2026-01-05');
      await b.evaluate(() => window.first);
      await sleep(500);
      assert.equal(new URL(b.url()).pathname, one);
      assert.deepEqual(await chat(m), []);
      await b.click('#notice');
      await b.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await close(a, b, m);
    }),

    t.test('of two who open a puzzle each at once, one hears of the other’s', async () => {
      const one = await room();
      const [a, b] = await Promise.all([player('Ann', one), player('Bo', one)]);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await Promise.all([a, b].map(async (p) => { await home(p); await open(p, '2026-01-02'); }));
      const told = await Promise.race([a, b].map((p) => p.waitForSelector('#notice:not([hidden]) span:has-text("opened Puzzle for")').then(() => p)));
      await sleep(700);
      assert.equal((await chat(told === a ? b : a)).length, 0, 'or they’d swap');
      await told.click('#notice');
      for (const p of [a, b]) await p.waitForFunction(() => document.querySelectorAll('#seats li').length === 2);
      await close(a, b);
    }),

    t.test('Join voice brings the voice of another tab, as Use here does', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const [a, b] = await Promise.all([player('Ann', one), player('Bo', one)]);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      const a2 = await player('Ann', two, { from: a });
      await a2.waitForSelector('#rejoin:not([hidden])');
      await joinVoice(a2);
      await Promise.all([hears(a2), hears(b)]);
      await close(a, b);
    }),

    t.test('the bar leads to where everyone else has gone', async () => {
      const one = await room(), two = await room({ title: 'Two' });
      const [a, b] = await Promise.all([player('Ann', one), player('Bo', one)]);
      await Promise.all([a, b].map(joinVoice));
      await hears(b);
      await home(a);
      await home(b);
      assert.equal(await b.getAttribute(`${BAR} .call-room`, 'href'), one, 'Ann has only stepped out');
      await go(a, two);
      await b.waitForSelector(`${BAR} .call-room[href="${two}"][aria-label="Two, Ann"]`);
      await close(a, b);
    }),

    t.test('with nothing kept in the browser, voice works and a player is one player', async () => {
      const at = await room(), b = await player('Bo', at);
      const a = await player('Ann', at, { blocked: true });
      await Promise.all([a, b].map(joinVoice));
      await Promise.all([hears(a), hears(b)]);
      await a.evaluate(() => { for (const ws of window.sockets) ws.close(); });
      await sleep(2500);
      assert.equal(await b.locator('#players .dot').count(), 2);
      await b.waitForSelector('#players .dot[title="Ann (in voice)"]');
      await close(a, b);
    }),
  ]);

  await t.test('pages that fail to load as voice is joined are asked for again', async () => {
    const at = await room(), a = await player('Ann', at);
    let fail = true;
    await a.route((url) => url.origin === base && ['/', at].includes(url.pathname), (r) => (fail ? r.fulfill({ status: 503, body: 'no' }) : r.continue()));
    await joinVoice(a);
    await sleep(500);
    fail = false;
    await a.click('.back');
    await a.waitForSelector('.home');
    await a.click(`${BAR} .call-room`);
    await a.waitForSelector('#seats li');
    await a.waitForSelector('#voice-btn .label:text-is("Mute")', { state: 'attached' });
    await a.context().close();
  });

  // Half an hour alone is only so many ms.
  const hurry = (p, ms) => p.evaluate((ms) => {
    const wait = window.setTimeout;
    window.setTimeout = (fn, after, ...more) => wait(fn, after === 30 * 60_000 ? ms : after, ...more);
  }, ms);
  const micOn = (p) => p.evaluate(() => window.micOn());

  // These have times to keep to, so nothing else goes on meanwhile.
  await t.test('alone for half an hour, voice ends by itself, and says so', async () => {
    const at = await room(), [a, b] = await Promise.all([player('Ann', at), player('Bo', at)]);
    await hurry(a, 800);
    await joinVoice(a);
    await a.waitForSelector('#notice span:text-is("Voice ended.")');
    await a.waitForSelector('#voice-btn .label:text-is("Join voice")', { state: 'attached' });
    assert.equal(await micOn(a), false);
    // On another page, the bar says it and then goes.
    await hurry(b, 2500);
    await joinVoice(b);
    await home(b);
    await b.waitForSelector(`${BAR} .call-text:has-text("Voice ended.")`);
    assert.equal(await micOn(b), false);
    assert.equal(await b.textContent('.call-bar [role="status"]'), 'Voice ended.');
    assert.equal(await b.locator(`${BAR} button:visible`).count(), 0);
    await b.waitForSelector('.call-bar', { state: 'hidden' });
    await close(a, b);
  });

  await t.test('cut off from the call for half an hour, voice ends too, but not for a moment’s drop', async () => {
    const at = await room(), [a, b] = await Promise.all([player('Ann', at), player('Bo', at)]);
    await hurry(a, 3000);
    await joinVoice(b);
    await joinVoice(a);
    await hears(a);
    const drop = () => a.evaluate(() => { for (const ws of window.sockets) if (ws.url.includes('/call?')) ws.close(); });
    await drop();
    await sleep(4000);
    assert.equal(await label(a), 'Mute');
    assert.ok(await micOn(a));
    await a.evaluate(() => { window.cutOff = true; });
    const t0 = Date.now();
    await drop();
    await a.waitForSelector('#notice span:text-is("Voice ended.")');
    // It has tried again after 1 s and 3 s.
    assert.ok(Date.now() - t0 < 4500, `the wait starts once: ${Date.now() - t0} ms`);
    assert.equal(await micOn(a), false);
    await close(a, b);
  });

  await t.test('a page that’s kept doesn’t wait for a slow server', async () => {
    const one = await room(), two = await room({ title: 'Two' }), a = await player('Ann', one);
    await joinVoice(a);
    await sleep(800); // for the other pages to load
    const held = [];
    let slow = true;
    await a.route((url) => url.origin === base && ['/', '/crosswords', one, two].includes(url.pathname), (r) => { if (slow) held.push(r); else r.continue(); });
    let answer;
    await a.route(`**/api/room/${two.slice(3)}`, (r) => { answer = () => r.continue(); });
    await a.click('.back');
    await a.waitForSelector('.home .lead-link', { timeout: 2000 });
    await go(a, two);
    await a.waitForFunction((two) => location.pathname === two && document.getElementById('board'), two, { timeout: 700 });
    assert.equal(await a.title(), 'Palavered', 'not the last room’s');
    answer();
    await a.waitForFunction(() => /Two$/.test(document.title));
    // Off again before the last has come up: where they were going last.
    await go(a, '/crosswords');
    await sleep(100);
    await go(a, one);
    await a.waitForSelector('#seats li');
    await sleep(1200);
    assert.equal(new URL(a.url()).pathname, one);
    assert.equal(await a.locator('.archive').count(), 0);
    await go(a, '/crosswords');
    await sleep(100);
    await a.goBack();
    await sleep(1500);
    const { pathname } = new URL(a.url());
    assert.equal(await a.locator(pathname === '/' ? '.home' : '#board').count(), 1, `what’s at ${pathname}`);
    assert.equal(await a.locator('.archive').count(), 0);
    slow = false;
    await Promise.all(held.map((r) => r.abort().catch(() => {})));
    await close(a);
  });

  await Promise.all([
    t.test('someone who isn’t here has no color that could be another’s', async () => {
      const one = await room();
      const a = await player('Ann', one), c = await player('Cy', one), b = await player('Bo', one);
      await Promise.all([a, b, c].map(joinVoice));
      await Promise.all([a, b, c].map((p) => hears(p, 2)));
      const color = (p, name) => p.locator(`.players .dot[title^="${name} (in voice"]:visible`).evaluate((el) => el.style.getPropertyValue('--pc'));
      const cys = await color(a, 'Cy');
      assert.ok(cys);
      // Stepping out is no reason to lose it.
      await home(a);
      assert.equal(await color(a, 'Cy'), cys);
      await open(a, '2026-01-06');
      await b.waitForSelector('#notice span:has-text("Ann opened ")');
      await sleep(500);
      await b.click('#notice');
      await a.waitForSelector('#players .dot[title="Bo (in voice)"]');
      assert.equal(await color(a, 'Bo'), cys, 'the second there, as Cy was in the last');
      assert.equal(await color(a, 'Cy'), '');
      await home(a);
      assert.deepEqual([await color(a, 'Bo'), await color(a, 'Cy')], [cys, '']);
      await close(a, b, c);
    }),

    t.test('the bar keeps the focus from page to page', async () => {
      const at = await room(), a = await player('Ann', at);
      await joinVoice(a);
      await home(a);
      await go(a, '/crosswords');
      await a.waitForSelector('.archive .row');
      const mute = `${BAR} button[aria-label="Mute"]`;
      await a.focus(mute);
      await a.goBack();
      await a.waitForSelector('.home');
      assert.ok(await a.locator(mute).evaluate((el) => el === document.activeElement));
      await a.goBack();
      await a.waitForSelector('#seats li');
      assert.ok(await a.evaluate(() => !document.activeElement.closest('.call-bar')), 'not where it’s hidden');
      await close(a);
    }),
  ]);

  assert.deepEqual(errors, []);
});
