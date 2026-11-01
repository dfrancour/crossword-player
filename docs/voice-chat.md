# Voice chat: design

Status: proposal. Nothing here is built yet.

Players in a room can talk while they solve. Voice is opt-in per player, peer to peer, hides players' IP addresses from each other by default, and stays within free tiers. Text chat stays as it is; voice sits beside it.

## Goals

- **Opt-in, every time.** No microphone, no peer connections and no network address leaves the browser until the player presses Join voice on this page. A reload doesn't rejoin; a reconnect within the page does.
- **The browsers do the work.** Capture, encoding, echo cancellation and mixing run in the players' browsers. Audio never passes through the Worker or the Durable Object.
- **Free tier.** No new paid service. The room's Durable Object relays a few hundred small setup messages per room; the TURN relay fits many times over in Cloudflare's free 1,000 GB a month.
- **Nobody's IP address is shown to other players** unless they choose a direct connection. This holds from the first release; there's no version of voice that exposes addresses by default.
- **Text chat is unchanged** and remains the way to talk for anyone not in voice.

Not goals: video, screen sharing, more than `MAX_PLAYERS` (8) people, recording, push-to-talk.

## Architecture

A full mesh of WebRTC connections between the players who have joined voice, with the room's Durable Object as the signaling channel.

```
 browser A ──── WebSocket ────┐                ┌──── WebSocket ──── browser B
     │                        └── RoomObject ──┘                        │
     │            relays offers, answers, candidates (rtc)              │
     │                                                                  │
     └──────────── DTLS-SRTP audio, direct (or via TURN) ───────────────┘
```

- Each pair of voice players has one `RTCPeerConnection`. With 8 players that's at most 7 per browser and 28 in the room.
- Each browser sends its microphone to each peer: about 7 × 32 kbps ≈ 225 kbps up at most, the same down. Any home or mobile connection handles that; it would not for video.
- STUN (`stun:stun.cloudflare.com:3478`, free, no account) finds a public address for players who choose a direct connection. Cloudflare TURN relays audio for everyone else (the default), and for direct pairs that can't connect.

### Rejected

- **Relaying audio through the Durable Object.** Opus sends 50 frames a second per speaker. Four people talking is ~200 incoming messages a second, or ~10 billed requests a second at the 20:1 WebSocket ratio, so one room spends the free 100,000 requests a day in under three hours, and the object never hibernates. TCP also adds jitter. Workers can't speak WebRTC or UDP, so there's no cheaper way to relay.
- **Cloudflare Realtime SFU.** Each browser would send one stream to Cloudflare and receive the others back. It's free up to 1,000 GB a month and is the right step if video or bigger rooms ever come, but it needs server-side session and track management in the Worker, an API secret, and puts Cloudflare in every audio path. Mesh is simpler at 8 people.
- **Hosted SDKs (LiveKit, Daily, Agora).** Another vendor, account and script origin for nothing mesh can't do here.

## Protocol

Two new client messages, one new server message, and two new fields on each player in the `state` snapshot. All go over the room's existing WebSocket.

### Peer ids

Peers need an address to send setup messages to. The player id can't be it: it's the credential that opens a socket as that player (`/ws?player=`), so it must never reach other browsers.

`Room` gets `peerOf: identity -> peer id`, beside `colorOf`. A peer id is 64 random bits, made the first time an identity joins and kept for the life of the in-memory room. It goes in the connection's attachment (`CONN_FIELDS`) so it survives hibernation. Because it's per identity rather than per socket, a player who reconnects keeps the same peer id, and the other browsers can keep their connection to them.

### Snapshot

Each entry in `state.players` gains:

```
{ name, color, cursor, you,
  peer: "k3J9xQ2mT0a",          // always present
  voice: null | { muted: bool } // null: not in voice
}
```

### Client → server

```
{ t: 'voice', on: bool, muted: bool }
```

Joins, leaves or mutes. The Room keeps it on the connection (`conn.voice`, in `CONN_FIELDS`) and sends a snapshot. Joining or leaving also broadcasts `{ t: 'event', kind: 'voice', name, on }`, shown as a toast like a rename. Like chat, at most two `voice` messages a second per connection; faster ones are dropped. Each join or leave makes every other voice player set up or tear down a connection, so toggling quickly would otherwise turn into a flood.

```
{ t: 'rtc', to: peerId, sdp?: { type: 'offer' | 'answer', sdp }, ice?: [candidate, ...] }
```

Session descriptions and connection candidates for one peer. The Room forwards it only if **both** the sender and the target are in voice, and refuses it otherwise. Limits: the whole message ≤ 16 KB, `ice` ≤ 20 entries, each `RTCIceCandidateInit` with a `candidate` string ≤ 512 characters. The Room checks shapes and sizes but doesn't parse SDP.

### Server → client

```
{ t: 'rtc', from: peerId, sdp?, ice? }
```

The Room sets `from` from the sender's connection; whatever the client wrote there is ignored.

### Staying under the flood limit

Each connection may send 60 messages a second before it's closed (`FLOOD_PER_SECOND` in `worker/room-object.mjs`). A player joining a full voice room starts 7 connections at once, and trickling every candidate as its own message could go over that in the first second.

So the client batches. Each peer has an outgoing queue; a description goes out at once with whatever candidates are queued, and candidates on their own are sent at most every 250 ms. That's at most 4 messages a second per peer, 28 with 7 peers, leaving room for typing. The flood limit stays as it is.

### Cost

Setting up one pair takes 4–8 messages. Everyone joining a full room is about 28 × 8 ≈ 220 messages, roughly 11 billed requests. Mute, unmute and speaking indicators send no `rtc` messages at all. Signaling doesn't noticeably change the room's request count.

## Server changes

All in `core/room.mjs`, tested in `test/room.test.mjs`; `worker/room-object.mjs` only gains the new `CONN_FIELDS`.

- `peerOf` map and `peer`, `voice` in `snapshotFor`.
- `handle` cases `voice` and `rtc`, with the checks above.
- `leave(conn)` already sends a snapshot; it now shows that player out of voice, which is how the others learn to close their connection to them.
- `join` closing an old tab's connection (`open in another tab`) also takes that tab out of voice.
- `turn`: TURN credentials for voice players (below).

About 60 lines plus tests, and the TURN credential call in `worker/room-object.mjs`.

## Client

A new `client/voice.mjs`, kept apart from `game.js` the way `nav.mjs` is. `game.js` hands it each snapshot and each `rtc` message and gives it a `send` function; it owns the microphone, the peer connections and the audio elements.

### Joining

1. Press Join voice. The first time per browser, a short dialog says what joining means (see [Security and privacy](#security-and-privacy)).
2. Ask the room for TURN credentials (`{ t: 'turn' }`) and wait for them; no peer connection is made before they arrive.
3. `getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } })`, called from the click so mobile browsers allow it and so the audio elements can play.
4. If the browser refuses the microphone, offer Listen only: join with `muted: true` and receive-only transceivers. A listener still connects to the other voice players, so the same address rules apply.
5. Send `{ t: 'voice', on: true, muted: false }`.

### Connections

On each snapshot, `voice.mjs` compares the voice players with its connections:

- **A peer in voice with no connection:** create an `RTCPeerConnection`, add the microphone track and negotiate.
- **A connection whose peer is no longer in voice:** keep it for 10 seconds, then close it. A player whose socket drops and reconnects shows as out of voice for a moment, and the grace period stops that from tearing down working audio. The peer id is the same when they come back, so the connection carries on.

Negotiation uses the [perfect negotiation](https://developer.mozilla.org/en-US/docs/Web/API/WebRTC_API/Perfect_negotiation) pattern: of each pair, the browser with the lower peer id is polite and gives way when both make an offer at once. If a connection's ICE state goes to `failed`, the impolite side restarts ICE (`restartIce()`).

The page's WebSocket reconnecting doesn't touch the peer connections; audio keeps flowing while the banner says Reconnecting…. On reconnect the client sends its `voice` state again. A `4009` close (the room opened in another tab) leaves voice entirely: the microphone track stops and every connection closes. The new tab isn't in voice until its player presses Join.

### Audio

- One `<audio autoplay playsinline>` element per peer holds that peer's stream. Muting someone just for yourself sets that element's `muted`. Per-person volume is left out: iOS ignores `volume` on media elements, and Web Audio gain on remote WebRTC streams is unreliable across browsers.
- Mute sets the microphone track's `enabled` to false: no renegotiation, and the browser sends silence. Leave stops the track, so the browser's microphone indicator goes off.
- Speaking indicators come from an `AnalyserNode` on each stream (your own included), with a level threshold and a short hold so they don't flicker. They're computed in each browser for the streams it receives; nothing goes over the network.
- Optional: cap each sender at 32 kbps (`RTCRtpSender.setParameters`). Browsers' Opus defaults are already close.

## Alongside text chat

Text chat stays the room's shared record and the one channel everyone is in. Voice adds who's talking and how to join, in the places people already look for who's in the room:

- **Toolbar.** A headset button sits beside Chat. Out of voice, it opens the chat sheet, where Join voice is. In voice, it becomes the mute button (mic / mic with a slash) and lights up while you're speaking, so muting is one tap away while solving. Below 560 px it's icon-only, like the other tools.
- **Chat sheet.** The `who` row at the top becomes the voice roster: everyone in the room, with a headset on those in voice, a slashed mic on those muted, and a ring while someone speaks. Under it, Join voice, or Mute and Leave while in voice. Each voice player's name has a menu to mute them for you only.
- **Player dots** in the top bar and the **lobby seats** get the same headset, muted and speaking marks, so you can see who's talking without opening the sheet. The cursor badges on the grid could pulse while their player speaks; that's optional.
- **Events.** Joining and leaving voice show as toasts ("Alex joined voice"), like renames. They aren't saved to the chat history: the roster shows who's in voice now, and a log of joins would push out messages.
- **Phases.** Voice works in the lobby (that's when people are gathering), while paused and after the solve. Pause hides the grid, not the people.
- **Unread** dots and chat toasts work as before, whether or not you're in voice.

## Security and privacy

### What other players learn

WebRTC finds a route between two browsers by having each one list its network addresses, and those lists pass through the other browser. Once a page has microphone permission, browsers no longer hide local addresses behind `.local` names, so a voice player's lists include:

- their **public IP address** (from STUN), which roughly locates them and identifies their network;
- their **local network address** (e.g. `192.168.1.23`).

Any voice player in the room can read these from their browser's developer tools. A room's link is its only lock, so anyone with the link can join the room and then join voice.

The server already sees every player's IP address (`CF-Connecting-IP`); voice doesn't add exposure to the site, only to other players.

### The rules

1. **Nothing until Join.** No `getUserMedia`, no `RTCPeerConnection`, no candidate gathering until the player presses Join voice on this page. The Room refuses `rtc` from or to anyone not in voice, so a player who never joins never connects to anyone and nobody learns their address.
2. **Only voice players connect.** Being in voice is consent to connect with the other voice players, and only them. Every voice player shows in the roster and on their dot, and joining posts a toast, so nobody is listening unseen.
3. **Say it before it happens.** The first Join explains, in a line or two, that your audio goes through a relay so the other players can't see your network address, and that a direct connection, if you choose it, shows it to them.
4. **The server sets who a message is from.** A client can't pose as another peer, and can only reach peers that are in voice.
5. **No rejoin on reload.** Microphone permission may persist in the browser, but the page never starts voice without a click in this page.
6. **Lock the microphone to this site.** Add `Permissions-Policy: microphone=(self), camera=(), geolocation=()` to `SECURITY_HEADERS` in `worker/index.mjs`. The CSP's `frame-ancestors 'none'` already stops other sites from framing the player.

### Hiding IP addresses

Set `iceTransportPolicy: 'relay'` and the browser only offers TURN relay addresses: no STUN, no local addresses. The other players see a Cloudflare address instead of yours. This choice protects the player who makes it, not the others: in a pair where you're private and they aren't, they can't see your address, but you can see theirs.

**Private is the default**, with Direct as an option under the voice controls ("Use a direct connection: a little lower delay; others in voice can see your IP address"). Then nobody's address is shown unless they choose it, and the cost still fits the free tier (see below). The setting is kept per browser like the other settings.

**Private fails closed.** If the room can't get TURN credentials (the API is down, or the key is revoked), a private player doesn't fall back to a direct connection: Join voice says voice is unavailable right now and stays out of voice, and a player already in voice keeps their existing connections but makes no new ones until credentials come back. Only a player who chose Direct connects without TURN.

### TURN credentials

The TURN key is a secret that can mint unlimited relay credentials, and anything relayed beyond the free 1,000 GB a month costs $0.05/GB. So:

- The key id and API token live in Worker secrets (`wrangler secret put TURN_KEY_ID`, `TURN_KEY_API_TOKEN`), never in the client.
- Credentials are handed out only over the room's WebSocket, only to a connection in voice: `{ t: 'turn' }` → `{ t: 'turn', iceServers, expiresAt }`. There's no HTTP endpoint for it, so they can't be fetched in a loop from outside a room.
- The Durable Object calls `POST https://rtc.live.cloudflare.com/v1/turn/keys/<key id>/credentials/generate-ice-servers` with `{ ttl: 14400 }` (4 hours) and gives that room's voice players the same credentials until half the time is gone. That's one API call per room every 2 hours or so.
- The client calls `setConfiguration()` with fresh credentials before the old ones expire, and drops `:53` URLs, which browsers block.
- Without the secrets (`wrangler dev`, the tests), the room answers `turn` with no servers, so only Direct connects there, which is enough to test signaling.
- A Cloudflare usage notification on Realtime egress, well under 1,000 GB, catches abuse before it costs anything.

### Encryption

WebRTC always encrypts media (DTLS-SRTP). Audio is encrypted between the two browsers, through TURN too, which only forwards packets it can't read. The keys are checked against fingerprints in the session descriptions, which pass through the Durable Object, so a compromised server could put itself in the middle. That's the usual trust model for WebRTC signaling, and the server is ours. Nobody but the players can record a call, though any player can record what they hear.

### Abuse within a room

A player who joined with the link can be loud. Mute-for-me covers it; there's no kick, because there's no kick in the room today either. If that changes, it should cover voice too.

## Free tier check

| Resource | Use | Free allowance |
|---|---|---|
| Durable Object requests | ~11 billed requests per full-room voice setup; nothing per minute of talking | 100,000 a day |
| Durable Object duration | Signaling wakes the object briefly; audio never does | 13,000 GB-s a day |
| TURN | ~14 MB an hour per relayed stream; a full room relaying everything ≈ 8 × 7 × 14 MB ≈ 800 MB an hour | 1,000 GB a month shared with the SFU, ≈ 1,250 full-room hours |
| TURN API | One credential request per room per ~2 hours | — |

## Release

One release, with TURN and the private default in it from the start: the protocol, `voice.mjs`, the UI above, the join explanation, the `Permissions-Policy` header and TURN credentials over the socket. Shipping a direct-only version first would expose addresses in the meantime, so there isn't one.

It can still be built in that order behind the scenes: signaling and the mesh tested over STUN in `wrangler dev`, then TURN added, before anything merges to `main`. Before release, set up the Cloudflare TURN key, the two Worker secrets and the usage notification.

## Testing

- **`test/room.test.mjs`:** peer ids are stable per identity and never the player id; `rtc` is forwarded only between voice players, with `from` set by the server; size, count and shape limits; `voice` throttling; leaving, and being replaced by another tab, takes a player out of voice; snapshots carry `peer` and `voice`.
- **`test/worker.test.mjs`:** two sockets join voice and exchange an `rtc` message through `wrangler dev`; a third, not in voice, can't send to them or receive from them.
- **By hand:** WebRTC itself can't run in the Node tests. Check on Chrome, Firefox, desktop Safari and iOS Safari, with at least one phone on mobile data; a room of 4–5 people; reconnecting (toggle airplane mode briefly); the 4009 takeover; that voice is refused, not made direct, when TURN credentials can't be had; and that a private player's candidates in `chrome://webrtc-internals` are all `relay`.

## Open questions

- Does Cloudflare Realtime need a payment method on file even within the free allowance? Check before starting on TURN.
- Should the cursor badges pulse while their player speaks, or is that too busy on the grid?
