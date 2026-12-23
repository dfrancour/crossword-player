// A site and players for the browser tests of calls: a private server, and
// Chromiums whose microphones play made-up speech.
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { today } from '../core/daily.mjs';
import { only } from './only.mjs';
import { fakeRepo, publish } from './repo.mjs';
import { speech, wav } from './sound.mjs';
import { puzzle, start } from './wrangler.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const BAR = '.call-bar:not([hidden])';

export async function callers(t) {
  only(t);
  const dir = await mkdtemp(path.join(tmpdir(), 'xw-call-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const repo = await fakeRepo();
  t.after(() => repo.close());
  publish(repo, [today(), ...Array.from({ length: 8 }, (_, i) => `2026-01-0${8 - i}`)]); // enough for an archive
  const w = await start(dir, { VOICE_DEV_DIRECT: '1', DAILY_SOURCE: repo.base });
  t.after(() => w.stop());
  const file = path.join(dir, 'speech.wav');
  await writeFile(file, wav(speech()));
  const browser = await chromium.launch({
    channel: 'chromium',
    args: ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream', `--use-file-for-fake-audio-capture=${file}`, '--autoplay-policy=no-user-gesture-required'],
  });
  t.after(() => browser.close());

  // Each room and each browser from its own address, so the limits on new rooms
  // and on calls stay out of the way.
  let address = 0;
  const newcomer = () => ({ 'CF-Connecting-IP': `10.0.0.${++address}` });

  const errors = [];
  // from: another of their pages, for a second tab of the same browser.
  // blocked: a browser that won't let a site keep anything.
  async function player(name, at, { from = null, blocked = false } = {}) {
    const ctx = from?.context() ?? await browser.newContext({ permissions: ['microphone'], extraHTTPHeaders: newcomer() });
    if (blocked) {
      await ctx.addInitScript(() => {
        Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('no', 'SecurityError'); } });
      });
    }
    if (!from) {
      await ctx.addInitScript(() => {
        const PC = window.RTCPeerConnection;
        // cutOff: the call can't be reached again until it's false.
        const WS = window.WebSocket;
        window.sockets = [];
        window.WebSocket = class extends WS {
          constructor(url) { super(window.cutOff ? url.replace('/call?', '/nowhere?') : url); window.sockets.push(this); }
        };
        window.peerConnections = [];
        window.RTCPeerConnection = class extends PC {
          constructor(...args) { super(...args); window.peerConnections.push(this); }
        };
        // The browser asking about the microphone: 'ask' waits for answer(), 'no' refuses.
        const media = navigator.mediaDevices, get = media.getUserMedia.bind(media);
        window.microphones = [];
        window.asked = 'yes';
        media.getUserMedia = async (how) => {
          if (window.asked === 'ask') await new Promise((r) => { window.answer = r; });
          if (window.asked === 'no') throw new DOMException('no', 'NotAllowedError');
          const s = await get(how);
          window.microphones.push(s);
          return s;
        };
        window.micOn = () => window.microphones.some((s) => s.getTracks().some((x) => x.readyState === 'live'));
      });
    }
    const page = await ctx.newPage();
    page.setDefaultTimeout(8000);
    page.on('pageerror', (e) => errors.push(`${name}: ${e.stack}`));
    page.on('dialog', (d) => { errors.push(`${name} was asked about leaving`); d.accept().catch(() => {}); });
    await page.goto(w.base + at, { timeout: 30_000 });
    if (at.startsWith('/r/')) {
      if (!from) {
        await page.fill('#plate-text', name);
        await page.click('#name-ok');
      }
      await page.waitForSelector('#players .dot');
    }
    return page;
  }
  async function room(more = {}) {
    const res = await fetch(`${w.base}/api/rooms`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...newcomer() }, body: JSON.stringify({ ...puzzle, ...more }) });
    return `/r/${(await res.json()).roomId}`;
  }
  return { base: w.base, player, room, errors };
}

// Each hears that many others.
export const hears = (page, n = 1) => page.waitForFunction((n) => [...document.querySelectorAll('audio')].filter((x) => x.srcObject && !x.paused).length === n
  && peerConnections.filter((pc) => pc.connectionState === 'connected').length === n, n);
export const joinVoice = async (page) => {
  await page.click('#voice-btn');
  await page.waitForSelector('#voice-btn .label:text-is("Mute")', { state: 'attached' });
};
