// Voice chat in real browsers: three Chromiums with fake microphones (they
// beep) join voice in one room under `wrangler dev` and must hear each other.
// WebRTC can't run in Node, so this is the only automated check of
// client/voice.mjs. Not part of `npm test`: it needs a browser, from
// `npx playwright-core install chromium`. Run it with `npm run test:voice`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createRoom, puzzle, start } from './wrangler.mjs';

const CONNECT_MS = 20_000; // client/voice.mjs restarts a connection that hasn't come up by then

test('voice chat between three browsers', { timeout: 300_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-voice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', '--autoplay-policy=no-user-gesture-required'],
  }).catch((e) => {
    throw new Error(`${e.message.split('\n')[0]}\nInstall the browser with: npx playwright-core install chromium`);
  });
  t.after(() => browser.close());

  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const url = `${w.base}/r/${roomId}`;

  async function player(name) {
    const ctx = await browser.newContext({ permissions: ['microphone'] });
    const page = await ctx.newPage();
    page.on('pageerror', (e) => console.log(`[${name}] pageerror:`, e.message));
    await page.goto(url);
    await page.fill('#name-input', name);
    await page.click('#name-ok');
    await page.waitForSelector('#seats li:not(.open)');
    return { name, ctx, page };
  }

  async function joinVoice(p) {
    if (await p.page.isHidden('#chat-sheet')) await p.page.click('#chat-btn');
    await p.page.click('#voice-join');
    if (await p.page.isVisible('#voice-modal')) await p.page.click('#voice-ok');
    await p.page.waitForSelector('#voice-leave:not([hidden])', { timeout: 15_000 });
  }

  const state = (p) => p.page.evaluate(() => ({
    audios: [...document.querySelectorAll('audio')].filter((a) => a.srcObject && !a.paused).length,
    speaking: [...document.querySelectorAll('#players .dot.speaking')].map((d) => d.textContent),
    connecting: document.querySelectorAll('#who .connecting').length,
  }));

  async function waitFor(desc, fn, ms = CONNECT_MS) {
    const t0 = Date.now();
    for (;;) {
      if (await fn()) return Date.now() - t0;
      if (Date.now() - t0 > ms) throw new Error(`timed out: ${desc}`);
      await new Promise((r) => setTimeout(r, 200));
    }
  }

  // Everyone hears everyone else, with no connection still coming up.
  const meshUp = (players, ms) => Promise.all(players.map((p) => waitFor(`${p.name} hears ${players.length - 1}`, async () => {
    const s = await state(p);
    return s.audios === players.length - 1 && s.connecting === 0;
  }, ms)));

  const [a, b, c] = [await player('Ann'), await player('Bo'), await player('Cy')];

  await t.test('voice controls show when the room has voice', async () => {
    assert.ok(await a.page.isVisible('#voice-btn'));
  });

  await t.test('three players join and each hears the other two', async () => {
    await joinVoice(a); await joinVoice(b); await joinVoice(c);
    await meshUp([a, b, c]);
  });

  await t.test('speaking lights come from the audio each browser receives', async () => {
    await waitFor('Ann sees Bo and Cy speaking', async () => {
      const s = await state(a);
      return s.speaking.includes('B') && s.speaking.includes('C');
    });
  });

  await t.test('mute shows to the others and stops the speaking light', async () => {
    await b.page.click('#voice-mute');
    await waitFor('Bo shows muted to Ann', () => a.page.evaluate(() => !!document.querySelector('#players .dot .vmark.off')));
    await waitFor('Bo stops speaking for Ann', async () => !(await state(a)).speaking.includes('B'), 8000);
    assert.equal(await b.page.getAttribute('#voice-mute', 'aria-pressed'), 'true');
    await b.page.click('#voice-mute');
  });

  // The join is held back by the client's 600 ms gap; its connection setup
  // must wait for it rather than be dropped and leave a silent gap until the
  // CONNECT_MS restart.
  await t.test('leaving and joining again at once reconnects without waiting for the restart', async () => {
    // Clear of the last unmute, so the leave goes out at once and the join is the one held.
    await new Promise((r) => setTimeout(r, 1000));
    await b.page.click('#voice-leave');
    await b.page.click('#voice-join');
    await b.page.waitForSelector('#voice-leave:not([hidden])');
    const took = Math.max(...await meshUp([a, b, c]));
    assert.ok(took < CONNECT_MS / 2, `took ${took} ms`);
  });

  await t.test('downloading the puzzle doesn’t ask about leaving', async () => {
    let asked = false;
    const onDialog = (d) => { asked = true; d.dismiss(); };
    c.page.on('dialog', onDialog);
    const download = c.page.waitForEvent('download');
    await c.page.evaluate(() => document.getElementById('download').click());
    await download;
    c.page.off('dialog', onDialog);
    assert.equal(asked, false);
  });

  // The page asks before it goes, then offers voice back with one press, and
  // the player comes back under the same peer id.
  await t.test('reloading asks first, then offers to rejoin', async () => {
    const asked = new Promise((resolve) => c.page.once('dialog', (d) => { resolve(d.type()); d.accept(); }));
    await c.page.reload();
    assert.equal(await asked, 'beforeunload');
    await c.page.waitForSelector('#rejoin:not([hidden])');
    await c.page.click('#rejoin-btn');
    await c.page.waitForFunction(() => !document.getElementById('voice-leave').hidden, null, { timeout: 15_000 });
    assert.ok(await c.page.isHidden('#rejoin'));
    await meshUp([a, b, c], 30_000);
  });

  await t.test('opening the room in another tab takes the old one out of voice', async () => {
    const a2 = { name: 'Ann (new tab)', page: await a.ctx.newPage() };
    await a2.page.goto(url);
    await a.page.waitForSelector('#replaced-modal:not([hidden])');
    await waitFor('Ann’s old tab stopped its audio', async () => (await state(a)).audios === 0);
    await waitFor('Bo sees Ann out of voice', () => b.page.evaluate(() => document.querySelectorAll('#players .dot .vmark').length === 2));
    await joinVoice(a2);
    await meshUp([a2, b, c], 30_000);
  });

  await t.test('leaving closes every connection on the leaving side', async () => {
    await b.page.click('#voice-leave');
    await waitFor('Bo hears nobody', async () => (await state(b)).audios === 0);
  });

  await t.test('after leaving, the page goes without asking and offers nothing', async () => {
    let asked = false;
    b.page.on('dialog', (d) => { asked = true; d.accept(); });
    await b.page.reload();
    await b.page.waitForSelector('#seats li:not(.open)');
    assert.equal(asked, false);
    assert.ok(await b.page.isHidden('#rejoin'));
  });
});
