// Who's here: the badges in the top bar, the list over the chat, and the
// lobby, with its count of who's ready and its Start button. Those heard in
// voice from another room are among them, and everyone shows whether they're
// in voice and lights up as they speak.

import { MAX_PLAYERS } from '../core/players.mjs';
import { initials, paint } from './common.mjs';
import { setText } from './page.mjs';

/**
 * @import { ClientMessage, SnapshotPlayer } from '../core/protocol.mjs'
 * @import { Find, Now } from './page.mjs'
 *
 * Someone in the call who isn't in this room (call.mjs, elsewhere): room is the
 * one they're in, if any.
 * @typedef {{ name: string, color: string | null, you: boolean, peer: string, voice: { muted: boolean } | null, room: { id: string, title: string } | null }} Elsewhere
 *
 * As much of the call as shows here (voice.mjs).
 * @typedef {object} Heard
 * @property {boolean} on
 * @property {(peer?: string) => boolean} speaking  the player themselves, with no peer
 * @property {(peer?: string) => boolean} mutedForMe
 * @property {(peer: string) => boolean} linked
 * @property {(peer: string) => void} toggleMuteFor
 *
 * @typedef {{ name: string, color: string | null, you: boolean, peer: string | null, voice: { muted: boolean, peer?: string } | null, far?: boolean, room?: Elsewhere['room'] }} Person
 */

const ARRIVE_MS = 900;   // a badge's entrance (player.css)
const SETTLE_MS = 400;   // a button that has just changed under the finger isn't what they meant to press

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {HTMLElement} how.body
 * @param {Now} how.now
 * @param {Heard} how.voice
 * @param {() => Elsewhere[]} how.elsewhere
 * @param {{ update: (people: SnapshotPlayer[]) => void }} how.lobby  the crossword of their names (lobby.mjs)
 * @param {(msg: ClientMessage) => void} how.onStart  what the lobby's button does
 */
export function createRoster({ $, body, now, voice, elsewhere, lobby, onStart }) {
  // Another voice player this browser should hear but has no audio from yet.
  const connecting = (/** @type {Person} */ p) => voice.on && !p.you && !!p.voice && !voice.linked(p.voice.peer ?? '');

  // Redrawn only when someone comes, goes or changes their name, so the
  // player's own badge isn't swapped out from under a click or keyboard focus.
  /** @type {string | null} */
  let drawn = null;
  /** @type {string | null} */
  let seatsDrawn = null;
  const keyOf = (/** @type {Person[]} */ people) => JSON.stringify(people.map((p) => [
    p.name, p.color, p.you, p.peer, p.voice, voice.mutedForMe(p.voice?.peer), connecting(p),
  ]));

  // A headset on the badge of someone in voice, a slashed mic if they're muted.
  /** @param {string} className @param {boolean} muted */
  function voiceMark(className, muted) {
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', `${className}${muted ? ' off' : ''}`);
    svg.setAttribute('aria-hidden', 'true');
    const use = document.createElementNS('http://www.w3.org/2000/svg', 'use');
    use.setAttribute('href', muted ? '#i-mic-off' : '#i-headset');
    svg.append(use);
    return svg;
  }
  const voiceLabel = (/** @type {Person} */ p) => (!p.voice ? '' : p.voice.muted ? ' (in voice, muted)' : ' (in voice)');

  // The player's own badge is a button that changes their name.
  /** @param {string} tag @param {Person} p */
  function badge(tag, p) {
    const el = document.createElement(p.you ? 'button' : tag);
    if (p.you) {
      /** @type {HTMLButtonElement} */ (el).type = 'button';
      el.dataset.rename = '';
      el.title = `${p.name} (you): change your name`;
    } else {
      el.title = p.name;
    }
    return el;
  }

  // The color dot by a name in the list.
  /** @param {string | null} color @param {string | null} [peer] */
  function mark(color, peer) {
    const i = document.createElement('i');
    if (peer !== undefined) i.dataset.peer = String(peer);
    paint(i, color);
    return i;
  }

  /** @type {Map<string | null, number>} */
  const arrivedAt = new Map();   // player -> when this browser first saw them, for their entrance

  // Marks a badge of a player who has just come in. The lists are redrawn on
  // every update, so a redrawn badge picks its entrance up where it was rather
  // than starting it again.
  /** @param {HTMLElement} el @param {Person} p */
  function arrival(el, p) {
    const t = performance.now() - (arrivedAt.get(p.peer) ?? -1e9);
    if (t >= ARRIVE_MS) return;
    el.classList.add('arrive');
    el.style.setProperty('--since', `${-Math.round(t)}ms`);
  }

  function draw() {
    const people = now.snap?.players ?? [];
    // Those in voice who are in another room, or on the home page.
    const far = elsewhere();
    const away = (now.snap?.away ?? []).filter((a) => !far.some((p) => p.name === a.name));
    const key = [people, far].map(keyOf) + JSON.stringify([away, far.map((p) => p.room?.id)]);
    if (key === drawn) return;
    drawn = key;
    const dots = $('players');
    const who = $('who');
    dots.replaceChildren();
    who.replaceChildren();
    /** @type {Person[]} */
    const all = [...people, ...far.map((p) => ({ ...p, far: true }))];
    for (const p of all) {
      const d = badge(p.far && p.room ? 'a' : 'span', p);
      d.className = p.far ? 'dot away' : 'dot';
      if (!p.far) arrival(d, p);
      d.dataset.peer = String(p.peer);
      paint(d, p.color);
      d.textContent = initials(p.name);
      const where = !p.far ? voiceLabel(p) : p.room ? ` (in voice, in ${p.room.title})` : ' (in voice, not here)';
      const way = p.far && p.room; // a press goes there
      if (way) /** @type {HTMLAnchorElement} */ (d).href = `/r/${way.id}`;
      if (p.voice) { d.append(voiceMark('icon vmark', p.voice.muted)); d.title += where; }
      if (p.you || way) d.setAttribute('aria-label', d.title);
      dots.append(d);
      // Another player in voice: their name mutes them for you.
      let s;
      if (!p.you && p.voice) {
        s = document.createElement('button');
        s.type = 'button';
        s.dataset.mutePeer = p.voice.peer;
        const off = voice.mutedForMe(p.voice.peer);
        s.title = off ? `Unmute ${p.name} for you` : `Mute ${p.name} for you`;
        s.classList.toggle('for-me-muted', off);
        s.classList.toggle('away', !!p.far);
      } else {
        s = badge('span', p);
      }
      s.append(mark(p.color, p.peer), document.createTextNode(p.you ? `${p.name} (you)` : p.name));
      if (p.voice) s.append(voiceMark('icon', p.voice.muted));
      if (connecting(p)) {
        s.classList.add('connecting');
        s.title += ' (connecting…)';
      }
      who.append(s);
    }
    // Everyone who has been here and isn't now, faded, after those who are.
    for (const p of away) {
      const d = document.createElement('span');
      d.className = 'dot away';
      paint(d, p.color);
      d.textContent = initials(p.name);
      d.title = `${p.name} (not here)`;
      dots.append(d);
      const s = document.createElement('span');
      s.className = 'away';
      s.title = d.title;
      s.append(mark(p.color), document.createTextNode(p.name));
      who.append(s);
    }
    speaking();
  }

  // The lobby's crossword of who's here, and, for screen readers, the list.
  function seats() {
    const people = now.snap?.players ?? [];
    lobby.update(people);
    drawStart(people);
    const key = keyOf(people) + JSON.stringify(people.map((p) => p.ready));
    if (key === seatsDrawn) return;
    seatsDrawn = key;
    $('seats').replaceChildren(...people.map((p) => {
      const li = document.createElement('li');
      li.textContent = `${p.name}${p.you ? ' (you)' : ''}${people.length > 1 && p.ready ? ', ready' : ''}${voiceLabel(p)}`;
      return li;
    }));
    speaking();
  }

  // How many are ready, or how long till it starts, and the button: this player
  // is ready, then, once everyone is, start the puzzle. That's a press of its
  // own as there may be someone still to come. While it counts down, it stops it.
  /** @type {{ label: string, msg: ClientMessage | null, at: number }} */
  const act = { label: '', msg: null, at: -Infinity }; // what the button sends, if anything, and when that last changed
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let startTick;
  /** @param {SnapshotPlayer[]} people */
  function drawStart(people) {
    const alone = people.length < 2, mine = !!people.find((p) => p.you)?.ready;
    const count = $('seat-count'), startsIn = now.snap?.startsIn ?? null;
    clearTimeout(startTick);
    count.classList.toggle('counting', startsIn !== null);
    if (startsIn !== null) {
      const startsAt = now.clock.at + startsIn;
      const tick = () => {
        const left = Math.max(1, startsAt - performance.now()), n = Math.ceil(left / 1000);
        setText(count, `Starting in ${n}`);
        if (n > 1) startTick = setTimeout(tick, left - (n - 1) * 1000 + 5);
      };
      tick();
    } else setText(count, alone ? `${people.length} of ${MAX_PLAYERS}` : `${people.filter((p) => p.ready).length} of ${people.length} ready`);

    /** @type {[string, ClientMessage | null]} */
    const [label, msg] = startsIn !== null ? ['Wait', { t: 'wait' }]
      : alone || people.every((p) => p.ready) ? ['Start puzzle', { t: 'start' }]
      : mine ? ['Ready', null]
      : ['I’m ready', { t: 'ready' }];
    if (label === act.label) return;
    if (act.label) act.at = performance.now();
    Object.assign(act, { label, msg });
    const btn = $('start');
    btn.textContent = label;
    btn.classList.toggle('primary', !!msg && startsIn === null);
    btn.classList.toggle('done', !msg);
    // Not disabled, which would lose the keyboard's place on it.
    if (msg) btn.removeAttribute('aria-disabled');
    else btn.setAttribute('aria-disabled', 'true');
  }

  // Speaking lights change often, so they're toggled in place.
  function speaking() {
    // Where each player here is in the call. Anyone else marked is only in that.
    const heard = new Map((now.snap?.players ?? []).map((p) => [String(p.peer), () => (p.you ? voice.speaking() : !!p.voice && voice.speaking(p.voice.peer))]));
    for (const el of /** @type {NodeListOf<HTMLElement>} */ (body.querySelectorAll('[data-peer]'))) {
      const id = el.dataset.peer ?? '';
      el.classList.toggle('speaking', voice.on && (heard.get(id)?.() ?? voice.speaking(id)));
    }
    $('voice-btn').classList.toggle('live', voice.on && voice.speaking());
  }

  $('start').addEventListener('click', () => {
    if (act.msg && performance.now() - act.at > SETTLE_MS) onStart(act.msg);
  });
  // Another player's name in the list mutes them for you.
  $('who').addEventListener('click', (e) => {
    const b = /** @type {HTMLElement | null} */ (/** @type {Element} */ (e.target).closest('[data-mute-peer]'));
    if (b) voice.toggleMuteFor(b.dataset.mutePeer ?? '');
  });

  return {
    draw,
    seats,
    speaking,
    // Players who weren't in the last snapshot get an entrance.
    /** @param {SnapshotPlayer[] | undefined} had @param {SnapshotPlayer[]} has */
    note(had, has) {
      if (!had) return;
      const before = new Set(had.map((p) => p.peer));
      for (const p of has) if (!before.has(p.peer)) arrivedAt.set(p.peer, performance.now());
    },
  };
}
