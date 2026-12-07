// Voice chat in real browsers: three Chromiums whose fake microphones play
// speech-like sound join voice in one room under `wrangler dev` and must hear
// each other, and a fourth playing only noise must not be heard.
// WebRTC can't run in Node, so this is the only automated check of
// client/voice.mjs. Not part of `npm test`: it needs a browser, from
// `npx playwright-core install chromium`. Run it with `npm run test:voice`.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { createRoom, puzzle, start } from './wrangler.mjs';

const CONNECT_MS = 20_000; // client/voice.mjs restarts a connection that hasn't come up by then
const RATE = 48_000;

// A WAV file for a fake microphone, which plays it on a loop.
function wav(x) {
  const b = Buffer.alloc(44 + x.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + x.length * 2, 4); b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22); b.writeUInt32LE(RATE, 24);
  b.writeUInt32LE(RATE * 2, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(x.length * 2, 40);
  x.forEach((v, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, v)) * 32767), 44 + i * 2));
  return b;
}

// Something the noise suppression takes for speech: a wavering voice through
// vowel formants, three syllables a second with a pause after each third.
function speech(seconds = 4) {
  const x = new Float32Array(seconds * RATE);
  const formants = [[730, 1090, 2440], [270, 2290, 3010], [570, 840, 2410], [530, 1840, 2480], [300, 870, 2240]]
    .map((fs) => fs.map((f, k) => {
      const r = Math.exp(-Math.PI * [80, 100, 120][k] / RATE);
      return { a1: 2 * r * Math.cos(2 * Math.PI * f / RATE), a2: -r * r, y1: 0, y2: 0 };
    }));
  let phase = 0, peak = 0;
  for (let i = 0; i < x.length; i++) {
    const t = i / RATE, syllable = Math.floor(t * 4), u = (t * 4) % 1;
    phase += (120 + 25 * Math.sin(2 * Math.PI * 0.7 * t) + 10 * Math.sin(2 * Math.PI * 3 * t)) / RATE;
    const pulse = phase >= 1 ? 1 : 0;
    phase %= 1;
    const env = syllable % 4 === 3 || u >= 0.85 ? 0 : Math.sin(Math.PI * u / 0.85) ** 0.6;
    let y = 0;
    for (const f of formants[syllable % formants.length]) {
      const v = pulse + f.a1 * f.y1 + f.a2 * f.y2;
      f.y2 = f.y1; f.y1 = v; y += v;
    }
    x[i] = env * y;
    peak = Math.max(peak, Math.abs(x[i]));
  }
  return x.map((v) => v / peak * 0.5);
}

// No speech: hiss, with key clicks and a door shutting.
function noise(seconds = 4) {
  const x = new Float32Array(seconds * RATE);
  let seed = 1;
  const rnd = () => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) / 2 ** 32) * 2 - 1;
  for (let i = 0; i < x.length; i++) x[i] = 0.05 * rnd();
  for (let t = 0.1; t < seconds; t += 0.12 + 0.1 * Math.abs(rnd())) {
    const at = Math.floor(t * RATE);
    for (let j = 0; j < 0.01 * RATE && at + j < x.length; j++) x[at + j] += 0.4 * Math.exp(-j / (0.002 * RATE)) * rnd();
  }
  let low = 0;
  for (let j = 0, at = 2.5 * RATE; j < 0.4 * RATE; j++) {
    low = 0.97 * low + 0.03 * rnd();
    x[at + j] += Math.exp(-j / (0.06 * RATE)) * (5 * low + 0.2 * rnd());
  }
  return x;
}

test('voice chat between three browsers', { timeout: 300_000 }, async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-voice-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const w = await start(dir, { VOICE_DEV_DIRECT: '1' });
  t.after(() => w.stop());
  // Each browser's fake microphone plays one file.
  async function launch(name, samples) {
    const file = path.join(dir, `${name}.wav`);
    await writeFile(file, wav(samples));
    const b = await chromium.launch({
      channel: 'chromium',
      args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${file}`, '--autoplay-policy=no-user-gesture-required'],
    }).catch((e) => {
      throw new Error(`${e.message.split('\n')[0]}\nInstall the browser with: npx playwright-core install chromium`);
    });
    t.after(() => b.close());
    return b;
  }
  const browser = await launch('speech', speech());

  const { roomId } = await (await createRoom(w.base, puzzle)).json();
  const url = `${w.base}/r/${roomId}`;

  async function player(name, from = browser) {
    const ctx = await from.newContext({ permissions: ['microphone'] });
    // Keep the connections where the noise test can read how loud what's sent is.
    await ctx.addInitScript(() => {
      const PC = window.RTCPeerConnection;
      window.peerConnections = [];
      window.RTCPeerConnection = class extends PC {
        constructor(...args) { super(...args); window.peerConnections.push(this); }
      };
    });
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
  let a2; // Ann in a new tab, from 'opening the room in another tab'

  await t.test('voice controls show when the room has voice', async () => {
    assert.equal(await a.page.getAttribute('#voice-bar', 'hidden'), null);
    assert.ok(await a.page.$('#chat-sheet header #voice-join'), 'Join voice sits in the chat sheet\'s header');
    assert.ok(await a.page.isHidden('#voice-btn'), 'the toolbar button waits until you join');
  });

  await t.test('three players join and each hears the other two', async () => {
    await joinVoice(a); await joinVoice(b); await joinVoice(c);
    assert.equal(await a.page.getAttribute('#voice-btn', 'hidden'), null);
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
    a2 = { name: 'Ann (new tab)', page: await a.ctx.newPage() };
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

  // Dee's microphone hears only noise. Nobody may hear it, so Dee never lights
  // up, while Cy, who is speaking, does.
  // Audio energy and duration of what a player has sent so far.
  const sent = (p) => p.page.evaluate(async () => {
    for (const pc of window.peerConnections.filter((c) => c.connectionState === 'connected')) {
      for (const s of (await pc.getStats()).values()) {
        if (s.type === 'media-source' && s.kind === 'audio') return { energy: s.totalAudioEnergy, duration: s.totalSamplesDuration };
      }
    }
    return null;
  });

  await t.test('noise suppression keeps noise off the call', async () => {
    const d = await player('Dee', await launch('noise', noise()));
    await joinVoice(d);
    await waitFor('Dee hears Ann and Cy', async () => {
      const s = await state(d);
      return s.audios === 2 && s.connecting === 0;
    }, 30_000);
    await waitFor('Ann’s connection to Dee is up', async () => (await state(a2)).connecting === 0);
    let cySpoke = false;
    const before = await sent(d);
    for (const end = Date.now() + 5000; Date.now() < end;) {
      const [ann, dee] = [await state(a2), await state(d)];
      assert.ok(!ann.speaking.includes('D'), `Ann heard Dee’s noise ${JSON.stringify(ann)} at ${5000 - (end - Date.now())} ms`);
      assert.ok(!dee.speaking.includes('D'), 'Dee’s own light shows noise');
      cySpoke ||= ann.speaking.includes('C');
      await new Promise((r) => setTimeout(r, 200));
    }
    assert.ok(cySpoke, 'Ann never saw Cy speaking');
    // With no speech, the gate keeps what the denoiser leaves of the noise well
    // down (about -80 dBFS here), where the leveler alone would raise it (-55).
    const after = await sent(d);
    assert.ok(before && after && after.duration > before.duration, `no stats for what Dee sends: ${JSON.stringify({ before, after })}`);
    const level = 10 * Math.log10((after.energy - before.energy) / (after.duration - before.duration) + 1e-12);
    assert.ok(level < -68, `Dee sends noise at ${level.toFixed(1)} dBFS`);
  });
});
