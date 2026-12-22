// @ts-nocheck: not typed yet (tsconfig.client.json)
// Voice chat: a mesh of WebRTC connections between the people in a call, all
// through the TURN relay so nobody's address reaches anyone else. The call
// only passes connection setup along (core/call.mjs, docs/voice-chat.md).
//
// call.mjs hands this each snapshot and each `rtc` and `turn` message and gives
// it a way to send; this owns the microphone, the connections and the audio
// elements, and calls onChange when something on screen should change.

const GRACE_MS = 30_000;        // keep a connection this long after its peer drops out of voice
const VOICE_GAP_MS = 600;       // the call takes a join or leave at most every 500 ms
const ICE_GAP_MS = 250;         // candidates on their own go at most this often, per peer
const CONNECT_MS = 20_000;      // an offerer starts over if a connection hasn't come up by then
const TURN_WAIT_MS = 8000;
const LOAD_WAIT_MS = 10_000;    // for the noise suppression, before going without
const RENEW_BEFORE_MS = 30 * 60_000;
const LEVEL_MS = 200;
const SPEAKING_RMS = 0.02;      // audio level, 0..1, averaged over LEVEL_MS
const SPEAKING_HOLD_MS = 450;
const MAX_ICE = 20;             // per message, as the call allows
const UNAVAILABLE = 'Voice isn’t available right now.';
// Before it's sent, the microphone goes through a high-pass filter for rumble
// and bass through the floor; GTCRN, a small speech-enhancement network that
// removes noise (it runs at 48 kHz); a gate that turns it down between words;
// a compressor that makes speech louder and more even, since phones play
// calls quietly; and a limiter (docs/voice-chat.md).
const HIGH_PASS_HZ = 110;
const DENOISER = '@sapphi-red/web-noise-suppressor/gtcrn';
const GATE = 'voice-gate';
const DENOISE_RATE = 48000;
// Speech at -22 dBFS comes out about 5 dB louder; anything quiet about 11 dB
// louder (the compressor's own makeup gain), which the gate takes back between words.
const LEVELER = { threshold: -24, knee: 10, ratio: 4, attack: 0.003, release: 0.25 };
const LIMITER = { threshold: -3, knee: 0, ratio: 20, attack: 0.001, release: 0.1 };

const randomId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), (b) => b.toString(36).padStart(2, '0')).join('');

// send(msg) -> whether it went out; ready() -> Promise<bool>, whether it now
// can; onChange() redraws; askListenOnly() -> Promise<bool>;
// notice(text) says it on the page. The messages are in core/protocol.mjs.
/**
 * @import { CallClientMessage, CallServerMessage } from '../core/protocol.mjs'
 * @param {{ send: (msg: CallClientMessage) => boolean, ready: () => Promise<boolean>, onChange: () => void, askListenOnly: () => Promise<boolean>, notice: (text: string) => void }} host
 */
export function createVoice({ send, ready, onChange, askListenOnly, notice }) {
  let available = false;          // a room says voice is set up here (welcome)
  let on = false;                 // in voice, as this browser wants
  let confirmed = false;          // the call's latest snapshot shows this player in voice
  let joining = false;
  let attempt = 0;                // counts joins, so one that's called off knows
  let wantMuted = false;          // the player's own mute
  let arriveMuted = false;        // a join under way ends muted: see move
  let micMuted = false;           // the browser muted the microphone (e.g. iOS in the background)
  let stream = null;              // microphone, or null listening only
  let micChain = null;            // { nodes, out, track }: the microphone denoised and leveled, or null
  let worklets = null;            // Promise of { wasm, gate }: the model's bytes, or null if this browser can't run it, and whether the gate loaded
  let servers = null;             // { iceServers, policy, expiresAt }
  let snap = null;
  let me = null;                  // this player's peer id
  let resumeNext = false;         // the socket came back while in voice
  let lastVoiceSent = -Infinity;
  let voiceTimer = null;
  let soundBlocked = false;
  const peers = new Map();        // peer id -> connection state, below
  const mutedForMe = new Set();
  const speaking = new Set();     // peer ids, and 'me'
  const heardAt = new Map();      // peer id or 'me' -> last time over the threshold
  const turnWaiters = [];
  let audioCtx = null, analyser = null, levelTimer = null, renewTimer = null;

  const muted = () => wantMuted || micMuted || !stream;
  // What the others get: the denoised, leveled microphone while the AudioContext
  // runs (iOS suspends it, e.g. in the background), otherwise the microphone as it is.
  const track = () => {
    if (muted()) return null;
    if (micChain && audioCtx.state === 'running') return micChain.track;
    return stream.getAudioTracks()[0] ?? null;
  };
  const voicePlayers = () => (snap?.players ?? []).filter((p) => !p.you && p.voice);

  // ---------- joining and leaving ----------

  // Call from the click, so the browser lets the microphone and sound start.
  async function join() {
    if (on || joining) return;
    if (!available) { notice(UNAVAILABLE); return; }
    const n = ++attempt, off = () => n !== attempt;
    joining = true;
    arriveMuted = false;
    onChange();
    unlockAudio();
    let got = null;
    const mic = navigator.mediaDevices?.getUserMedia
      ? navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })
        // Called off while the browser was asking: never on, not for a moment.
        .then((s) => { got = s; if (off()) stop(s); }, () => {})
      : null;
    callOff = () => { stop(got); for (const w of [...turnWaiters]) w(null); };
    const [, relay, loaded] = await Promise.all([mic, ready().then((open) => (open ? requestTurn() : null)), loadWorklets(LOAD_WAIT_MS)]);
    if (off()) return;
    try {
      if (!relay) {
        stop(got);
        notice(UNAVAILABLE);
        return;
      }
      if (!got && !(await askListenOnly())) return;
      if (off()) return;
      servers = relay;
      stream = got;
      micChain = buildChain(stream, loaded);
      wantMuted = arriveMuted;
      micMuted = false;
      watchMic();
      on = true;
      sendVoice();
      update(snap);
      levelTimer ??= setInterval(levels, LEVEL_MS);
      renewTimer ??= setInterval(renew, 60_000);
    } finally {
      if (!off()) {
        joining = false;
        onChange();
      }
    }
  }

  // A join that hasn't finished never will, and the microphone goes off.
  let callOff = () => {};
  function cancel() {
    if (!joining) return;
    attempt++;
    joining = false;
    callOff();
    onChange();
  }

  function leave() {
    cancel();
    if (!on) return;
    on = false;
    teardown();
    sendVoice();
    onChange();
  }

  function teardown() {
    confirmed = false;
    for (const p of peers.values()) closePeer(p);
    closeChain();
    stop(stream);
    stream = null;
    analyser = null;
    clearInterval(levelTimer); levelTimer = null;
    clearInterval(renewTimer); renewTimer = null;
    speaking.clear();
    heardAt.clear();
  }

  function stop(s) {
    for (const t of s?.getTracks() ?? []) t.stop();
  }

  function setMuted(m) {
    if (!on || !stream) return;
    wantMuted = m;
    applyTrack();
  }

  function applyTrack() {
    sendTrack();
    sendVoice();
    onChange();
  }

  function sendTrack() {
    const t = track();
    for (const p of peers.values()) p.tx?.sender.replaceTrack(t).catch(() => {});
  }

  function watchMic() {
    const t = stream?.getAudioTracks()[0];
    if (!t) return;
    t.onmute = () => { micMuted = true; applyTrack(); };
    t.onunmute = () => { micMuted = false; applyTrack(); };
    // The microphone went away (unplugged, permission revoked): keep listening.
    t.onended = () => { closeChain(); stream = null; applyTrack(); notice('Your microphone stopped. You’re listening only.'); };
    // The light for yourself shows what the others hear.
    try {
      const a = audioCtx.createAnalyser();
      a.fftSize = 512;
      (micChain?.out ?? audioCtx.createMediaStreamSource(stream)).connect(a);
      analyser = a;
    } catch { /* no context, or a microphone at another sample rate (Firefox): no light for yourself */ }
  }

  // The denoiser and its model, and the gate, loaded once per page while the
  // join waits for the microphone. Each can fail on its own; without the
  // denoiser the microphone is still filtered, gated and leveled. Not there
  // within ms, they're for the next join.
  function loadWorklets(ms) {
    worklets ??= (async () => {
      if (audioCtx?.sampleRate !== DENOISE_RATE || !audioCtx.audioWorklet) return { wasm: null, gate: false };
      const [wasm, gate] = await Promise.all([loadDenoiser(), audioCtx.audioWorklet.addModule(new URL('gate-worklet.js', import.meta.url)).then(() => true, (e) => {
        console.warn('The microphone gate is off:', e);
        return false;
      })]);
      if (!wasm || !gate) worklets = null; // try again on the next join
      return { wasm, gate };
    })();
    return Promise.race([worklets, new Promise((r) => { setTimeout(r, ms, { wasm: null, gate: false }); })]);
  }

  async function loadDenoiser() {
    try {
      const [wasm] = await Promise.all([
        fetch(new URL('gtcrn.wasm', import.meta.url)).then((r) => {
          if (!r.ok) throw new Error(`gtcrn.wasm: ${r.status}`);
          return r.arrayBuffer();
        }),
        audioCtx.audioWorklet.addModule(new URL('gtcrn-worklet.js', import.meta.url)),
      ]);
      // The worklet sends silence if it can't compile the model, without
      // saying so, so check here that this browser can.
      await WebAssembly.compile(wasm);
      return wasm;
    } catch (e) {
      console.warn('Noise suppression is off:', e);
      return null;
    }
  }

  // Microphone -> high-pass -> denoiser and gate (whichever loaded) ->
  // leveler -> limiter -> a new track, in mono.
  function buildChain(s, { wasm, gate } = {}) {
    if (!s || !audioCtx) return null;
    try {
      const mono = { channelCount: 1, channelCountMode: 'explicit' };
      const nodes = [
        audioCtx.createMediaStreamSource(s),
        // Two second-order sections: a fourth-order Butterworth, 24 dB an octave.
        new BiquadFilterNode(audioCtx, { ...mono, type: 'highpass', frequency: HIGH_PASS_HZ, Q: 0.541 }),
        new BiquadFilterNode(audioCtx, { ...mono, type: 'highpass', frequency: HIGH_PASS_HZ, Q: 1.307 }),
      ];
      if (wasm) {
        nodes.push(new AudioWorkletNode(audioCtx, DENOISER, {
          ...mono, outputChannelCount: [1], processorOptions: { maxChannels: 1, wasmBinary: wasm },
        }));
      }
      if (gate) nodes.push(new AudioWorkletNode(audioCtx, GATE, { ...mono, outputChannelCount: [1] }));
      nodes.push(
        new DynamicsCompressorNode(audioCtx, { ...LEVELER, ...mono }),
        new DynamicsCompressorNode(audioCtx, LIMITER),
      );
      const dest = audioCtx.createMediaStreamDestination();
      dest.channelCount = 1;
      nodes.reduce((a, b) => a.connect(b)).connect(dest);
      return { nodes, out: nodes.at(-1), track: dest.stream.getAudioTracks()[0] };
    } catch (e) {
      console.warn('Microphone processing is off:', e);
      return null;
    }
  }

  function closeChain() {
    if (!micChain) return;
    for (const n of micChain.nodes) {
      n.disconnect();
      if (n instanceof AudioWorkletNode) n.port.postMessage('destroy');
    }
    micChain.track.stop();
    micChain = null;
  }

  // An AudioContext resumed in the click processes and measures this player's
  // microphone; starting it there is also what lets later sound play on some
  // browsers. When it stops running, the others get the microphone as it is.
  function unlockAudio() {
    try {
      if (!audioCtx) {
        audioCtx = new AudioContext({ sampleRate: DENOISE_RATE });
        audioCtx.onstatechange = () => { if (on && micChain) sendTrack(); };
      }
      audioCtx.resume().catch(() => {});
    } catch { /* no Web Audio: no speaking light for yourself */ }
  }

  // ---------- the call ----------

  // At most one join or leave per VOICE_GAP_MS, and again whenever a snapshot
  // shows the call has something else.
  function sendVoice() {
    clearTimeout(voiceTimer);
    const wait = lastVoiceSent + VOICE_GAP_MS - Date.now();
    if (wait > 0) { voiceTimer = setTimeout(sendVoice, wait); return; }
    const msg = { t: 'voice', on, muted: muted() };
    if (on && resumeNext) msg.resume = true;
    if (!send(msg)) return; // goes again when the socket opens
    resumeNext = false;
    lastVoiceSent = Date.now();
  }

  function requestTurn() {
    return new Promise((resolve) => {
      const timer = setTimeout(() => done(null), TURN_WAIT_MS);
      const done = (v) => { clearTimeout(timer); turnWaiters.splice(turnWaiters.indexOf(done), 1); resolve(v); };
      turnWaiters.push(done);
      if (!send({ t: 'turn' })) done(null);
    });
  }

  // The call says how long the credentials last; the deadline goes on this
  // browser's clock, which may not agree with the server's.
  /** @param {Extract<CallServerMessage, { t: 'turn' }>} msg */
  function onTurn(msg) {
    const v = msg.error || !Array.isArray(msg.iceServers) ? null : {
      iceServers: msg.iceServers,
      expiresAt: Number.isFinite(msg.expiresIn) ? Date.now() + msg.expiresIn : null,
      policy: msg.policy === 'all' ? 'all' : 'relay',
    };
    for (const w of [...turnWaiters]) w(v);
  }

  // Fresh credentials before the old ones run out. Cloudflare drops a relay
  // allocation soon after its credentials expire, so each offerer restarts ICE
  // to make a new one; the answerer gathers again when the restart offer comes.
  async function renew() {
    if (!on || !servers?.expiresAt || servers.expiresAt - Date.now() > RENEW_BEFORE_MS) return;
    const next = await requestTurn();
    if (!next || !on) return;
    servers = next;
    for (const p of peers.values()) {
      try {
        p.pc.setConfiguration({ ...p.pc.getConfiguration(), iceServers: next.iceServers });
        if (p.offerer) p.pc.restartIce();
      } catch { /* the next restart picks it up */ }
    }
  }

  const canConnect = () => on && me && servers && (!servers.expiresAt || servers.expiresAt > Date.now());

  /** @param {Extract<CallServerMessage, { t: 'call' }>} s */
  function update(s) {
    snap = s;
    if (!s) return;
    me = s.players.find((p) => p.you)?.peer ?? me;
    const mine = s.players.find((p) => p.you)?.voice ?? null;
    // The call disagrees (a refused join, a lost message): say it again.
    if (!joining && (on !== !!mine || (on && mine.muted !== muted()))) sendVoice();
    // Setup held back until now can go: the call relays it only from someone in it.
    const was = confirmed;
    confirmed = on && !!mine;
    if (confirmed && !was) for (const p of peers.values()) flush(p);
    if (!on) { onChange(); return; }
    const now = Date.now();
    const inVoice = new Set(voicePlayers().map((p) => p.peer));
    for (const id of inVoice) {
      const p = peers.get(id);
      if (p) p.goneAt = null;
      else if (canConnect()) start(id, null);
    }
    for (const p of peers.values()) if (!inVoice.has(p.id)) p.goneAt ??= now;
    sweep(now);
    onChange();
  }

  function sweep(now) {
    for (const p of peers.values()) if (p.goneAt && now - p.goneAt > GRACE_MS) closePeer(p);
  }

  // The socket came back: the connections never noticed, so just tell the call again.
  function reconnected() {
    if (turnWaiters.length) send({ t: 'turn' }); // asked on the last socket
    if (!on) return;
    confirmed = false; // a new socket isn't in voice until the call says so
    resumeNext = true;
    lastVoiceSent = -Infinity;
    sendVoice();
  }

  // To another call, whose socket opens next: the microphone stays, muted until
  // the player says otherwise, since these are other people. A join under way
  // finishes there, muted too unless it's for the room it was pressed in.
  function move({ asked = false } = {}) {
    for (const p of peers.values()) closePeer(p);
    snap = me = null;
    confirmed = false;
    lastVoiceSent = -Infinity;
    speaking.clear();
    heardAt.clear();
    if (on) wantMuted = true;
    else arriveMuted = !asked;
  }

  // Another tab took over, or the room was deleted: voice ends here and doesn't
  // come back on its own.
  function replaced() {
    cancel();
    if (!on) return;
    on = false;
    teardown();
    onChange();
  }

  // ---------- connections ----------

  // Of each pair, the higher peer id makes every offer; the other only answers.
  function start(id, rcid) {
    const offerer = me > id;
    const pc = new RTCPeerConnection({
      iceServers: servers.iceServers,
      iceTransportPolicy: servers.policy === 'all' ? 'all' : 'relay',
    });
    const audio = document.createElement('audio');
    audio.autoplay = true;
    audio.muted = mutedForMe.has(id);
    document.documentElement.append(audio); // out of the body, which can change (visit.mjs)
    const p = {
      id, pc, offerer, audio, cid: randomId(), rcid,
      tx: null, described: false, hello: false, desc: null, ice: [], flushTimer: null, lastFlush: -Infinity,
      chain: Promise.resolve(), goneAt: null, connectTimer: null, closed: false,
    };
    peers.set(id, p);

    pc.onicecandidate = (e) => {
      const c = e.candidate?.toJSON();
      if (!c?.candidate || c.candidate.length > 512) return;
      p.ice.push(c);
      if (p.described) scheduleFlush(p);
    };
    pc.ontrack = (e) => {
      audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      play(audio);
    };
    pc.onconnectionstatechange = () => {
      if (p.closed) return;
      const st = pc.connectionState;
      if (st === 'connected') clearTimeout(p.connectTimer);
      if (st === 'failed' && offerer) { pc.restartIce(); watchConnect(p); }
      onChange();
    };
    if (offerer) {
      p.tx = pc.addTransceiver('audio', { direction: 'sendrecv' });
      p.tx.sender.replaceTrack(track()).catch(() => {});
      pc.onnegotiationneeded = () => {
        p.chain = p.chain.then(async () => {
          if (p.closed) return;
          await pc.setLocalDescription();
          describe(p);
        }).catch(() => {});
      };
      watchConnect(p);
    } else {
      p.hello = true; // tells the offerer which connection to offer to
      flush(p);
    }
    return p;
  }

  // Messages lost while a socket was down can leave a connection half set up.
  function watchConnect(p) {
    clearTimeout(p.connectTimer);
    p.connectTimer = setTimeout(() => {
      if (p.closed || p.pc.connectionState === 'connected') return;
      closePeer(p);
      if (canConnect() && voicePlayers().some((v) => v.peer === p.id)) start(p.id, null);
    }, CONNECT_MS);
  }

  function closePeer(p) {
    p.closed = true;
    clearTimeout(p.flushTimer);
    clearTimeout(p.connectTimer);
    try { p.pc.close(); } catch { /* already closed */ }
    p.audio.srcObject = null;
    p.audio.remove();
    if (peers.get(p.id) === p) peers.delete(p.id);
    speaking.delete(p.id);
    heardAt.delete(p.id);
  }

  // A description goes out at once with any queued candidates; candidates on
  // their own wait so a connection sends a few messages, not dozens.
  function describe(p) {
    const { type, sdp } = p.pc.localDescription;
    p.described = true;
    p.desc = { type, sdp };
    flush(p);
  }

  function scheduleFlush(p) {
    if (p.flushTimer || p.closed) return;
    p.flushTimer = setTimeout(() => {
      p.flushTimer = null;
      if (!p.closed && p.ice.length) flush(p);
    }, Math.max(0, p.lastFlush + ICE_GAP_MS - Date.now()));
  }

  // Sends what's waiting for this peer. Nothing goes until the call shows this
  // player in it, since it would drop it, and nothing is lost while the socket
  // is down: it all goes once the call has this player back.
  function flush(p) {
    if (p.closed || !confirmed) return;
    const msg = { t: 'rtc', to: p.id, cid: p.cid, rcid: p.rcid };
    if (p.desc) msg.sdp = p.desc;
    const ice = p.described ? p.ice.slice(0, MAX_ICE) : [];
    if (ice.length) msg.ice = ice;
    if (!p.hello && !p.desc && !ice.length) return;
    if (!send(msg)) return;
    p.hello = false;
    p.desc = null;
    p.ice.splice(0, ice.length);
    p.lastFlush = Date.now();
    if (p.ice.length) scheduleFlush(p);
  }

  /** @param {Extract<CallServerMessage, { t: 'rtc' }>} msg */
  function onRtc(msg) {
    if (!on || typeof msg.from !== 'string' || typeof msg.cid !== 'string') return;
    let p = peers.get(msg.from);
    // Meant for a connection this browser no longer has.
    if (msg.rcid && msg.rcid !== p?.cid) return;
    // They started over with a new connection: so does this side.
    if (p && p.rcid && p.rcid !== msg.cid) {
      closePeer(p);
      p = null;
    }
    if (!p) {
      if (!canConnect()) return;
      p = start(msg.from, msg.cid);
    }
    p.rcid ??= msg.cid;
    const peer = p;
    peer.chain = peer.chain.then(() => handle(peer, msg)).catch(() => {});
  }

  async function handle(p, msg) {
    if (p.closed) return;
    const { pc } = p;
    if (msg.sdp?.type === 'offer' && !p.offerer) {
      await pc.setRemoteDescription(msg.sdp);
      if (!p.tx) {
        p.tx = pc.getTransceivers()[0] ?? null;
        if (p.tx) {
          p.tx.direction = 'sendrecv';
          await p.tx.sender.replaceTrack(track());
        }
      }
      await pc.setLocalDescription();
      describe(p);
    } else if (msg.sdp?.type === 'answer' && p.offerer && pc.signalingState === 'have-local-offer') {
      await pc.setRemoteDescription(msg.sdp);
    }
    for (const c of msg.ice ?? []) {
      if (!pc.remoteDescription) break;
      await pc.addIceCandidate(c).catch(() => {});
    }
  }

  // ---------- audio ----------

  function play(audio) {
    audio.play().catch((e) => {
      if (e?.name !== 'NotAllowedError' || soundBlocked) return;
      soundBlocked = true;
      notice('Tap anywhere to hear voice chat.');
      document.addEventListener('pointerdown', unblock, { once: true, capture: true });
      onChange();
    });
  }

  function unblock() {
    soundBlocked = false;
    unlockAudio();
    for (const p of peers.values()) if (p.audio.srcObject) play(p.audio);
    onChange();
  }

  function toggleMuteFor(id) {
    if (mutedForMe.has(id)) mutedForMe.delete(id);
    else mutedForMe.add(id);
    const p = peers.get(id);
    if (p) p.audio.muted = mutedForMe.has(id);
    onChange();
  }

  // Who's talking: other players' levels from their receivers' stats (the
  // energy received since the last look; getSynchronizationSources() reads 0
  // in Chrome), this player's own from the microphone. Nothing goes over the network.
  const buf = new Float32Array(512);
  let measuring = false;
  async function levels() {
    if (measuring) return;
    measuring = true;
    try {
      sweep(Date.now());
      await Promise.all([...peers.values()].map(async (p) => {
        if (!p.tx || mutedForMe.has(p.id)) return;
        let energy = null, duration = null;
        (await p.tx.receiver.getStats()).forEach((r) => {
          if (r.type === 'inbound-rtp') { energy = r.totalAudioEnergy; duration = r.totalSamplesDuration; }
        });
        const last = p.energy;
        p.energy = { energy, duration };
        if (!last || energy == null || duration <= last.duration) return;
        if (Math.sqrt((energy - last.energy) / (duration - last.duration)) > SPEAKING_RMS) heardAt.set(p.id, Date.now());
      }).map((x) => x.catch(() => {})));
    } finally {
      measuring = false;
    }
    const now = Date.now();
    if (analyser && !muted()) {
      analyser.getFloatTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += v * v;
      if (Math.sqrt(sum / buf.length) > SPEAKING_RMS) heardAt.set('me', now);
    }
    let changed = false;
    for (const id of new Set([...speaking, ...heardAt.keys()])) {
      const is = now - (heardAt.get(id) ?? -Infinity) < SPEAKING_HOLD_MS && (id !== 'me' || !muted());
      if (is !== speaking.has(id)) {
        changed = true;
        if (is) speaking.add(id); else speaking.delete(id);
      }
    }
    if (changed) onChange();
  }

  function setAvailable(v) {
    available = !!v;
    onChange();
  }

  return {
    join, leave, setMuted, toggleMuteFor, update, reconnected, move, replaced, onRtc, onTurn, setAvailable,
    get available() { return available; },
    get on() { return on; },
    get joining() { return joining; },
    get muted() { return muted(); },
    get listenOnly() { return on && !stream; },
    get soundBlocked() { return soundBlocked; },
    speaking: (id) => speaking.has(id ?? 'me'),
    mutedForMe: (id) => mutedForMe.has(id),
    // Whether audio with this peer is flowing, as far as this browser can tell.
    linked: (id) => peers.get(id)?.pc.connectionState === 'connected',
  };
}
