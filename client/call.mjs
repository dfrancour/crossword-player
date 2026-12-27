// The voice call this browser is in: its connection to it, and what the pages
// need of it. Voice is the room's: in a room, a player in voice is in the call
// of the people there, and coming into a room takes them to it. The connection
// is the document's, though, so it goes on from page to page (visit.mjs), on to
// the next puzzle and out to the home page, where a bar leads back to the room.
// voice.mjs has the microphone and the audio.

import { initials, paint, playerId, store } from './common.mjs';
import { hold, staysFor } from './visit.mjs';
import { createVoice } from './voice.mjs';

/**
 * @import { CallClientMessage, CallPlayer, CallRoom, CallServerMessage, ClientMessage, Snapshot } from '../core/protocol.mjs'
 *
 * A room that's up, from game.js.
 * @typedef {object} Host
 * @property {string} id
 * @property {() => string} title
 * @property {() => string} name  the player's
 * @property {(msg: ClientMessage) => boolean} send  whether it went out
 * @property {() => void} onChange
 * @property {() => Promise<boolean>} askListenOnly
 * @property {(text: string, about?: string) => void} notice
 */

const REJOIN_MS = 10 * 60_000; // a page back this soon after a call was lost offers it again
const RETELL_MS = 1000;
const SETTLE_MS = 1500;        // the call and the room hear of a change this far apart, at most
const LATE_MS = 1500;          // a room that takes longer to come up has the bar meanwhile
const ALONE_MS = 30 * 60_000;  // with nobody else in it, voice ends by itself: an open microphone nobody remembers
const AUTH_REFRESH_MS = 5 * 60_000;
const LEFT = 4001;             // as in worker/call-object.mjs

let id = '';                   // the call, once one has been joined
let home = '';                 // the one they pressed Join voice for: a room may have moved them to another since
/** @type {Set<string>} */
let ours = new Set();          // the rooms they've been in while in that one
/** @type {string | null} */
let pressedIn = null;          // the room that was in
let moved = false;             // moved while still joining, to people who weren't there then
let name = '';                 // theirs, from the room
/** @type {WebSocket | null} */
let ws = null;
let retryMs = 1000, retryTimer = 0;
/** @type {Map<string, { call: string, room: string, capability: string, expiresAt: number }>} */
const authorizations = new Map();
/** @type {ReturnType<typeof deferred> | null} */
let opened = null;             // whether the socket opens, while a join waits for it
/** @type {CallPlayer[]} */
let people = [];               // everyone in it, as the call last said
/** @type {ReturnType<typeof buildBar> | null} */
let bar = null;                // the call's controls, on pages with none

/** @type {Host | null} */
let room = null;               // the room that's up, if the page is one
let late = 0;                  // a timer, while the room that's up has yet to say anything
/** @type {Snapshot | null} */
let seen = null;               // its latest snapshot
/** @type {CallRoom | null} */
let at = null;                 // that room, or on another page the last one
let told = '', toldAt = 0, tellTimer = 0;
let say = false;               // Join or Leave was just pressed: the room says so

/** @type {{ peer: string, room: CallRoom } | null} */
let ahead = null;              // whoever has last opened another room, while they're in it
/** @type {Map<string, string | null>} */
const hues = new Map();        // peer -> their color in the room `at`, if they've been seen in voice there
/** @type {Map<string, number>} */
const missing = new Map();     // peer -> since when they've been in the call but not in the room

export const voice = createVoice({
  send,
  ready: () => (ws?.readyState === WebSocket.OPEN ? Promise.resolve(true) : (opened ??= deferred()).promise),
  onChange: changed,
  askListenOnly: () => room?.askListenOnly() ?? Promise.resolve(false),
  notice,
});

function deferred() {
  /** @type {(open: boolean) => void} */
  let resolve = () => {};
  /** @type {Promise<boolean>} */
  const promise = new Promise((r) => { resolve = r; });
  return { promise, resolve };
}

const wanted = () => voice.on || voice.joining;
/** @param {string} call */
const authorizationFor = (call) => {
  const auth = authorizations.get(call);
  return auth && auth.expiresAt > Date.now() ? auth : null;
};
staysFor(
  () => (wanted() ? id : null),
  () => {
    const auth = wanted() && authorizationFor(id);
    return auth ? { call: id, room: auth.room, player: playerId(), capability: auth.capability } : null;
  },
);

// ---------- its connection ----------

function connect() {
  clearTimeout(retryTimer);
  const auth = authorizationFor(id);
  if (!auth) {
    room?.send({ t: 'callAuth' });
    retryTimer = setTimeout(connect, retryMs);
    return;
  }
  const qs = new URLSearchParams({ call: id, room: auth.room, capability: auth.capability, player: playerId(), name });
  const socket = ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/call?${qs}`);
  socket.onopen = () => {
    if (ws !== socket) return;
    retryMs = 1000;
    if (at) send({ t: 'at', room: at });
    settle(true);
    voice.reconnected();
  };
  socket.onmessage = (e) => {
    if (ws !== socket) return;
    let msg;
    try { msg = JSON.parse(e.data); } catch { return; }
    onMessage(msg);
  };
  socket.onclose = (e) => {
    if (ws !== socket) return;
    ws = null;
    settle(false);
    // In it from another tab, which has it now; or it's full.
    if (e.code === 4009 || e.code === 4003) {
      voice.replaced();
      if (e.code === 4003) notice('Voice is full.');
    } else if (wanted()) {
      retryTimer = setTimeout(connect, retryMs);
      retryMs = Math.min(retryMs * 2, 10_000);
    }
    watchAlone();
  };
}

/** @param {boolean} open */
function settle(open) {
  opened?.resolve(open);
  opened = null;
}

/** @param {number} code */
function disconnect(code) {
  clearTimeout(retryTimer);
  const socket = ws;
  ws = null;
  settle(false);
  socket?.close(code);
  forget();
}

function forget() {
  people = [];
  ahead = null;
  missing.clear();
}

/** @param {CallClientMessage} msg */
function send(msg) {
  if (ws?.readyState !== WebSocket.OPEN) return false;
  ws.send(JSON.stringify(msg));
  return true;
}

// The host closes connections that are silent for a minute.
setInterval(() => { if (ws?.readyState === WebSocket.OPEN) ws.send('ping'); }, 20_000);
setInterval(() => { if (wanted()) send({ t: 'auth' }); }, AUTH_REFRESH_MS);

/** @param {CallServerMessage} msg */
function onMessage(msg) {
  if (msg.t === 'call') {
    people = msg.players;
    if (ahead && !people.some((p) => p.peer === ahead?.peer && p.voice && p.room?.id === ahead.room.id)) ahead = null;
    voice.update(msg);
  } else if (msg.t === 'opened') {
    // In a room its chat says it (worker/call-object.mjs); elsewhere the bar does,
    // and leads there.
    if (msg.room.id === at?.id) return;
    ahead = { peer: msg.peer, room: msg.room };
    if (!room) notice(' opened a puzzle.', msg.name);
  } else if (msg.t === 'rtc') voice.onRtc(msg);
  else if (msg.t === 'turn') voice.onTurn(msg);
  else if (msg.t === 'auth') authorized(msg);
  else if (msg.t === 'event') notice(` ${msg.on ? 'joined' : 'left'} voice.`, msg.name);
}

/** @param {{ call: string, room: string, capability: string, expiresIn: number }} msg */
export function authorized(msg) {
  if (typeof msg.call !== 'string' || typeof msg.room !== 'string' || typeof msg.capability !== 'string'
      || !(Number.isFinite(msg.expiresIn) && msg.expiresIn > 0)) return;
  const auth = { ...msg, expiresAt: Date.now() + msg.expiresIn };
  const old = authorizations.get(msg.call);
  if (!old || auth.expiresAt > old.expiresAt) authorizations.set(msg.call, auth);
  if (wanted() && id === msg.call && !ws) connect();
}

// ---------- joining and leaving ----------

const talkingHere = () => !!seen?.players.some((p) => !p.you && p.voice);

// Join voice in the room that's up. From the press itself, so the browser lets
// the microphone and the sound start. The call this browser is in in another
// tab, or lost with its page (see offer), comes with them, unless people here
// are talking.
export function join() {
  if (wanted() || !seen || !room) return;
  const last = offer() && !talkingHere() ? store.get('callAt', null) : null;
  disconnect(1000);
  id = home = last?.call ?? seen.call;
  ours = new Set([room.id]);
  pressedIn = room.id;
  moved = false;
  name = room.name();
  retryMs = 1000;
  say = true;
  connect();
  voice.join();
  if (wanted()) hold();
  else disconnect(1000);
}

export function leave() {
  store.set('callAt', null); // on purpose: don't offer it back
  say = true;
  disconnect(LEFT); // first, so the others are told
  voice.leave();
}

// The room's gone, or another tab has it, and voice with it.
export function drop({ left = false } = {}) {
  if (left) disconnect(LEFT);
  voice.replaced();
}

// This room is in another call than this browser: into it.
/** @param {string} to */
function move(to) {
  const live = voice.on, old = ws;
  clearTimeout(retryTimer);
  ws = null; // a join that's waiting for a socket waits for the next one
  old?.close(LEFT);
  forget();
  id = to;
  retryMs = 1000;
  moved = !live && at?.id !== pressedIn;
  voice.move({ asked: !live && !moved });
  connect();
  if (!live) return; // said once they're in
  mark();
  sayMoved();
}
const sayMoved = () => notice(voice.listenOnly ? 'You’re in this room’s voice now.' : 'You’re in this room’s voice now, muted.');

/** @param {string} to */
export function rename(to) {
  name = to;
  send({ t: 'name', name });
}

// Whether to offer voice in the room that's up: 'tab' while this browser is in
// voice in another tab, 'lost' if it was in this room's until just now and lost
// it with the page.
export function offer() {
  if (wanted() || !seen) return null;
  if (otherTab) return 'tab';
  const last = store.get('callAt', null);
  return last && (last.call === seen.call || last.room === at?.id) && Date.now() - last.at < REJOIN_MS ? 'lost' : null;
}
export const decline = () => store.set('callAt', null);

const mark = () => store.set('callAt', { call: id, room: at?.id, at: Date.now() });
addEventListener('visibilitychange', () => { if (voice.on && document.visibilityState === 'hidden') mark(); });

// Reload, closing the tab or a link out of the site would end it, so the
// browser asks first, where it will: phones mostly don't.
/** @param {BeforeUnloadEvent} e */
function warn(e) {
  e.preventDefault();
  e.returnValue = ''; // older browsers ask only when this is set
}

let was = false;
function changed() {
  if (voice.on !== was) {
    was = voice.on;
    if (was) {
      mark();
      otherTab = false;
      tabs?.postMessage({ t: 'took', call: id });
      addEventListener('beforeunload', warn);
      if (moved) sayMoved();
      moved = false;
    } else {
      if (!otherTab) tabs?.postMessage({ t: 'gone' });
      removeEventListener('beforeunload', warn);
    }
  }
  if (!wanted()) disconnect(1000);
  watchAlone();
  tell();
  drawBar();
  room?.onChange();
}

// Alone, or as good as: without its connection to the call, who's in it is only
// who was. That lasts until the call says someone's here, however often it's
// tried again.
let aloneTimer = 0;
function watchAlone() {
  const alone = ws?.readyState !== WebSocket.OPEN || !people.some((p) => !p.you && p.voice);
  if (voice.on && alone) return void (aloneTimer ||= setTimeout(end, ALONE_MS));
  clearTimeout(aloneTimer);
  aloneTimer = 0;
}

function end() {
  leave();
  notice('Voice ended.', '', { last: true });
}

// ---------- the browser's other tabs ----------

// One of them has voice at a time: joining in one ends it in the last.
const tabs = 'BroadcastChannel' in window ? new BroadcastChannel('xw.voice') : null;
let otherTab = false;
if (tabs) {
  tabs.onmessage = ({ data }) => {
    if (data.t === 'ask') {
      if (voice.on) tabs.postMessage({ t: 'here' });
      return;
    }
    otherTab = data.t !== 'gone';
    // In the same call, the call hands it over without a word to the others.
    if (data.t === 'took' && wanted()) drop({ left: data.call !== id });
    room?.onChange();
  };
  addEventListener('pagehide', () => { if (voice.on) tabs.postMessage({ t: 'gone' }); });
}

// ---------- the room ----------

// A room's page, for as long as it's up.
/** @param {Host} host @param {AbortSignal} signal */
export function enter(host, signal) {
  room = host;
  // Until then its own controls do nothing, and the bar is left out in case it
  // comes at once.
  late = setTimeout(() => { late = 0; drawBar(); }, LATE_MS);
  drawBar();
  tabs?.postMessage({ t: 'ask' });
  signal.addEventListener('abort', () => out());
}

// Not in the room any more: its page has gone, or shows only that the room
// can't be had, with none of its controls.
// lost: the room is no place to go back to, either.
export function out({ lost = false } = {}) {
  if (lost && at?.id === room?.id) at = null;
  room = seen = null;
  told = '';
  clearTimeout(tellTimer);
  clearTimeout(late);
  late = 0;
  drawBar();
}

/** @param {Snapshot} snap */
export function heard(snap) {
  if (!room) return;
  const coming = !seen;
  seen = snap;
  if (coming) {
    clearTimeout(late);
    late = 0;
    drawBar();
  }
  if (at?.id !== room.id) hues.clear();
  for (const p of snap.players) if (p.voice) hues.set(p.voice.peer, p.color);
  const color = snap.players.find((p) => p.you)?.color ?? '';
  // Whose voice this is: that of the people talking here. With nobody talking
  // it's whichever call they bring, but not one that others' room moved them
  // to: back in a room of their own, they're back in their own.
  const back = coming && (ours.has(room.id) || snap.call === home);
  const to = talkingHere() ? snap.call : back ? home : id;
  // The call being left isn't told of this room: it's no place for them to
  // follow to.
  const moving = wanted() && to !== id;
  if (at?.id !== room.id || at.color !== color) {
    if (at?.id !== room.id) ahead = null;
    at = { id: room.id, title: room.title(), color };
    if (!moving) send({ t: 'at', room: at });
    if (voice.on) mark();
  }
  if (moving) move(to);
  if (id === home) ours.add(room.id);
  tell();
  room.onChange();
}

// Tells the room whenever it has it wrong: on coming in, after its socket or
// the call's drops, and when anything changes.
function tell() {
  if (!seen || !room) return;
  clearTimeout(tellTimer);
  const mine = seen.players.find((p) => p.you)?.voice ?? null;
  const peer = voice.on ? people.find((p) => p.you && p.voice)?.peer : null;
  /** @type {ClientMessage} */
  let msg = { t: 'voice', on: false };
  if (peer) {
    if (seen.call === id && mine?.peer === peer && mine.muted === voice.muted) return;
    msg = { t: 'voice', on: true, muted: voice.muted, call: id, peer };
  } else if (!mine) return;
  // Snapshots from before it heard the last one are no reason to repeat it at once.
  const key = JSON.stringify(msg), wait = toldAt + RETELL_MS - Date.now();
  if (key === told && wait > 0) {
    tellTimer = setTimeout(tell, wait);
    return;
  }
  if (!room.send(say ? { ...msg, say } : msg)) return;
  told = key;
  toldAt = Date.now();
  say = false;
}

// The people this browser hears who aren't in the room that's up, with the room
// to find them in: null if it's this one, which they've only stepped out of.
// Someone just come or gone is in the call and the room a moment apart, so
// they're no news until it has lasted.
export function elsewhere() {
  if (!voice.on || !seen) return [];
  const here = new Set(seen.players.map((p) => p.voice?.peer));
  const now = Date.now();
  return people.filter((p) => {
    if (p.you || !p.voice || here.has(p.peer)) return void missing.delete(p.peer);
    if (p.room && p.room.id !== at?.id) return true;
    if (!missing.has(p.peer)) {
      missing.set(p.peer, now);
      setTimeout(() => room?.onChange(), SETTLE_MS + 50);
    }
    return now - (missing.get(p.peer) ?? now) >= SETTLE_MS;
  }).map((p) => ({ ...p, color: hue(p), room: p.room?.id === at?.id ? null : p.room }));
}

// Theirs in this room, or the last one here. A color is one player's only within
// a room, so someone's from another could be somebody else's here.
/** @param {CallPlayer} p */
const hue = (p) => hues.get(p.peer) ?? (p.room && p.room.id === at?.id ? p.room.color : null);

// ---------- on the other pages ----------

// about: who it's about, whose name starts it. last: that voice is over, which
// the bar stays up to say.
/** @type {{ about: string, text: string, last: boolean } | null} */
let said = null;
let saidTimer = 0;
/** @param {string} text */
function notice(text, about = '', { last = false } = {}) {
  if (room) return room.notice(about + text, about);
  said = { about, text, last };
  clearTimeout(saidTimer);
  saidTimer = setTimeout(() => { said = null; drawBar(); }, 3500);
  drawBar();
}

// The room the bar leads to: one that someone has just opened; or else the last
// one here, unless everyone has gone from it, when it's where they are.
/** @param {CallPlayer[]} others */
function wayBack(others) {
  if (ahead) return ahead.room;
  const rooms = others.flatMap((p) => p.room ?? []);
  return at && (!rooms.length || rooms.some((r) => r.id === at?.id)) ? at : rooms[0] ?? at;
}

// The way back to the room, with who's in its voice, and Mute and Leave voice.
// In a room its own controls do this, once it's up.
const FEW = 3; // badges on a phone, when there are more than one besides
let drawn = '';
function drawBar() {
  const show = wanted() ? !(room && (seen || late)) : !room && !!said?.last;
  if (!show && !bar) return;
  bar ??= buildBar();
  bar.root.hidden = !show;
  if (!show) return;
  const { muted, listenOnly, joining } = voice;
  const others = people.filter((p) => !p.you && p.voice);
  const to = wayBack(others);
  const key = JSON.stringify([wanted(), muted, listenOnly, joining, said, to, at?.id, others.map((p) => [p.name, p.peer, p.voice?.muted, hue(p)])]);
  if (key !== drawn) {
    drawn = key;
    const line = said ? said.about + said.text : joining ? 'Joining…' : null;
    if (to) bar.link.href = `/r/${to.id}`;
    else bar.link.removeAttribute('href');
    bar.link.setAttribute('aria-label', [line ?? (to ? (to.id === at?.id ? `Back to ${to.title}` : to.title) : 'Voice'), ...others.map((p) => p.name)].join(', '));
    bar.name.textContent = said ? said.about : line ?? to?.title ?? 'In voice';
    bar.rest.textContent = said?.text ?? '';
    bar.root.classList.toggle('saying', !!said);
    if (bar.status.textContent !== (line ?? '')) bar.status.textContent = line ?? '';
    bar.mute.hidden = listenOnly || !voice.on;
    bar.off.hidden = !wanted();
    bar.mute.setAttribute('aria-pressed', String(muted));
    bar.mute.title = bar.label.textContent = muted ? 'Unmute' : 'Mute';
    bar.mic.setAttribute('d', muted ? MIC_OFF : MIC);
    bar.who.replaceChildren(...others.map((p) => {
      const el = document.createElement('span');
      el.className = 'dot';
      el.textContent = initials(p.name);
      el.dataset.caller = p.peer;
      el.title = `${p.name} (in voice${p.voice?.muted ? ', muted' : ''})`;
      paint(el, hue(p));
      el.insertAdjacentHTML('beforeend', `<svg class="icon vmark${p.voice?.muted ? ' off' : ''}" viewBox="0 0 24 24" aria-hidden="true"><path d="${p.voice?.muted ? MIC_OFF : HEADSET}"/></svg>`);
      return el;
    }));
    if (others.length > FEW + 1) {
      for (const el of [...bar.who.children].slice(FEW)) el.classList.add('over');
      const more = document.createElement('span');
      more.className = 'dot rest';
      more.textContent = `+${others.length - FEW}`;
      bar.who.append(more);
    }
  }
  for (const el of /** @type {HTMLCollectionOf<HTMLElement>} */ (bar.who.children)) {
    const { caller } = el.dataset; // the count of the rest has none
    el.classList.toggle('speaking', !!caller && voice.speaking(caller));
  }
  bar.mute.classList.toggle('live', voice.speaking());
}

// As in game.html.
const HEADSET = 'M3 14h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7a9 9 0 0 1 18 0v7a2 2 0 0 1-2 2h-1a2 2 0 0 1-2-2v-3a2 2 0 0 1 2-2h3';
const MIC = 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3ZM19 10v2a7 7 0 0 1-14 0v-2M12 19v3';
const MIC_OFF = 'm2 2 20 20M18.9 13.2A7 7 0 0 0 19 12v-2M5 10v2a7 7 0 0 0 12 5M15 9.3V5a3 3 0 0 0-5.7-1.3M9 9v3a3 3 0 0 0 5.1 2.1M12 19v3';
function buildBar() {
  const root = document.createElement('div');
  root.className = 'call-bar';
  root.dataset.stay = ''; // from page to page (visit.mjs)
  root.setAttribute('role', 'group');
  root.setAttribute('aria-label', 'Voice');
  root.innerHTML = `<a class="call-room"><span class="call-who players"></span><span class="call-text"><span></span><span></span></span></a>
    <span class="sr-only" role="status"></span>
    <button class="btn" type="button" aria-label="Mute"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><path/></svg><span>Mute</span></button>
    <button class="btn" type="button">Leave voice</button>`;
  const [mute, off] = root.querySelectorAll('button');
  const link = /** @type {HTMLAnchorElement} */ (root.querySelector('.call-room'));
  const [who, name, rest] = link.querySelectorAll('span:not(.call-text)');
  const label = /** @type {HTMLElement} */ (mute.querySelector('span'));
  const mic = /** @type {SVGPathElement} */ (mute.querySelector('path'));
  const status = /** @type {HTMLElement} */ (root.querySelector('[role="status"]'));
  mute.addEventListener('click', () => voice.setMuted(!voice.muted));
  off.addEventListener('click', leave);
  document.body.append(root);
  return { root, link, who, name, rest, status, mute, label, mic, off };
}
