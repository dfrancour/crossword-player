// The buttons for voice: the one in the top bar, which joins and then mutes,
// those over the chat, and the offer to come back to a call this page was in.

/**
 * @import { Find, Now } from './page.mjs'
 *
 * As much of voice as these work (voice.mjs), and of its call (call.mjs).
 * @typedef {object} Voice
 * @property {boolean} available
 * @property {boolean} on
 * @property {boolean} joining
 * @property {boolean} muted
 * @property {boolean} listenOnly
 * @property {(muted: boolean) => void} setMuted
 * @typedef {object} Call
 * @property {() => void} join
 * @property {() => void} leave
 * @property {() => 'tab' | 'lost' | null} offer
 * @property {() => void} decline
 */

/** @type {(el: HTMLElement, icon: string) => void} */
const setIcon = (el, icon) => { el.querySelector('use')?.setAttribute('href', icon); };
/** @type {(el: HTMLElement, q: string, text: string) => void} */
const setLabel = (el, q, text) => { /** @type {HTMLElement} */ (el.querySelector(q)).textContent = text; };

/**
 * @param {object} how
 * @param {Find} how.$
 * @param {Now} how.now
 * @param {Voice} how.voice
 * @param {Call} how.call
 * @param {() => void} how.onChat  listening only has nothing to mute: its button opens the chat, where Leave is
 */
export function createVoiceControls({ $, now, voice, call, onChat }) {
  const btn = /** @type {HTMLButtonElement} */ ($('voice-btn'));

  // Back in a room this browser was in voice in until its page went, or here
  // while another of its tabs is: one press brings voice here. It never comes by
  // itself: joining is always the player's own choice.
  let declined = false;
  function offerRejoin() {
    const offer = declined || !voice.available || !now.snap ? null : call.offer();
    if (offer) {
      setLabel($('rejoin'), ':first-child', offer === 'tab' ? 'You’re in voice in another tab.' : 'You were in voice.');
      setLabel($('rejoin-btn'), ':scope > :last-child', offer === 'tab' ? 'Use here' : 'Rejoin voice');
    }
    $('rejoin').hidden = !offer;
  }

  btn.addEventListener('click', () => {
    if (!voice.on) call.join();
    else if (voice.listenOnly) onChat();
    else voice.setMuted(!voice.muted);
  });
  $('voice-mute').addEventListener('click', () => voice.setMuted(!voice.muted));
  $('voice-leave').addEventListener('click', () => call.leave());
  $('rejoin-btn').addEventListener('click', () => call.join());
  $('rejoin-no').addEventListener('click', () => {
    if (call.offer() === 'lost') call.decline();
    declined = true;
    offerRejoin();
  });

  /** @type {string | null} */
  let drawn = null;
  return {
    // Mute buttons show the microphone as it is (slashed while muted) and say
    // what a press does; to a screen reader each is one Mute toggle, pressed
    // while muted. Returns whether anything was new: every snapshot comes
    // through here, and most leave the controls as they were.
    draw() {
      const { on, muted, listenOnly: listen, available, joining } = voice;
      const key = [on, muted, listen, available, joining, !!now.snap, !on && call.offer()].join();
      if (key === drawn) return false;
      drawn = key;
      // Without a TURN key (or local development) there's no voice to offer.
      // Someone already in voice keeps its controls, so they can still leave.
      const join = joining ? 'Joining…' : 'Join voice';
      btn.hidden = !available && !on;
      btn.disabled = joining;
      setIcon(btn, !on || listen ? '#i-headset' : muted ? '#i-mic-off' : '#i-mic');
      btn.title = !on ? join : listen ? 'Voice chat (listening only)' : muted ? 'Unmute' : 'Mute';
      setLabel(btn, '.label', !on ? join : listen ? 'Voice' : muted ? 'Unmute' : 'Mute');
      btn.setAttribute('aria-label', !on || listen ? btn.title : 'Mute');
      if (!on || listen) btn.removeAttribute('aria-pressed');
      else btn.setAttribute('aria-pressed', String(muted));
      btn.classList.toggle('off', on && muted);

      $('voice-bar').hidden = !on;
      const mute = $('voice-mute');
      mute.hidden = listen;
      setIcon(mute, muted ? '#i-mic-off' : '#i-mic');
      setLabel(mute, 'span', muted ? 'Unmute' : 'Mute');
      mute.setAttribute('aria-label', 'Mute');
      mute.setAttribute('aria-pressed', String(muted));
      offerRejoin();
      return true;
    },
  };
}
