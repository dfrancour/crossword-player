# Ideas for later

Notes from December 2026. **None of this is built.** They keep what was worked out, so that it needn't be worked out again. Whatever gets built should move to the doc of the part it changes, and leave here, as solving offline has (`docs/offline.md`).

## Left out of solving offline

- **Playing together with no internet.** Two browsers can: tried on 2026-12-31 in Chromium with the site's server stopped, one running `core/room.mjs` and the other talking to it over WebRTC, after two codes of 111 characters, easy to scan. But both have to be on one network, and an iPhone makes none in airplane mode. It needs nothing else in advance.
- **Playing together where WebSockets are blocked.** Playing over HTTP is set aside (2026-12-29). Someone there can play alone, on the device (`docs/offline.md`).

## If the site gets busy

One Durable Object a room is the right shape and should stay: rooms never wait on each other, and one that's idle rests. What's around them would change first.

- **Rooms made by agents.** Agents of one service can share addresses, which the limits on new rooms count by. A link could keep only its puzzle, and make the room when somebody first opens it. The limits would then count rooms opened, not links made.
- **Public pages.** The home page, archives, day pages and their pictures are the same for everyone, or nearly. They could be made once when a puzzle comes out and served as files, so they're up whatever the Worker is doing.
- **Saving and sweeping** (`SAVE_MS`, `SWEEP_MS` in `worker/room-object.mjs`). The 2-second save timer keeps an object awake; saving each change at once wouldn't, but writes more rows, so which is better depends on the plan. A slower sweep has to set the clock back to when a silent phone was last heard. Running games played alone in the browser while it's connected would need neither, at the price of handing them over when someone joins, so it's worth another look only if they come to cost real money.
- **Voice.** Sending nothing during silence (Opus DTX) comes first. It needs trying through the real microphone chain, on phones.

### Not worth doing

- **Our own server.** Cheaper on paper, for the work of running it.
- **A database behind the live rooms.** It would be the one thing every room waits on. Accounts or a long history would need one, beside the rooms.
- **A library for merging edits (CRDTs).** Squares are independent and hold one answer, so the rule for late letters (`docs/rooms.md`) is enough.
- **A media server for voice (SFU).** It would send each listener as much as now.
- **Splitting up `Quota` or `Daily`.** Neither is near a limit.
