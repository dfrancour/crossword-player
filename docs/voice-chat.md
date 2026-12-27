# Voice chat: design

Players can talk while they solve, and go on talking from one puzzle to the next. Voice is opt-in per player, peer to peer, always relayed so no player's IP address reaches another, and stays within free tiers. Text chat stays as it is; voice sits beside it.

## Goals

- **Opt-in, every time.** No microphone, no peer connections and no network address leaves the browser until the player presses Join voice. A reload doesn't rejoin by itself (it offers a one-press Rejoin); a reconnect does, and so does going to another of the site's pages.
- **Voice belongs to the room, and goes on with the people.** In a room there's one call, and it's theirs. People who solve several puzzles in a row join once.
- **The browsers do the work.** Capture, noise suppression, encoding, echo cancellation and mixing run in the players' browsers. Audio never passes through the Worker or a Durable Object.
- **Free tier.** No new paid service. The call's Durable Object relays a few hundred small setup messages; the TURN relay fits comfortably in Cloudflare's free 1,000 GB a month.
- **Nobody's IP address is shown to other players.** Every connection goes through the TURN relay. There's no direct mode.
- **Text chat is unchanged** and remains the way to talk for anyone not in voice.

Not goals: video, screen sharing, more than `MAX_PLAYERS` (8) people, recording, push-to-talk, direct (non-relayed) connections.

## Architecture

A full mesh of WebRTC connections between the players in a call, with the call's own Durable Object as the signaling channel and Cloudflare TURN carrying the audio.

```
 browser A ──── WebSocket ────┐                ┌──── WebSocket ──── browser B
     │                        └── CallObject ──┘                        │
     │            relays offers, answers, candidates (rtc)              │
     │                                                                  │
     └──────── DTLS-SRTP audio, through Cloudflare TURN ────────────────┘
```

- Each pair of voice players has one `RTCPeerConnection`. With 8 players that's at most 7 per browser and 28 in the room.
- Each browser sends its microphone to each peer. Opus at ~32 kbps plus packet headers (RTP, SRTP, UDP, IP, TURN framing at 50 packets a second) is about 50 kbps a stream: at most 7 × 50 ≈ 350 kbps up, the same down. Any home or mobile connection handles that; it would not for video.
- Every connection uses `iceTransportPolicy: 'relay'`: the browser offers only TURN addresses, so the other players see a Cloudflare address, never yours. TURN over TCP and TLS on 443 also gets through networks that block UDP.

### Voice is the room's

Everyone in voice in a room is in one call: whoever you see in voice, you hear, and Join voice joins them. What outlasts the room is the connection, so that a group can go on to the next puzzle, or one of them to the home page, without a break. Each room names a call (`call` in its snapshot, 128 random bits). A browser in voice has two WebSockets: the room's (`/ws`), which changes with the page, and the call's (`/call`), which goes on.

- **A room's call** (`voiceCall` in `core/room.mjs`) is the one the people in voice there are in. While nobody is, it's the room's own, which it was opened with: the call of whoever opened it, if they were in one. So someone who comes from a call to a room where nobody's talking brings it along, and takes it with them when they go. Once nobody has been in voice in a room for three hours, it gets a new one of its own as someone next comes in: rooms opened from one call share it, and by then they may be different people's.
- **Coming to a room whose people are in another call** moves you into theirs and out of yours, whose people hear that you left. You arrive muted, since these are other people. The room won't show you in voice until you've moved (`setVoice`). Back in a room you were in before, or one opened from your own call, you're in your own again, muted, even if nobody's there: others' voice doesn't come home with you.
- **Going on together.** Someone in voice opens another puzzle, from the home page, the archive or a file, and its room has the same call. As they come to it (each page tells the call which room it's in, `at`), the rooms the others in the call are in say so in their chats, or with no others, the room they've come from: "Ann opened Saturday", with the title a link. So it's in the top bar for a few seconds, where a press goes there, and stays for whoever missed it, isn't in voice or comes later. For anyone in voice on the home page, the bar leads there. Nobody is pulled along, and they all go on hearing each other meanwhile. The room is news once, only to the call it was opened from, and only when whoever opened it, the first to come in, is there (`news`). A room opened by nobody in a call, such as one a program uploaded a puzzle to, is its first player's in the same way: when they come to it by its link in voice, or bring voice to it, their friends hear of it and it takes up their call. That's only until they first leave or someone else comes in, since after that it may be other people's. If two people open one each at the same time, only the first of them hears of the other's, so that they don't swap.
- **Going to a room someone has been in already** is said to nobody: it may be other people's, and a look isn't an invitation. Those in voice do see which room each of them is in, and a press on someone's badge goes there. Someone on the home page is still in their last one as far as the call knows, so its people have the link to that until they go into another or leave voice.
- **Stepping out.** On the home page and the archive a bar has the room's name and who's in voice, which lead back to it (or to the puzzle someone has just opened, or to where the others are if they've all gone from it), and Mute and Leave voice. So do the page for a room that has gone, and a room that's slow to come up. To the others, someone who has stepped out is a faded badge, "in voice, not here". Badges have the colors of the room that's up, or was last. Someone who hasn't been seen in voice there is gray: a color is one player's only within a room.
- **One tab at a time.** Joining in a second tab ends voice in the first. A room opened in a second tab says so, and offers to bring voice there; Join voice does the same. In one call, the others aren't told of either.
- **Alone for 30 minutes**, voice ends by itself, so that no microphone stays on in an empty call for someone to find later. Without a connection to the call counts as alone. The top bar says "Voice ended.", or on another page the bar does for a few seconds, before it goes.

A call that nobody is in is nothing: it stores no list of people and no history.

### Rejected

- **The room as the signaling channel**, as it was at first. Leaving a room, for the next puzzle or the home page, ended voice for that player.
- **A call apart from rooms**, which you'd keep wherever you went, even beside people talking in another. It needed no moving, but two people could see each other in voice in one room and not hear each other.
- **Rejoining by itself on each page.** The microphone and sound would have to start without a press, which Safari refuses, and there'd be half a second or more of silence each time.

- **Relaying audio through the Durable Object.** Opus sends 50 frames a second per speaker. Four people talking is ~200 incoming messages a second, or ~10 billed requests a second at the 20:1 WebSocket ratio, so one room spends the free 100,000 requests a day in under three hours, and the object never hibernates. TCP also adds jitter. Workers can't speak WebRTC or UDP, so there's no cheaper way to relay.
- **Cloudflare Realtime SFU.** Each browser would send one stream to Cloudflare and receive the others back. It's free up to 1,000 GB a month and is the right step if video or bigger rooms ever come, but it needs server-side session and track management in the Worker and an API secret. Mesh is simpler at 8 people.
- **Hosted SDKs (LiveKit, Daily, Agora).** Another vendor, account and script origin for nothing mesh can't do here.
- **A Direct option (STUN, no relay).** Cloudflare's TURN servers are anycast and near the players, so a direct path saves little delay. Offering it would add a setting, a warning, a second connection path to test, and the case where you can see someone's address but they can't see yours. Add it only if someone asks.

## Protocol

These go over the call's WebSocket, `/call?call=&room=&capability=&player=&name=`, unless they say otherwise. `core/protocol.mjs` has them all. The room first sends that player a 192-bit opaque capability, stored by the named call with the room, player and a 15-minute expiry. A page connects when its player presses Join voice, and closes the socket with code 4001 when they press Leave voice, so the others are told; any other close is a drop, and they aren't.

The call replaces the capability after accepting it and every five minutes while the socket stays open. That lets a legitimate connection reconnect or carry its call into a new room without turning a call id into authority. A capability for another call, room, player, or an expired grant is refused before the call accepts the socket. The room also asks the call to confirm the player's server-issued peer before accepting a claim that the player moved there from another call.

### Peer ids

Peers need an address to send setup messages to. The player id can't be it: it's the credential that opens a socket as that player (`/ws?player=`), so it must never reach other browsers.

A peer id is the first 72 bits of a SHA-256 of the call's Durable Object id and the identity, so it needs no storing, says nothing about who the player is, and differs from call to call. Because it's per identity rather than per socket, a player whose socket reconnects keeps the same peer id, and the other browsers keep the audio they already have.

### Connection ids

A peer id says who; it doesn't say which of their connections. The same player can come back with a new `RTCPeerConnection` under the same peer id:

- they reload and press Join again;
- they join from another tab, which closes the old one's connection (`4009`);
- their socket is down longer than the others' grace period (below), so the others close their connections while theirs stays open.

An offer for a new connection, arriving on an old one, fails: browsers don't let the DTLS fingerprint change in a renegotiation. So each browser gives every `RTCPeerConnection` it makes a random connection id, `cid`, and every `rtc` message carries the sender's `cid` and the `cid` it believes it's talking to (`rcid`, or null if it doesn't know yet). For a message from peer P, the receiver:

1. drops it if `rcid` is set and isn't its own connection's `cid` for P (it was meant for a connection that no longer exists);
2. replaces its connection to P with a new one if it knows P's `cid` and this one is different (P started over);
3. otherwise, records P's `cid` if it didn't know it, and handles the message.

A browser that makes a connection for a peer it sees in voice sends a message as soon as the call shows it in voice too (below), with `rcid` null: an offer, or a bare hello (no `sdp`, no `ice`) if it isn't the side that offers. A browser that replaces its connection because of rule 2 sends its hello or offer with `rcid` set to the new remote `cid`. Messages from one browser arrive in order, and a browser stops sending for a connection when it closes it, so an old `cid` never follows a new one.

### Who offers

Of each pair, the browser with the higher peer id makes every offer, and the other only answers. Nothing else needs renegotiating (mute and leave use `replaceTrack`, below), so the two sides never offer at once and there's no need for perfect negotiation's rollback.

- The offerer adds one audio transceiver (`sendrecv`, with the microphone track, or no track while muted or listening only) and sends the offer.
- The answerer sets the offer, finds the transceiver it created, gives it the microphone track (or none) and `sendrecv`, and answers.
- If the connection's state goes to `failed`, the offerer restarts ICE (`restartIce()`), which makes a new offer on the same connection.

### Snapshot

The call sends everyone in it who's there, whenever that changes:

```
{ t: 'call', players: [{ name, you, peer: "k3J9xQ2mT0a9", voice: { muted: bool }, room: { id, title, color } }] }
```

From connecting until you're in, there's only your own entry, with `voice` null: nobody looks in without being seen. `room` is the one they're in, or were last, as their page said with `{ t: 'at', room }`; `color` is theirs there.

In the room's `state` snapshot, `call` is the room's call (above), and each player has `voice: null | { muted, peer }`, as their browser told it.

### Client → server

```
{ t: 'voice', on: bool, muted: bool, resume?: bool }
```

Joins, leaves or mutes. The call keeps it on the connection and sends a snapshot. Joining or leaving also broadcasts `{ t: 'event', kind: 'voice', name, on }`, shown in the top bar like a rename. A client that was in voice sends `resume: true` when its socket reconnects, and the call doesn't announce that, but only if it saw that player's previous socket go while in voice in the last 60 seconds; otherwise `resume` is ignored and the join is announced, so nobody joins unannounced. (A call that hibernated in between has forgotten, and announces it.) Nor does it announce a player who takes over from another of their tabs that was in voice.

On the room's socket there's another `voice` message, `{ t: 'voice', on, muted?, call?, peer?, say? }`, which tells the room what to show. `say` is set when Join or Leave was just pressed, so that people in the room who aren't in the call see it in the top bar.

Joining or leaving is accepted at most every 500 ms per connection, because each one makes every other voice player set up or tear down a connection. One that comes too soon isn't applied; the sender gets a snapshot, which shows its real state. The client throttles itself to the same gap, keeps the state the player asked for, and sends it again whenever a snapshot disagrees, so a well-behaved client never hits the limit and never ends up out of step. Mute changes aren't limited: they only change a snapshot.

```
{ t: 'rtc', to: peerId, cid, rcid?, sdp?: { type: 'offer' | 'answer', sdp }, ice?: [candidate, ...] }
```

Session descriptions and connection candidates for one peer. The call forwards it only if **both** the sender and the target are in voice, and drops it otherwise. So a client holds its `rtc` messages until a snapshot shows it in voice: after Join, after a reconnect, and while a join is waiting out the 500 ms gap. It also keeps them while its socket is down, and sends them once the call has it back. Limits: the whole message ≤ 16 KB; `cid` and `rcid` up to 16 URL-safe characters; `ice` ≤ 20 entries, each `RTCIceCandidateInit` with a `candidate` string ≤ 512 characters. The call checks shapes and sizes but doesn't parse SDP.

```
{ t: 'turn' }
```

Asks for relay credentials (below). Only a connection admitted with a room-issued capability may ask; the authorization is checked again at this operation, and requests are limited to one a second per connection.

```
{ t: 'auth' }
```

Renews the short-lived capability on an already authorized connection. The server answers with `{ t: 'auth', call, room, capability, expiresIn }`. The room socket similarly answers `{ t: 'callAuth' }` with `{ t: 'callAuth', call, room, capability, expiresIn }` for one of that room's players.

### Server → client

```
{ t: 'rtc', from: peerId, cid, rcid, sdp?, ice? }
```

The call sets `from` from the sender's connection; whatever the client wrote there is ignored.

```
{ t: 'turn', iceServers: [...], expiresIn, policy: 'relay' }   // or
{ t: 'turn', error: 'Voice isn’t available right now.' }
```

`expiresIn` is milliseconds from now, not a time, so a browser whose clock is wrong still renews in time. `policy` is always `'relay'` in production. Only local development sets `'all'` (below). A request that comes within a second of the last one gets the error.

```
{ t: 'welcome', name, color, voice: bool }   // the room's socket
```

`voice` says whether the site has voice set up (the TURN secrets, or local development). Without it the page shows no voice controls, and never asks for the microphone.

### Staying under the flood limit

Each connection may send 60 messages a second before it's closed (`PER_SECOND` in `worker/call-object.mjs`). The client batches: each peer has an outgoing queue; a description goes out at once with whatever candidates are queued, and candidates on their own go at most every 250 ms. With relay only, a browser finds just a few candidates per connection (one per TURN transport), so joining a full room is a few dozen messages over a second or two. The flood limit stays as it is.

### Cost

Setting up one pair takes 3–6 messages. Everyone joining a full room is about 28 × 6 ≈ 170 messages, roughly 9 billed requests. Mute, unmute and speaking indicators send no `rtc` messages at all. A page in a call also sends a keep-alive every 20 seconds, which the platform answers without waking the object.

## Server changes

- `core/call.mjs`: who's in a call, and the checks above. It gets relay credentials from a `turn()` function its host supplies, so it has no network code and the tests can fake it.
- `worker/call-object.mjs`: a Durable Object per call. It stores short-lived room/player capability grants, validates them before accepting sockets, and keeps authorization with hibernating sockets. An alarm closes sockets that have gone quiet and removes expired grants.
- `worker/call-capability.mjs`: capability length, lifetime, generation and exact room/expiry matching.
- `worker/turn.mjs`: asks Cloudflare for credentials (below).
- `core/room.mjs`: `voiceCall`, `setVoice`, `opened` (the message that someone has opened another room) and `news` (whether a room is one to say that of). A room from before calls is given one as it wakes.
- `worker/index.mjs`: `/call`; validated call capabilities on requests that open a room; the `Permissions-Policy` header.

Tested in `test/call.test.mjs`, `test/call-capability.test.mjs`, `test/room.test.mjs` and `test/worker-call.test.mjs`.

## Client

- `client/voice.mjs` has the microphone, the peer connections and the audio elements. It knows nothing of pages or rooms.
- `client/call.mjs` has the browser's one call: its socket, joining and leaving, what the room is told, who has gone where, and the bar on pages that aren't rooms.
- `client/visit.mjs` goes from page to page without ending the document (below).

### Joining

1. Press Join voice, in the top bar.
2. In the same click: call `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`, unlock audio playback (resume an `AudioContext` and start a silent `<audio>`), send `{ t: 'turn' }`, and start loading the noise suppression (below). Doing these straight from the click, rather than after waiting for the server, keeps Safari treating them as the player's own action.
3. If the browser refuses the microphone, offer Listen only: join with `muted: true` and no microphone track. A listener still connects to the other voice players through the relay.
4. Wait for the credentials. If they don't come, or come with an error, say voice is unavailable right now, stop the microphone, and stay out of voice.
5. Send `{ t: 'voice', on: true, muted }`.

### Connections

On each snapshot, `voice.mjs` compares the voice players with its connections:

- **A peer in voice with no connection:** create an `RTCPeerConnection` with the relay credentials and `iceTransportPolicy: 'relay'`, and send the offer or hello.
- **A connection whose peer is no longer in voice:** keep it for 30 seconds, then close it. A player whose socket drops and reconnects shows as out of voice for a while (the client's retry delay grows to 10 seconds), and the grace period stops that from tearing down audio that's still flowing. If the gap is longer, connection ids sort it out when they come back.

Neither WebSocket reconnecting touches the peer connections; audio keeps flowing. On reconnect to the call the client sends its `voice` state again with `resume: true`. A `4009` close (the player joined this call from another tab) leaves voice entirely: the microphone track stops and every connection closes. Opening the same room in another tab takes the room there, and ends voice in the first; the new one offers it back.

### Calling off a join

Until it's done, a join can be called off: by another tab, by the room going, by leaving the page with a question of ours up, or by Leave voice in the bar on another page, which says Joining… meanwhile. The microphone then goes off, or if the browser is still asking for it, never comes on. If the room's call changes meanwhile, the join goes on in the new one; so it does in another room whose people are talking, but muted. The noise suppression has 10 seconds to load, and then the join goes on without it.

### Going to another page

A call lives in the document it was joined in: a page load ends it. So while a player is in a call, and only then, the site's own pages are put up in the same document (`client/visit.mjs`). Links, Back, Forward and opening a puzzle all go this way; without a call each page loads as it always did.

- Each page's script exports `show(signal)` and ends with `begin(show)`. `signal` aborts as the page is left, and takes with it what isn't in the page's body: listeners on the window, timers, the room's socket.
- The next page's body takes the last one's place, with the same transition as between documents. The `<audio>` elements hang from `<html>`, and the call's bar is carried over, with the focus if it's there, so neither is touched.
- **A slow server** isn't waited for: a room comes up at once from the page that was loaded on joining, and asks for the puzzle as ever. The home page and the archive, which come with the day's puzzles in them, are given a second to load as they are now.
- **Back.** Whatever came before the page in the tab's history is another document, so Back would end the call. Joining therefore puts the home page under the room in the history, in this document.
- **A deploy during a call.** Joining loads every page and its modules at once, so those shown later are of the same version as the one that's open.

### Losing the page

Reload, closing the tab, and links out of the site still end voice. Two things make that harder to do by accident and cheap to undo:

- **The browser asks first.** While in voice, the page has a `beforeunload` handler, so the browser shows its own "Leave site?" dialog. Its text can't be changed. It's added only while in voice, because a page with one can be kept out of the back/forward cache. Desktop browsers show it; phones mostly don't (iOS Safari never does). Downloading the puzzle doesn't trigger it.
- **Coming back offers voice again.** This browser keeps `xw.callAt = { call, room, at }` in local storage: set on joining, and again whenever the page is hidden while in voice. Opening that room, or another with that call, within 10 minutes of `at` shows a bar under the top bar: "You were in voice. Rejoin voice / Not now". Rejoin is the Join voice press, so the microphone and audio still start from the player's own click. Leaving voice with Leave voice, or Not now, clears it. Joining from another tab (`4009`) doesn't.

### Credentials over time

Credentials last 1 hour, and the call hands out the same ones while more than half of that is left. The client asks again when less than 10 minutes remain, then calls `setConfiguration()` on each connection with the new servers, and the offerer of each pair restarts ICE so the relay allocation is made again with them. The answerer gathers with its new configuration when the restart offer arrives. The restart is needed: Cloudflare disconnects an allocation shortly after its credentials expire.

### Audio

- **Noise suppression.** The browser's own `noiseSuppression` handles steady noise like fans and hiss, but lets through what's usual around people at home: typing, dogs, doors, a leaf blower outside. So the microphone goes through GTCRN, a small speech-enhancement network, before it's sent: microphone → high-pass → GTCRN → gate → leveler → limiter → `MediaStreamAudioDestinationNode`, in mono, and that track is what every sender gets. It's always on; there's no setting. It runs once per player, not per peer, using about 4% of one core, and the browser's own suppression and echo cancellation stay on in front of it.
  - The worklet and model are vendored from `@sapphi-red/web-noise-suppressor` 0.4.2 (MIT) as `client/gtcrn-worklet.js` and `client/gtcrn.wasm`, since there's no bundler. To update them, copy `dist/gtcrn/workletProcessor.js` (keeping the header) and `dist/gtcrn.wasm` from a newer release. RNNoise, from the same package, was the other candidate: on speech mixed with made-up typing, a door, barking and a leaf blower, GTCRN removed 1.4–7.6 dB more of the noise, and both kept the speech level. GTCRN works on 16 kHz audio inside, so voices lose what's above 8 kHz, which is the usual for calls.
  - The page's `AudioContext` is made at 48 kHz, which the model needs. The CSP allows `'wasm-unsafe-eval'` so the model can compile; that doesn't allow `eval`.
  - If anything doesn't work (the files don't load, the model doesn't compile, or the microphone's sample rate can't join the context, as can happen in Firefox), the microphone goes as it is. The worklet would send silence if it couldn't compile the model, so the page compiles it first itself. While the `AudioContext` isn't running (iOS suspends it, e.g. in the background), senders get the microphone as it is too, and switch back when it runs again.
  - Your own speaking light measures the processed sound, so it shows what the others hear.
  - GTCRN takes out steady and sharp noise well, but it's built to keep voices, so it keeps much of what sounds like one. On a test bench (real speech mixed with dog recordings from the ESC-50 dataset and two songs with singing from Wikimedia Commons), it left the loud parts of the music and the dogs almost untouched. The gate below keeps that off the call between sentences; under someone's speech it still comes through. A bigger model (DeepFilterNet3) is the next step if that matters.
- **High-pass.** Before the denoiser, two `BiquadFilterNode`s make a fourth-order high-pass at 110 Hz, under the lowest voices, for rumble and bass coming through a floor, so they don't reach the denoiser or push the leveler.
- **Gate.** After the denoiser, `client/gate-worklet.js` turns the sound down 24 dB while nobody's speaking: it measures each 10 ms, opens over −50 dBFS, and closes once nothing has been over −56 for 250 ms, fading in over 5 ms and out over 150 ms. It delays the sound 15 ms so a word's start is already open. Down rather than off, since silence sounds like the call dropping. Without it the leveler would raise what the denoiser leaves of the noise by 11 dB between words. A threshold that follows the talker's own level, to shut out louder music, was tried on the bench and dropped: speech varies so much in loudness that one that kept music out also cut quiet phrases. If the gate's worklet doesn't load, the console says `The microphone gate is off` and the rest still runs.
- **Leveling.** After the gate, a `DynamicsCompressorNode` (threshold −24 dB, ratio 4, knee 10) and a limiter at −3 dB make what's sent louder and more even. Phones play calls quietly: iOS lowers playback while the page has the microphone ([WebKit bug 230902](https://bugs.webkit.org/show_bug.cgi?id=230902)), and nothing on a page can turn a media element past full volume, so the level has to be right before it's sent. Speech at a typical −22 dBFS goes out about 5 dB louder, quiet speech about 10 dB louder, and peaks stay under −2 dBFS. Anything quiet is raised about 11 dB, including what's left of the noise between words, which is why the gate comes first; the leveler is gentle on purpose too, since a compressor that lifted quiet talkers further also lifted noise under speech. Leveling runs even if the denoiser doesn't load; if the AudioContext can't take the microphone at all, the microphone goes as it is, with a `Microphone processing is off` warning in the console.

- One `<audio autoplay>` element per peer holds that peer's stream. Muting someone just for yourself sets that element's `muted`. Per-person volume is left out: iOS ignores `volume` on media elements.
- Mute replaces the microphone track on every sender with none (`replaceTrack(null)`): no renegotiation, and nothing is sent, which saves relay bandwidth. Unmute puts the track back. Leave stops the track, so the browser's microphone indicator goes off.
- Speaking indicators for other players come from each receiver's stats, polled five times a second: the change in `inbound-rtp` `totalAudioEnergy` over `totalSamplesDuration` gives the level since the last look. (`getSynchronizationSources()` would be simpler, but its `audioLevel` reads 0 in Chrome.) Your own comes from an `AnalyserNode` on your microphone. Both use a level threshold and a short hold so they don't flicker, and nothing goes over the network.
- A muted microphone (the track's `mute` event, e.g. iOS while the page is in the background) shows as muted until it comes back.
- Two players in the same physical room will hear echo: echo cancellation only removes a browser's own output.

## Alongside text chat

Text chat stays the room's shared record and the one channel everyone is in. Voice adds who's talking and how to join, in the places people already look for who's in the room:

- **Toolbar.** One button beside Chat, in the same place in the lobby and during the puzzle. It's Join voice, one press; in voice it's the mute button and lights up while you're speaking, so muting is one tap away while solving; listening only, it opens the chat sheet. Below 760 px it's icon-only, like the other tools, except in the lobby, where there's room for its name. Both mute buttons show the microphone as it is (slashed while muted), say what a press does, and to a screen reader are a Mute toggle pressed while muted.
- **Chat sheet.** The `who` row at the top becomes the voice roster: everyone in the room, with a headset on those in voice, a slashed mic on those muted, and a ring while someone speaks. While you're in voice, a faded mark means your connection to that player hasn't come up yet. The sheet's header, beside its title, has Mute and Leave voice while in voice; the sheet covers the toolbar, so its own mute button is still needed. On a desktop, once the puzzle has started, the same chat stands under the clues instead of over the page, with all of this on one line. Clicking another voice player's name mutes them for you only.
- **Player dots** in the top bar get the same marks, and a player's **name in the lobby** deepens in color while they talk, so you can see who's talking without opening the sheet.
- **Events.** Joining and leaving voice show in the top bar ("Alex joined voice"), like renames. They aren't saved to the chat history: the roster shows who's in voice now, and a log of joins would push out messages.
- **Phases.** Voice works in the lobby (that's when people are gathering), while paused and after the solve. Pause hides the grid, not the people.
- **Unread** dots and chat notices work as before, whether or not you're in voice.

## Security and privacy

### What other players could learn

WebRTC finds a route between two browsers by having each one list its network addresses, and those lists pass through the other browser. Once a page has microphone permission, browsers stop hiding local addresses behind `.local` names, so without a relay a voice player's lists would include their public IP address and their local network address, readable from the other players' developer tools. A room's link is its only lock, so anyone with the link can join the room and then join voice.

With `iceTransportPolicy: 'relay'` the browser gathers and lists only TURN relay addresses: no STUN, no host addresses. That's why it's the only mode.

The server already sees every player's IP address (`CF-Connecting-IP`), and so does Cloudflare's TURN service; voice doesn't add exposure to the site, and none to other players.

### The rules

1. **Nothing until Join.** No `getUserMedia`, no `RTCPeerConnection`, no candidate gathering until the player presses Join voice. The call refuses `rtc` from or to anyone not in voice, so a player who never joins never connects to anyone.
2. **Only voice players connect.** Being in voice is consent to connect with the other voice players, and only them. Everyone in the call shows in the roster and on a dot, in this room or not, and joining posts a notice to the call, so nobody is listening unseen.
   Someone who had a room's link can come back to its call for as long as people use it, even after they've gone on to other rooms. They're seen and announced like anyone.
3. **Joining is its own button.** It says Join voice, does only that, and the browser asks for the microphone the first time. There's no dialog of ours before it: it was one more step, and people couldn't find voice as it was.
4. **The server sets who a message is from.** A client can't pose as another peer, and can only reach peers that are in voice.
5. **No rejoin on reload.** Microphone permission may persist in the browser, but a page never starts voice without a click. After a reload it may offer Rejoin, which is that click.
6. **Relay or nothing.** Without the secrets there are no voice controls. If the call can't get TURN credentials (the API is down, the key is revoked), Join voice says voice is unavailable right now and stays out of voice; a player already in voice keeps their existing connections but makes no new ones until credentials come back. There's no fallback to a direct connection.
7. **Lock the microphone to this site.** `Permissions-Policy: microphone=(self), camera=(), geolocation=()` in `SECURITY_HEADERS` in `worker/index.mjs`. The CSP's `frame-ancestors 'none'` already stops other sites from framing the player. Its `'wasm-unsafe-eval'` is only for noise suppression's model.
8. **A call id is not authority.** The room issues an expiring capability bound to its id, the player's private id and its current call. `/call`, call carryover when opening a room, room-to-call movement, and the TURN operation each enforce the corresponding server-side authorization.

### TURN credentials

The TURN key is a secret that can mint unlimited relay credentials, and anything relayed beyond the free 1,000 GB a month costs $0.05/GB. So:

- The key id and API token live in Worker secrets (`wrangler secret put TURN_KEY_ID`, `TURN_KEY_API_TOKEN`), never in the client.
- Credentials are handed out only over an authorized call WebSocket: `{ t: 'turn' }` → `{ t: 'turn', iceServers, expiresIn }`. There's no HTTP endpoint for them. Syntax-valid call ids without a current room/player capability are rejected, and each address can attempt call connections 60 times a minute (`CALL_LIMIT`).
- The Durable Object calls `POST https://rtc.live.cloudflare.com/v1/turn/keys/<key id>/credentials/generate-ice-servers` with `{ ttl: 3600 }` (1 hour) and gives authorized players in the call the same credentials while more than half the time is left. It keeps them in memory, so a call asks again after it hibernates and no more than about once every 30 minutes while a session runs. After a failed call it answers "unavailable" for 30 seconds without asking again, so a down API isn't called once per player per second. It drops STUN and `:53` URLs, which relay-only doesn't use and browsers block.
- A room participant can still copy credentials and relay other traffic until they expire. That exposure is bounded to 1 hour; keep a hard Realtime egress or spend cutoff where the provider supports one, in addition to a usage notification set well under 1,000 GB. Revocation remains deleting the `TURN_KEY_API_TOKEN` secret (which turns voice off for new joins, rule 6), revoking a credential (`POST …/credentials/<username>/revoke`), or deleting the key in the dashboard.
- For local development, `VOICE_DEV_DIRECT=1` (in `.dev.vars`, never in production) makes the call answer `turn` with no servers and `policy: 'all'`, so the client allows host candidates, so two tabs on one machine can talk without a TURN key. Without the secrets and without that flag, voice is unavailable, as in production.

### Encryption

WebRTC always encrypts media (DTLS-SRTP). Audio is encrypted between the two browsers, through TURN too, which only forwards packets it can't read. The keys are checked against fingerprints in the session descriptions, which pass through the Durable Object, so a compromised server could put itself in the middle. That's the usual trust model for WebRTC signaling, and the server is ours. Nobody but the players can record a call, though any player can record what they hear.

### Abuse within a room

A player who joined with the link can be loud. Mute-for-me covers it; there's no kick, because there's no kick in the room today either. If that changes, it should cover voice too.

## Free tier check

| Resource | Use | Free allowance |
|---|---|---|
| Durable Object requests | ~9 billed requests per full-room voice setup; nothing per minute of talking | 100,000 a day |
| Durable Object duration | Signaling wakes the object briefly; audio never does | 13,000 GB-s a day |
| TURN | ~22 MB an hour per relayed stream (≈50 kbps on the wire); a full room, everyone unmuted ≈ 8 × 7 × 22 MB ≈ 1.2 GB an hour. Muted players send nothing. | 1,000 GB a month shared with the SFU, ≈ 800 full-room hours |
| TURN API | About one credential request per voice session, and one per ~30–50 minutes while it runs | — |

## Testing

- **`test/call.test.mjs`:** `rtc` is forwarded only between people in the call, with `from` set by the server and `cid`/`rcid` passed through; size, count and shape limits; join and leave throttling, and the snapshot that answers a refused one; `resume` isn't announced; joining from another tab takes the old one out; unauthorized `turn` never reaches the credential host.
- **`test/call-capability.test.mjs`:** capability entropy and exact token, room and expiry matching.
- **`test/room.test.mjs`:** what a room shows of the call, and when it takes an arriving player's.
- **`test/worker-call.test.mjs`:** two sockets join a call and exchange an `rtc` message through `wrangler dev`; a third, not in voice, can't send to them or receive from them; a room opened by someone in voice has their call.
- **`test/call-edges.browser.mjs`** (`npm run test:calls`): what could leave a microphone on unseen, a listener unseen, or people in one room in two calls: a join overtaken by another tab, by Back or by someone else's call; a room that has gone; two people of one name; two tabs; a page that fails to load; being alone.
- **`test/call.browser.mjs`** (`npm run test:voice`): a call goes on, over the same connection, through the home page, Back, Forward and the next puzzle, and someone who comes from the archive hears the others.
- **`test/voice.browser.mjs`** (the same): three headless Chromiums whose fake microphones play made-up speech against `wrangler dev` with `VOICE_DEV_DIRECT=1`: the mesh, speaking lights, mute, leaving and joining again at once, downloading without the leave prompt, reload asking first and then rejoining from the bar, the 4009 takeover and a new tab rejoining, and leave, after which a reload neither asks nor offers to rejoin. Then a fourth browser, whose microphone plays only hiss, key clicks and a door, joins. For most of five seconds its light must be off, for the others and for itself, and what it sends, read from its `media-source` stats, must be under −68 dBFS. Most and not all, since a sharp sound like the door now and then gets past the denoiser and lights it up for half a second. It sends about −84 dBFS; without the denoiser its light stays on for the others, and without the gate it sends about −59, so the test shows both are in the path.
- **By hand:** WebRTC itself can't run in the Node tests. Check on Chrome, Firefox, desktop Safari and iOS Safari, with at least one phone on mobile data; a room of 4–5 people; reconnecting (toggle airplane mode briefly, and for longer than 30 seconds); reload and rejoin within a few seconds; the leave prompt and the Rejoin bar on each browser, including swipe back on iOS (no prompt, but the bar); the 4009 takeover and "Use here"; Listen only on iOS (audio must still play); that voice is refused when TURN credentials can't be had; that every candidate in `chrome://webrtc-internals` is `relay`; and that real typing and background noise stay off the call; that a phone with its volume up hears others clearly while in voice with its microphone on, with no `Noise suppression is off`, `The microphone gate is off` or `Microphone processing is off` warning in the console (Firefox may show it when the microphone runs at another sample rate).
- **Not tried with calls that outlast a room:** phones, Firefox, Safari and a real TURN key.

## Open questions

- Does Cloudflare Realtime need a payment method on file even within the free allowance? Check before creating the key.
